import { describe, it, expect } from "vitest";
import { engineRectToPdf, pageSizePt } from "../../src/render/pdf/coords";

// エンジン矩形(0.05mm 単位・x は右端から)→ PDF 矩形(pt・左下原点)を手計算と照合する。
// 余白は上下左右 8mm(印刷の .print-sheet と同じ)。

const pt = (mm: number) => (mm * 72) / 25.4;

describe("pageSizePt", () => {
  it("用紙は JIS 実寸の横向き", () => {
    const cases = [["A4", 297, 210], ["B4", 364, 257], ["A3", 420, 297]] as const;
    for (const [paper, w, h] of cases) {
      const s = pageSizePt(paper);
      expect(s.w).toBeCloseTo(pt(w), 6);
      expect(s.h).toBeCloseTo(pt(h), 6);
    }
  });
});

describe("engineRectToPdf", () => {
  // B4 のシート内側は 348mm × 241mm = 6960 × 4820 unit。
  const sheetW = 6960;

  it("シート右上の矩形は、用紙の右上から 8mm 内側に来る", () => {
    // 右端から 0・上端から 0、幅 10mm(200unit)・高さ 5mm(100unit)。
    const r = engineRectToPdf({ x: 0, y: 0, w: 200, h: 100 }, sheetW, "B4");
    expect(r.x).toBeCloseTo(pt(364 - 8 - 10), 6); // 左辺 = 346mm
    expect(r.x + r.w).toBeCloseTo(pt(364 - 8), 6); // 右辺 = 356mm
    expect(r.y).toBeCloseTo(pt(257 - 8 - 5), 6); // 下辺 = 244mm(左下原点)
    expect(r.y + r.h).toBeCloseTo(pt(257 - 8), 6); // 上辺 = 249mm
    expect(r.w).toBeCloseTo(pt(10), 6);
    expect(r.h).toBeCloseTo(pt(5), 6);
  });

  it("シート左下の矩形は、用紙の左下から 8mm 内側に来る", () => {
    const r = engineRectToPdf({ x: sheetW - 200, y: 4820 - 200, w: 200, h: 200 }, sheetW, "B4");
    expect(r.x).toBeCloseTo(pt(8), 6);
    expect(r.y).toBeCloseTo(pt(8), 6);
  });

  it("A4 / A3 でも用紙の高さから下端を測る", () => {
    // A4 のシート内側幅 281mm = 5620unit、A3 は 404mm = 8080unit。上端から 20mm・高さ 10mm。
    const a4 = engineRectToPdf({ x: 0, y: 400, w: 200, h: 200 }, 5620, "A4");
    expect(a4.y).toBeCloseTo(pt(210 - 8 - 30), 6);
    expect(a4.x + a4.w).toBeCloseTo(pt(297 - 8), 6);
    const a3 = engineRectToPdf({ x: 0, y: 400, w: 200, h: 200 }, 8080, "A3");
    expect(a3.y).toBeCloseTo(pt(297 - 8 - 30), 6);
    expect(a3.x + a3.w).toBeCloseTo(pt(420 - 8), 6);
  });
});
