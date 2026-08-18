import { describe, expect, it } from "vitest";
import { buildPdfFromJpegs, type RasterPage } from "../../src/pdf/rasterize";

// 最小のJPEG(SOI + APP0 + EOI)。中身は問わないので、埋め込みの往復だけを見る。
const fakeJpeg = (marker: number): Uint8Array =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, marker, 0x00, 0xff, 0xd9]);

const page = (marker: number, over: Partial<RasterPage> = {}): RasterPage => ({
  jpeg: fakeJpeg(marker),
  widthPx: 1570,
  heightPx: 1110,
  widthPt: 841.92,
  heightPt: 594.96,
  ...over,
});

const text = (pdf: Uint8Array): string => {
  let s = "";
  for (const b of pdf) s += String.fromCharCode(b);
  return s;
};

/** xref テーブルの各オフセットが、実際にその番号の "N 0 obj" を指しているか検証する。 */
function xrefPointsAtObjects(pdf: Uint8Array): boolean {
  const s = text(pdf);
  const startxref = Number(/startxref\s+(\d+)/.exec(s)?.[1]);
  const header = /xref\s+0 (\d+)\s+/.exec(s.slice(startxref));
  if (!header) return false;
  const total = Number(header[1]);
  const rows = s.slice(startxref + header[0].length);
  for (let i = 1; i < total; i += 1) {
    // 1行20バイト固定。先頭(index 0)は 0番=free エントリなので i 行目がオブジェクト i。
    const off = Number(rows.slice(i * 20, i * 20 + 10));
    if (!s.startsWith(`${i} 0 obj`, off)) return false;
  }
  return true;
}

describe("buildPdfFromJpegs", () => {
  it("PDFヘッダとEOFを持つ", () => {
    const s = text(buildPdfFromJpegs([page(0x11)]));
    expect(s.startsWith("%PDF-")).toBe(true);
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
  });

  it("ページ数ぶんの Page オブジェクトを作る", () => {
    const s = text(buildPdfFromJpegs([page(0x11), page(0x22), page(0x33)]));
    expect(s.match(/\/Type \/Page[^s]/g)).toHaveLength(3);
    expect(s).toContain("/Type /Pages /Count 3");
  });

  it("MediaBox に元PDFのページ寸法(pt)をそのまま入れる", () => {
    const s = text(buildPdfFromJpegs([page(0x11, { widthPt: 1032, heightPt: 729 })]));
    expect(s).toContain("/MediaBox [0 0 1032 729]");
  });

  it("JPEGを再エンコードせず DCTDecode でそのまま埋め込む", () => {
    const p = page(0x5a);
    const s = text(buildPdfFromJpegs([p]));
    expect(s).toContain("/Filter /DCTDecode");
    expect(s).toContain(`/Width ${p.widthPx} /Height ${p.heightPx}`);
    expect(s).toContain(`/Length ${p.jpeg.length}`);
    expect(s).toContain(text(p.jpeg));
  });

  it("xref のオフセットが実際のオブジェクト位置と一致する", () => {
    for (const n of [1, 2, 5]) {
      const pages = Array.from({ length: n }, (_, i) => page(0x40 + i));
      expect(xrefPointsAtObjects(buildPdfFromJpegs(pages))).toBe(true);
    }
  });

  it("マルチバイト境界をまたぐJPEGでもバイト長がずれない", () => {
    // 0x80 以上のバイトを含むJPEG。文字列経由で長さが狂わないことの回帰テスト。
    const jpeg = new Uint8Array([0xff, 0xd8, 0xe3, 0x81, 0x82, 0xff, 0xd9]);
    const pdf = buildPdfFromJpegs([page(0, { jpeg })]);
    const s = text(pdf);
    expect(s).toContain(`/Length ${jpeg.length}`);
    expect(xrefPointsAtObjects(pdf)).toBe(true);
  });

  it("ページが空なら投げる", () => {
    expect(() => buildPdfFromJpegs([])).toThrow();
  });
});
