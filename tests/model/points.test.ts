import { describe, it, expect } from "vitest";
import {
  countUnset,
  countUnsetPoints,
  pointsByKanten,
  roundPoints,
  sectionKantenTotals,
  sectionTotals,
  sumPoints,
  totalPoints,
} from "../../src/model/points";
import { defaultBlock } from "../../src/model/types";
import type { Block, EditorDoc, QNode } from "../../src/model/types";

const leaf = (id: string, block: Partial<Block>): QNode => ({
  id, label: id, children: [], block: { ...defaultBlock(), ...block },
});

// 大問一: 問一(親: ① 2点 / ② 3点)、問二 5点、改行
// 大問二: 問一 未設定、問二 4点(知・技)
const doc = (): EditorDoc => ({
  version: 1, title: "T",
  sections: [
    { id: "s1", label: "一", questions: [
      { id: "p", label: "問一", children: [
        leaf("c1", { points: 2 }),
        leaf("c2", { points: 3, kanten: "knowledge" }),
      ] },
      leaf("q2", { points: 5 }),
      leaf("brk", { type: "break" }),
    ] },
    { id: "s2", label: "二", questions: [
      leaf("q3", { points: null }),
      leaf("q4", { points: 4, kanten: "knowledge" }),
    ] },
  ],
});

describe("points", () => {
  it("sumPoints: 親の配点は子の合計になる", () => {
    const parent = doc().sections[0].questions[0];
    expect(sumPoints([parent])).toBe(5);
  });
  it("sectionTotals: 大問ごとの小計を返す", () => {
    expect(sectionTotals(doc())).toEqual([
      { id: "s1", label: "一", total: 10 },
      { id: "s2", label: "二", total: 4 },
    ]);
  });
  it("totalPoints: 紙面全体の合計(未設定は 0 として足す)", () => {
    expect(totalPoints(doc())).toBe(14);
  });
  it("pointsByKanten: 観点ごとに合計する", () => {
    expect(pointsByKanten(doc())).toEqual({ knowledge: 7, thinking: 7 });
  });
  it("pointsByKanten: 配点が 1 つも無い観点は null(分母は空欄)", () => {
    const d: EditorDoc = {
      version: 1, title: "T",
      sections: [{ id: "s1", label: "一", questions: [
        leaf("a", { points: 5, kanten: "knowledge" }),
        leaf("b", { points: null, kanten: "thinking" }),
      ] }],
    };
    expect(pointsByKanten(d)).toEqual({ knowledge: 5, thinking: null });
  });
  it("countUnset / countUnsetPoints: 未設定の解答欄を数える(改行は数えない)", () => {
    expect(countUnset(doc().sections[0].questions)).toBe(0);
    expect(countUnsetPoints(doc())).toBe(1);
  });
  it("改行ブロックは合計にも未設定数にも入らない", () => {
    const only: EditorDoc = {
      version: 1, title: "T",
      sections: [{ id: "s1", label: "一", questions: [leaf("brk", { type: "break" })] }],
    };
    expect(totalPoints(only)).toBe(0);
    expect(countUnsetPoints(only)).toBe(0);
  });
  it("記号ブロックの配点はブロック全体(解答数で割らない)", () => {
    const sign: EditorDoc = {
      version: 1, title: "T",
      sections: [{ id: "s1", label: "一", questions: [
        leaf("q", { type: "choice", count: 3, points: 6 }),
      ] }],
    };
    expect(totalPoints(sign)).toBe(6);
  });
  it("points フィールドを持たない旧データは未設定として扱う", () => {
    // 配点導入前の保存データ相当(points キー自体が無い)
    const old = defaultBlock() as Partial<Block>;
    delete old.points;
    const d: EditorDoc = {
      version: 1, title: "T",
      sections: [{ id: "s1", label: "一", questions: [
        { id: "a", label: "問一", children: [], block: old as Block },
        { id: "b", label: "問二", children: [], block: old as Block },
      ] }],
    };
    expect(totalPoints(d)).toBe(0);
    expect(countUnsetPoints(d)).toBe(2);
    expect(pointsByKanten(d)).toEqual({ knowledge: null, thinking: null });
  });
  it("sectionKantenTotals: 大問ごと・観点ごとに合計する", () => {
    // 大問一: 思・表 2+5=7 / 知・技 3、大問二: 知・技 4(思・表 は未設定のみ)
    expect(sectionKantenTotals(doc())).toEqual({
      s1: { knowledge: 3, thinking: 7 },
      s2: { knowledge: 4, thinking: null },
    });
  });
  it("sectionKantenTotals: 配点が 1 つも無い大問は null(分母は空欄)", () => {
    const d: EditorDoc = {
      version: 1, title: "T",
      sections: [{ id: "s3", label: "三", questions: [leaf("a", { points: null })] }],
    };
    expect(sectionKantenTotals(d)).toEqual({ s3: { knowledge: null, thinking: null } });
  });
  it("配点 0 は未設定と区別される", () => {
    const d: EditorDoc = {
      version: 1, title: "T",
      sections: [{ id: "s1", label: "一", questions: [leaf("a", { points: 0 })] }],
    };
    expect(totalPoints(d)).toBe(0);
    expect(countUnsetPoints(d)).toBe(0);
  });
});

describe("小数の配点", () => {
  const decDoc = (): EditorDoc => ({
    version: 1, title: "D",
    sections: [
      { id: "s1", label: "一", questions: [
        leaf("a", { points: 0.1 }),
        leaf("b", { points: 0.2, kanten: "knowledge" }),
        leaf("c", { points: 1.5 }),
      ] },
    ],
  });
  it("合計は浮動小数の誤差を残さない(0.1 + 0.2 + 1.5 = 1.8)", () => {
    expect(totalPoints(decDoc())).toBe(1.8);
    expect(sectionTotals(decDoc())[0].total).toBe(1.8);
  });
  it("観点ごとの合計も丸める", () => {
    const k = pointsByKanten(decDoc());
    expect(k.thinking).toBe(1.6);
    expect(k.knowledge).toBe(0.2);
    expect(sectionKantenTotals(decDoc()).s1.thinking).toBe(1.6);
  });
  it("roundPoints: 2 桁に丸め、負は 0 に倒す", () => {
    expect(roundPoints(1.005)).toBe(1.01);
    expect(roundPoints(0.125)).toBe(0.13);
    expect(roundPoints(2)).toBe(2);
    expect(roundPoints(-1)).toBe(0);
  });
});
