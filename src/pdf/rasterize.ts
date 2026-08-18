// スキャンPDFの焼き直し(ラスタライズ)。
//
// なぜ必要か: Vercel関数のリクエストボディ上限は約4.5MBで、base64(1.33倍)にすると
// 素のPDFは3MBあたりが限界になる。一方スキャンした問題用紙は300dpiのJPEGが素で入って
// おり、4ページで5MB近くなる。そのままでは送れない。
//
// なぜ焼き直しで解決するか: モデルはPDFのページを固定解像度の画像に落として読む。
// 実測(2026-08、サンプル問題用紙の画像化版)では、300dpi(長辺3508px)で送っても
// 134dpi(長辺1567px)に落として送っても、入力トークンは Gemini 2951 / Anthropic 7186 で
// 完全に同一だった。つまり大きいまま送っても届く情報は増えず、帯域を使うだけ。
// 抽出精度(正解52ラベルとのF1、各6回)はむしろ安定した:
//   元スキャン4.89MB : 平均0.88(最低0.75) / 焼き直し0.76MB: 平均0.96(最低0.93)
//
// ただし文字埋め込みPDFを焼くとテキストレイヤーを失う。同じ実測で Anthropic 経路は
// F1 0.97 → 0.56 まで落ちた(Gemini は 0.97 のまま。テキストレイヤーを見ていない)。
// したがって焼き直しは「上限を超えたときだけ」のフォールバックであり、
// 通常のPDFには適用しない。判断は呼び出し側(src/editor/App.tsx)が持つ。
//
// React に依存させない(src/model と同じ方針)。DOM(canvas)には依存する。

/** 焼き直し後の長辺(px)。実測で精度が最も安定した 1567px 近傍に合わせる。 */
export const RASTER_LONG_EDGE_PX = 1570;
/** JPEG品質。0.75 で実測(F1平均0.96)。上げてもモデル側で縮小されるため意味が薄い。 */
export const RASTER_JPEG_QUALITY = 0.75;

/** 1ページぶんの焼き上がり。寸法ptは元PDFのページ寸法(紙の体裁を保つため)。 */
export interface RasterPage {
  jpeg: Uint8Array;
  widthPx: number;
  heightPx: number;
  widthPt: number;
  heightPt: number;
}

const ascii = (s: string): Uint8Array => {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i) & 0xff;
  return out;
};

/**
 * JPEG列を1つのPDFにまとめる。JPEGは /DCTDecode でそのまま埋め込むので再エンコードは起きない。
 * オブジェクト番号は 1=Catalog / 2=Pages / 3..=Page / 3+n..=Contents / 3+2n..=Image。
 * xref のバイトオフセットを自前で数えるため、書き出しは必ずこの順で行う。
 */
export function buildPdfFromJpegs(pages: RasterPage[]): Uint8Array {
  if (pages.length === 0) throw new Error("ページがありません");
  const n = pages.length;
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let pos = 0;
  const push = (part: Uint8Array | string) => {
    const b = typeof part === "string" ? ascii(part) : part;
    chunks.push(b);
    pos += b.length;
  };
  const obj = (num: number, body: string) => {
    offsets[num] = pos;
    push(`${num} 0 obj\n${body}\nendobj\n`);
  };

  push("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  const kids = pages.map((_, i) => `${3 + i} 0 R`).join(" ");
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${kids}] >>`);
  pages.forEach((p, i) => {
    obj(
      3 + i,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.widthPt} ${p.heightPt}] ` +
        `/Resources << /XObject << /Im0 ${3 + 2 * n + i} 0 R >> >> /Contents ${3 + n + i} 0 R >>`,
    );
  });
  pages.forEach((p, i) => {
    // ページ全面に画像を1枚置くだけの内容ストリーム。
    const stream = `q ${p.widthPt} 0 0 ${p.heightPt} 0 0 cm /Im0 Do Q`;
    obj(3 + n + i, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  pages.forEach((p, i) => {
    const num = 3 + 2 * n + i;
    offsets[num] = pos;
    push(
      `${num} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
    );
    push(p.jpeg);
    push("\nendstream\nendobj\n");
  });

  const total = 3 + 3 * n;
  const xrefAt = pos;
  let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i += 1) xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

  const out = new Uint8Array(pos);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/**
 * PDFの各ページを画像として焼き直した新しいPDFを返す。
 * pdf.js は重いので、ここに到達したとき(=上限超過時)だけ動的 import で読み込む。
 */
export async function rasterizePdf(bytes: ArrayBuffer): Promise<Uint8Array> {
  const pdfjs = await import("pdfjs-dist");
  const workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

  // 破棄はローディングタスク側の責務(ワーカーごと畳む)。
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(bytes) });
  const doc = await loadingTask.promise;
  try {
    const pages: RasterPage[] = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const scale = RASTER_LONG_EDGE_PX / Math.max(base.width, base.height);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas を初期化できませんでした");
      // 透明な地を黒く焼かないよう、先に白で塗る。
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, viewport }).promise;
      const blob = await new Promise<Blob | null>((res) =>
        canvas.toBlob(res, "image/jpeg", RASTER_JPEG_QUALITY),
      );
      if (!blob) throw new Error("ページを画像に変換できませんでした");
      pages.push({
        jpeg: new Uint8Array(await blob.arrayBuffer()),
        widthPx: canvas.width,
        heightPx: canvas.height,
        widthPt: base.width,
        heightPt: base.height,
      });
      page.cleanup();
    }
    return buildPdfFromJpegs(pages);
  } finally {
    await loadingTask.destroy();
  }
}
