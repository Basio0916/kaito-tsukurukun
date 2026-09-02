import { describe, it, expect } from "vitest";
import { layoutSheet } from "../../src/engine/layout";
import { importExtraction } from "../../src/model/importExtraction";
import { defaultBlock, emptyAnswer } from "../../src/model/types";
import type { Block, EditorDoc, LayoutConfig } from "../../src/model/types";
import type { ExtractionResult } from "../../src/model/schema";
import case01 from "../../eval/case01/extraction.json";

const config: LayoutConfig = {
  paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true,
  rubricCategories: ["知・技", "思・表"], showPoints: true,
};
const S = { cell: 10, furniture: 10, line: 1, label: 5, sectionGap: 10, rubricH: 7, titleW: 12, nameW: 16 };

const A = (over: Partial<ReturnType<typeof emptyAnswer>>) => ({ ...emptyAnswer(), ...over });
const blk = (over: Partial<Block>): Block => ({ ...defaultBlock(), ...over });
const doc = (blocks: Array<[string, Block]>): EditorDoc => ({
  version: 1, title: "T",
  sections: [{ id: "s1", label: "一", questions: blocks.map(([id, block]) => ({ id, label: id, children: [], block })) }],
});

// 模範解答の有無で紙面(線分・網掛け・領域・メタ)が変わらないこと。
function expectSheetInvariant(d: EditorDoc, cfg: LayoutConfig = config) {
  const off = layoutSheet(d, cfg, S, { showAnswers: false });
  const on = layoutSheet(d, cfg, S, { showAnswers: true });
  const plain = layoutSheet(d, cfg, S);
  expect(on.segments).toEqual(off.segments);
  expect(on.shades).toEqual(off.shades);
  expect(on.regions).toEqual(off.regions);
  expect(on.meta).toEqual(off.meta);
  expect(plain.texts).toEqual(off.texts);
  // 模範解答以外の文字(ラベル・固定印字・配点など)も同じ
  expect(on.texts.filter((t) => t.kind !== "answer" && t.kind !== "answerFree")).toEqual(off.texts);
  return { off, on };
}

const answers = (L: ReturnType<typeof layoutSheet>) =>
  L.texts.filter((t) => t.kind === "answer" || t.kind === "answerFree");

describe("模範解答は紙面を変えない(線分・網掛け・領域の不変)", () => {
  it("case01 の全設問に模範解答を入れても線分は同一", () => {
    const base = importExtraction(case01 as unknown as ExtractionResult);
    const filled: EditorDoc = {
      ...base,
      sections: base.sections.map((s) => ({
        ...s,
        questions: s.questions.map(function fill(q): typeof q {
          return {
            ...q,
            children: q.children.map(fill),
            block: q.block && q.block.type !== "break"
              ? { ...q.block, answer: A({ text: "あ".repeat(60) + "\n" + "い".repeat(30), start: "いづれの", end: "けれ。", marks: ["ア", "イ", "ウ", "エ"] }) }
              : q.block,
          };
        }),
      })),
    };
    const { on } = expectSheetInvariant(filled);
    expect(answers(on).length).toBeGreaterThan(0);
  });
  it("またぎ・自由枠・端点・記号を含む合成 doc でも同一", () => {
    const d = doc([
      ["q1", blk({ type: "cells", n: 40, prefix: "私は", suffix: "から。", answer: A({ text: "あ".repeat(50) }) })],
      ["q2", blk({ type: "box", n: 8, widthFactor: 2, answer: A({ text: "い".repeat(40) }) })],
      ["q3", blk({ type: "box", n: 30, answer: A({ text: "う".repeat(40) }) })],
      ["q4", blk({ type: "endpoints", nStart: 3, nEnd: 3, answer: A({ start: "いづれ", end: "けれ。" }) })],
      ["q5", blk({ type: "choice", count: 2, answer: A({ marks: ["ア", "ウ"] }) })],
      ["q6", blk({ type: "composition", n: 60, colLen: 20, answer: A({ text: "　春。\n　夏。" }) })],
    ]);
    expectSheetInvariant(d);
  });
});

