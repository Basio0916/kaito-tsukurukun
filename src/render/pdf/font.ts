// PDF 出力用の同梱フォント(public/fonts/、生成は scripts/make-pdf-font.py)。
// 初回の PDF 出力で取得し、以後は同じ中身を使う。取得に失敗したら次回やり直す。
const FONT_URL = `${import.meta.env.BASE_URL}fonts/NotoSerifJP-Regular.subset.woff2`;

let cached: Promise<Uint8Array> | null = null;

export function loadPdfFont(): Promise<Uint8Array> {
  if (!cached) {
    cached = fetch(FONT_URL).then(async (res) => {
      if (!res.ok) throw new Error(`PDF 用フォントを取得できません(${res.status})`);
      return new Uint8Array(await res.arrayBuffer());
    });
    cached.catch(() => {
      cached = null;
    });
  }
  return cached;
}
