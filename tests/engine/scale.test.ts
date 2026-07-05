import { describe, it, expect } from "vitest";
import { deriveH, printScale, PX_PER_MM } from "../../src/engine/scale";

const cfg = (paperSize: "A3" | "B4" | "A4", showRubricBoxes: boolean) => ({
  paperSize, cellSizeMm: 10, showRubricBoxes, rubricCategories: ["知・技", "思・表"],
});

describe("deriveH(cell=10mm)", () => {
  it("観点欄オフ: A4=18 / B4=23 / A3=27(requirements §5.1 の目安)", () => {
    expect(deriveH(cfg("A4", false))).toBe(18);
    expect(deriveH(cfg("B4", false))).toBe(23);
    expect(deriveH(cfg("A3", false))).toBe(27);
  });
  it("観点欄オン: B4=21(editor-mock 実測と一致)", () => {
    expect(deriveH(cfg("B4", true))).toBe(21);
  });
});

describe("scale factory", () => {
  it("全フィールドが正の整数", () => {
    for (const s of [printScale(10), printScale(11), printScale(8)]) {
      for (const v of Object.values(s)) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThan(0);
      }
    }
  });
  it("印刷スケールは 1unit=0.05mm で 10mmマス=200unit", () => {
    expect(printScale(10).cell).toBe(200);
  });
  it("PX_PER_MM は CSS リファレンスピクセル(96/25.4)", () => {
    expect(PX_PER_MM).toBeCloseTo(3.7795, 3);
  });
});
