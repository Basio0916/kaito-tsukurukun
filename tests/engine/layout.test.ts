import { describe, it, expect } from "vitest";
import { layoutSheet } from "../../src/engine/layout";
import { importExtraction } from "../../src/model/importExtraction";
import { defaultBlock } from "../../src/model/types";
import type { EditorDoc, LayoutConfig, QNode } from "../../src/model/types";
import type { ExtractionResult } from "../../src/model/schema";
import case01 from "../../eval/case01/extraction.json";

const config: LayoutConfig = {
  paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true,
  rubricCategories: ["知・技", "思・表"],
};
// 手計算しやすい素朴なスケール
const S = { cell: 10, line: 1, label: 6, pieceGap: 2, unitGap: 4,
  sectionGap: 10, rubricH: 7, titleW: 12, nameW: 16 };

const miniDoc: EditorDoc = {
  version: 1, title: "T",
  sections: [{ id: "s1", label: "一", questions: [
    { id: "q1", label: "問一", children: [],
      block: { ...defaultBlock(), type: "choice", count: 2, kanten: "knowledge" } },
  ]}],
};

describe("layoutSheet 最小ケース(choice 2マス)の手計算検証", () => {
  const L = layoutSheet(miniDoc, config, S);
  // piece 内部高 = label(6) + 2セル(20) = 26。外形高 = 26 + 2*line = 28
  it("piece の縦線2本は外形全高(28)を所有する", () => {
    const v = L.segments.filter((s) => s.kind === "v" && s.len === 28);
    expect(v.length).toBe(2);
    // 右縦線と左縦線の x 差 = line + cell = 11
    expect(Math.abs(v[0].x - v[1].x)).toBe(11);
  });
  it("上枠・ラベル下線・底線の横線はセル幅(10)で縦線間に張られる", () => {
    // Task 9 で section head/観点表も len=10 の横線を出すため、piece の外形範囲
    // (y ∈ [8, 36])に絞って上枠・ラベル下線・底線の3本を数える。
    const h = L.segments.filter(
      (s) => s.kind === "h" && s.style === "solid" && s.len === 10 && s.y >= 8 && s.y <= 36,
    );
    expect(h.length).toBe(3);
  });
  it("セル区切りの点線は1本(2マスの間)", () => {
    expect(L.segments.filter((s) => s.style === "dashed").length).toBe(1);
  });
  it("知技ラベルは網掛けされる", () => {
    expect(L.shades.length).toBeGreaterThanOrEqual(1);
  });
  it("HitRegion が blockId q1 で1つ", () => {
    expect(L.regions.map((r) => r.blockId)).toContain("q1");
  });
});

describe("layoutSheet 不変条件(case01)", () => {
  const doc = importExtraction(case01 as unknown as ExtractionResult);
  const L = layoutSheet(doc, config, S);
  it("全座標・全長さが整数", () => {
    for (const s of L.segments) {
      for (const v of [s.x, s.y, s.len]) expect(Number.isInteger(v)).toBe(true);
    }
  });
  it("同一の線分が2本存在しない(所有者は1つ)", () => {
    const keys = L.segments.map((s) => `${s.kind}:${s.x}:${s.y}:${s.len}:${s.style}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("全リーフブロックに HitRegion がある", () => {
    const leafIds: string[] = [];
    const walk = (qs: QNode[]) => qs.forEach((q) => { if (q.block) leafIds.push(q.id); walk(q.children); });
    doc.sections.forEach((s) => walk(s.questions));
    expect(new Set(L.regions.map((r) => r.blockId))).toEqual(new Set(leafIds));
  });
  it("スナップショット(全線分リスト)", () => {
    // id はランダムのため座標系のみを固定化して比較する
    const stable = {
      segments: L.segments, shades: L.shades, meta: L.meta,
      texts: L.texts.map(({ blockId, ...t }) => t),
    };
    expect(stable).toMatchSnapshot();
  });
});