describe("模範解答の印字位置", () => {
  it("マス目: prefix と suffix の間の空マスに上から順に入り、余りは空く", () => {
    const d = doc([["q1", blk({ type: "cells", n: 5, prefix: "私は", suffix: "から。", answer: A({ text: "嬉しい" }) })]]);
    const L = layoutSheet(d, config, S, { showAnswers: true });
    const col = L.texts.filter((t) => t.kind === "printed" || t.kind === "answer").sort((a, b) => a.y - b.y);
    expect(col.map((t) => t.content).join("")).toBe("私は嬉しいから。");
    expect(col.map((t) => t.kind)).toEqual(["printed", "printed", "answer", "answer", "answer", "printed", "printed", "printed"]);
    // 1 マスずつ(cell=10)並ぶ。空マス 2 つぶん(20)suffix の前に空く
    expect(col[4].y - col[2].y).toBe(20);
    expect(col[5].y - col[4].y).toBe(30);
    // 模範解答は縦書き・中サイズの em
    expect(col[2].vertical).toBe(true);
    expect(col[2].em).toBe(Math.round(S.cell * 0.55));
  });
  it("字数超過ぶんは印字しない", () => {
    const d = doc([["q1", blk({ type: "cells", n: 3, answer: A({ text: "あいうえ" }) })]]);
    const L = layoutSheet(d, config, S, { showAnswers: true });
    expect(answers(L).map((t) => t.content)).toEqual(["あ", "い", "う"]);
  });
  it("列またぎ: 1 列目の続きが 2 列目の先頭から続く", () => {
    // 列高 H は紙から導出されるので、H を確実に超える 40 字を入れて span にする
    const d = doc([["q1", blk({ type: "cells", n: 40, answer: A({ text: "あいうえおかきくけこ".repeat(4) }) })]]);
    const L = layoutSheet(d, config, S, { showAnswers: true });
    const xs = [...new Set(answers(L).map((t) => t.x))].sort((a, b) => a - b);
    expect(xs.length).toBeGreaterThan(1);
    // x は右端からの距離: 小さいほど右。右の列(1 列目)→左の列(2 列目)の順に通し読みすると元の文字列
    const text = xs.flatMap((x) => answers(L).filter((t) => t.x === x).sort((a, b) => a.y - b.y).map((t) => t.content)).join("");
    expect(text).toBe("あいうえおかきくけこ".repeat(4));
  });
  it("作文: 改行は次の行の先頭へ送る", () => {
    const d = doc([["q1", blk({ type: "composition", n: 40, colLen: 20, answer: A({ text: "　春。\n　夏。" }) })]]);
    const L = layoutSheet(d, config, S, { showAnswers: true });
    const an = answers(L);
    const xs = [...new Set(an.map((t) => t.x))].sort((a, b) => a - b);
    expect(xs).toHaveLength(2);
    const line = (x: number) => an.filter((t) => t.x === x).sort((a, b) => a.y - b.y);
    expect(line(xs[0]).map((t) => t.content).join("")).toBe("　春。");
    expect(line(xs[1]).map((t) => t.content).join("")).toBe("　夏。");
    // 2 行目も行頭(1 行目と同じ y)から始まる
    expect(line(xs[1])[0].y).toBe(line(xs[0])[0].y);
  });
  it("端点: 始めのマスと終わりのマスにそれぞれ入る", () => {
    const d = doc([["q1", blk({ type: "endpoints", nStart: 3, nEnd: 2, answer: A({ start: "いづれ", end: "けれ。" }) })]]);
    const L = layoutSheet(d, config, S, { showAnswers: true });
    const items = L.texts.filter((t) => t.kind === "marker" || t.kind === "answer").sort((a, b) => a.y - b.y);
    expect(items.map((t) => t.content).join("")).toBe("始いづれ終けれ");
  });
  it("記号: 解答数ぶんの枠に順に入り、未入力の枠は空く", () => {
    const d = doc([["q1", blk({ type: "choice", count: 3, answer: A({ marks: ["ア", "", "ウ"] }) })]]);
    const L = layoutSheet(d, config, S, { showAnswers: true });
    const an = answers(L).sort((a, b) => a.y - b.y);
    expect(an.map((t) => t.content)).toEqual(["ア", "ウ"]);
    expect(an[1].y - an[0].y).toBe(20);
  });
  it("自由枠(単一列): 生徒記入部分に 1 つの折り返しテキスト。短文は中サイズ、長文は縮む", () => {
    const short = layoutSheet(doc([["q1", blk({ type: "box", n: 8, suffix: "こと。", answer: A({ text: "花" }) })]]), config, S, { showAnswers: true });
    const f = answers(short);
    expect(f).toHaveLength(1);
    expect(f[0].kind).toBe("answerFree");
    expect(f[0].content).toBe("花");
    expect(f[0].em).toBe(Math.round(S.cell * 0.55));
    // suffix(こと。)より上、prefix なしなので枠の上端付近から
    const suf = short.texts.filter((t) => t.kind === "printed").sort((a, b) => a.y - b.y)[0];
    expect(f[0].y + f[0].h).toBeLessThanOrEqual(suf.y);

    const long = layoutSheet(doc([["q1", blk({ type: "box", n: 8, widthFactor: 2, answer: A({ text: "い".repeat(40) }) })]]), config, S, { showAnswers: true });
    const g = answers(long)[0];
    expect(g.kind).toBe("answerFree");
    expect(g.em!).toBeLessThan(Math.round(S.cell * 0.55));
    expect(Math.floor((g.w * 0.96) / g.em!) * Math.floor((g.h * 0.98) / g.em!)).toBeGreaterThanOrEqual(40);
  });
  it("自由枠(列またぎ): 1 マス 1 文字で流し込む", () => {
    const d = doc([["q1", blk({ type: "box", n: 40, answer: A({ text: "う".repeat(45) }) })]]);
    const L = layoutSheet(d, config, S, { showAnswers: true });
    const an = answers(L);
    expect(an.every((t) => t.kind === "answer")).toBe(true);
    expect(an).toHaveLength(40);
  });
  it("showAnswers を渡さなければ模範解答は出ない", () => {
    const d = doc([["q1", blk({ type: "cells", n: 3, answer: A({ text: "あ" }) })]]);
    expect(answers(layoutSheet(d, config, S))).toHaveLength(0);
  });
});
