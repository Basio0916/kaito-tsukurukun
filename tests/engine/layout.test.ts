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
const S = { cell: 10, line: 1, label: 6, sectionGap: 10, rubricH: 7, titleW: 12, nameW: 16 };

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
  it("上枠・ラベル下線・底線の横線は角重ね長で右辺 X から張られる(単一unit=最左延長込み len=12)", () => {
    // F6 Item A: 実線横線は右辺 X から角重ね(len=cell+line)。単一 unit の section は
    // 最右かつ最左なので最左延長 +line が付き len=W(12)。piece 外形範囲
    // (y ∈ [8, 36])に絞って上枠・ラベル下線・底線の3本を数える。
    const HW = S.cell + 2 * S.line;
    const h = L.segments.filter(
      (s) => s.kind === "h" && s.style === "solid" && s.len === HW && s.y >= 8 && s.y <= 36,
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

describe("観点表(rubric)の疎なマス描画と網掛け", () => {
  // 3列: 知識のみ / 思考のみ / 混在(2 piece・別観点) を別 section で作り、
  // それぞれ単一 col unit になるようにする(H=21 に十分収まる小さいブロック)。
  const rubricDoc: EditorDoc = {
    version: 1, title: "R",
    sections: [
      { id: "sK", label: "一", questions: [
        { id: "qK", label: "問一", children: [],
          block: { ...defaultBlock(), type: "choice", count: 2, kanten: "knowledge" } },
      ]},
      { id: "sT", label: "二", questions: [
        { id: "qT", label: "問二", children: [],
          block: { ...defaultBlock(), type: "choice", count: 2, kanten: "thinking" } },
      ]},
      { id: "sM", label: "三", questions: [
        { id: "qM1", label: "問三", children: [],
          block: { ...defaultBlock(), type: "choice", count: 2, kanten: "knowledge" } },
        { id: "qM2", label: "問四", children: [],
          block: { ...defaultBlock(), type: "choice", count: 2, kanten: "thinking" } },
      ]},
    ],
  };
  const L = layoutSheet(rubricDoc, config, S);
  const cellW = S.cell;
  const rubricH = S.rubricH;
  // 各 section は unit を1つずつ持つ。unit の右辺 x は HitRegion(col の外形 rect)から取る。
  const xK = L.regions.find((r) => r.blockId === "qK")!.rects[0].x;
  const xT = L.regions.find((r) => r.blockId === "qT")!.rects[0].x;
  const xM = L.regions.find((r) => r.blockId === "qM1")!.rects[0].x;
  // rubricY は3 unit で共通。row0 の上線 y の最小値(=rubricY)を段組みの y から求める。
  // rubric 帯の横線は解答列域より下にあるので、それらの y の最小を rubricY とする。
  const contentBottom = S.label + 2 + L.meta.H * S.cell; // ざっくり列域下端の下限
  const rubricHs = L.segments.filter((s) => s.kind === "h" && s.y > contentBottom);
  const rubricY = Math.min(...rubricHs.map((s) => s.y));

  // ある unit(右辺 x, 幅 cellW)の row(0|1)に閉じた矩形マスがあるか。
  // 上辺・下辺の h 線分と、左右の v 線分が矩形範囲を覆っていることを確認する。
  const cellExists = (x: number, row: 0 | 1): boolean => {
    const top = rubricY + row * rubricH;
    const bottom = top + rubricH;
    const bodyX = x + S.line;
    const hasH = (y: number) =>
      L.segments.some((s) => s.kind === "h" && s.style === "solid" && s.y === y &&
        s.x <= bodyX && s.x + s.len >= bodyX + cellW);
    // 左右の縦線(x=右辺, x=右辺+line+cell)がこの row の範囲を覆う
    const hasV = (vx: number) =>
      L.segments.some((s) => s.kind === "v" && s.style === "solid" && s.x === vx &&
        s.y <= top && s.y + s.len >= bottom);
    return hasH(top) && hasH(bottom) && hasV(x) && hasV(x + S.line + S.cell);
  };
  const shadeAt = (x: number, row: 0 | 1): boolean => {
    const top = rubricY + row * rubricH;
    return L.shades.some((r) => Math.abs(r.x - (x + S.line)) < 1 && Math.abs(r.y - top) < 1);
  };

  it("row0(知技)は知識を含む列(K・混在)だけに閉じた網掛けマスを出す", () => {
    expect(cellExists(xK, 0)).toBe(true);
    expect(cellExists(xM, 0)).toBe(true);
    expect(cellExists(xT, 0)).toBe(false); // 思考のみは row0 マスなし
    expect(shadeAt(xK, 0)).toBe(true);
    expect(shadeAt(xM, 0)).toBe(true);
  });
  it("row1(思表)は思考を含む列(T・混在)だけに閉じた非網掛けマスを出す", () => {
    expect(cellExists(xT, 1)).toBe(true);
    expect(cellExists(xM, 1)).toBe(true);
    expect(cellExists(xK, 1)).toBe(false); // 知識のみは row1 マスなし
    expect(shadeAt(xT, 1)).toBe(false);
    expect(shadeAt(xM, 1)).toBe(false);
  });
  it("線分の重複がない(疎マス化後も所有者は1つ)", () => {
    const keys = L.segments.map((s) => `${s.kind}:${s.x}:${s.y}:${s.len}:${s.style}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("端点抜き出しの 終 マーカー上線(要件§5.3: 境界線はマーカー側が所有)", () => {
  const epDoc: EditorDoc = {
    version: 1, title: "E",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "qe", label: "問一", children: [],
        block: { ...defaultBlock(), type: "endpoints", nStart: 3, nEnd: 2, kanten: "thinking" } },
    ]}],
  };
  const L = layoutSheet(epDoc, config, S);
  // piece の frameTop は HitRegion の外形 rect の y。
  const frameTop = L.regions.find((r) => r.blockId === "qe")!.rects[0].y;
  // labels は [問一] の1つ(section 直下・祖先なし)。
  const labels = 1;
  const bodyTop = frameTop + S.line + labels * S.label; // セル run 開始 y
  // run 順: 始marker(label) → 始cells(3*cell) → 終marker …
  const owariMarkerY = bodyTop + S.label + 3 * S.cell;
  // F6 Item A: 実線横線は右辺 X から角重ね。単一 unit(最右かつ最左)なので
  // 最左延長 +line が付き len=W(12)。regionX = 列の右辺。
  const regionX = L.regions.find((r) => r.blockId === "qe")!.rects[0].x;
  const HW = S.cell + 2 * S.line;

  it("終 マーカー帯の上端に実線の横線がある(始セル群との境界)", () => {
    const seg = L.segments.find(
      (s) => s.kind === "h" && s.style === "solid" && s.y === owariMarkerY &&
        s.x === regionX && s.len === HW,
    );
    expect(seg, `終マーカー上線 y=${owariMarkerY} x=${regionX} が無い`).toBeTruthy();
  });
  it("始 マーカーは piece 先頭なので上線を重複して出さない(ラベル下線が受ける)", () => {
    // 始マーカー帯の上端 = bodyTop。ここに来る solid 横線はラベル下線(len=HW)1本のみ。
    const at = L.segments.filter(
      (s) => s.kind === "h" && s.style === "solid" && s.y === bodyTop && s.x === regionX && s.len === HW,
    );
    expect(at.length).toBe(1);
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
