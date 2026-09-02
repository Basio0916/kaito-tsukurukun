import { describe, it, expect } from "vitest";
import {
  answerMarks,
  answerParts,
  compositionSlots,
  countAnswerStatus,
  isAnswerEmpty,
  isAnswerOver,
} from "../../src/model/answers";
import { defaultBlock, emptyAnswer } from "../../src/model/types";
import type { Block, SectionNode } from "../../src/model/types";

const b = (over: Partial<Block>): Block => ({ ...defaultBlock(), ...over });
const ans = (over: Partial<ReturnType<typeof emptyAnswer>>) => ({ ...emptyAnswer(), ...over });

describe("compositionSlots", () => {
  it("改行は次の行の先頭へ送り、残りのマスは null で埋める", () => {
    const s = compositionSlots("春。\n夏。", 5);
    expect(s).toEqual(["春", "。", null, null, null, "夏", "。"]);
  });
  it("行の境界ちょうどで改行しても空行を作らない", () => {
    expect(compositionSlots("あいうえお\nか", 5)).toEqual(["あ", "い", "う", "え", "お", "か"]);
  });
  it("CRLF も改行として扱う", () => {
    expect(compositionSlots("あ\r\nい", 3)).toEqual(["あ", null, null, "い"]);
  });
});

describe("answerParts / isAnswerOver", () => {
  it("マス目は字数が上限", () => {
    expect(answerParts(b({ type: "cells", n: 3, answer: ans({ text: "あいうえ" }) }))).toEqual([{ used: 4, limit: 3 }]);
    expect(isAnswerOver(b({ type: "cells", n: 3, answer: ans({ text: "あいうえ" }) }))).toBe(true);
    expect(isAnswerOver(b({ type: "cells", n: 3, answer: ans({ text: "あいう" }) }))).toBe(false);
  });
  it("作文は改行込みの使用マス数で判定する", () => {
    // 「春。」+ 改行で 5 マス使い、「夏。」で計 7 マス > 6
    expect(isAnswerOver(b({ type: "composition", n: 6, colLen: 15, answer: ans({ text: "春。\n夏。" }) }))).toBe(true);
  });
  it("端点抜き出しは始め・終わりを別々に判定する", () => {
    const blk = b({ type: "endpoints", nStart: 3, nEnd: 2, answer: ans({ start: "いづれ", end: "けれ。" }) });
    expect(answerParts(blk)).toEqual([{ used: 3, limit: 3 }, { used: 3, limit: 2 }]);
    expect(isAnswerOver(blk)).toBe(true);
  });
  it("記号枠は count ぶんを読み、余分な marks は無視・不足は空", () => {
    expect(answerMarks(b({ type: "choice", count: 3, answer: ans({ marks: ["ア", "ウ", "エ", "オ"] }) }))).toEqual(["ア", "ウ", "エ"]);
    expect(answerMarks(b({ type: "choice", count: 3, answer: ans({ marks: ["ア"] }) }))).toEqual(["ア", "", ""]);
    // 2 文字入っていても先頭 1 文字だけ使う(超過にはしない)
    expect(answerMarks(b({ type: "choice", count: 1, answer: ans({ marks: ["アイ"] }) }))).toEqual(["ア"]);
    expect(isAnswerOver(b({ type: "choice", count: 1, answer: ans({ marks: ["アイ"] }) }))).toBe(false);
  });
  it("自由枠は上限を持たない(縮めて収める)", () => {
    expect(isAnswerOver(b({ type: "box", n: 4, answer: ans({ text: "あ".repeat(50) }) }))).toBe(false);
  });
});

describe("isAnswerEmpty / countAnswerStatus", () => {
  it("欠損・空文字は未入力、改行ブロックは対象外", () => {
    const blk = b({ type: "cells" });
    delete blk.answer;
    expect(isAnswerEmpty(blk)).toBe(true);
    expect(isAnswerEmpty(b({ type: "endpoints", answer: ans({ end: "け" }) }))).toBe(false);
    expect(isAnswerEmpty(b({ type: "break" }))).toBe(false);
  });
  it("紙面全体の未入力数・超過数(親は子だけ数える)", () => {
    const sections: SectionNode[] = [
      { id: "s1", label: "一", questions: [
        { id: "a", label: "問一", children: [], block: b({ type: "cells", n: 2, answer: ans({ text: "あいう" }) }) },
        { id: "b", label: "問二", children: [], block: b({ type: "break" }) },
        { id: "c", label: "問三", children: [
          { id: "c1", label: "①", children: [], block: b({ type: "choice", count: 1 }) },
          { id: "c2", label: "②", children: [], block: b({ type: "choice", count: 1, answer: ans({ marks: ["ア"] }) }) },
        ] },
      ] },
      { id: "s2", label: "二", questions: [
        { id: "d", label: "問一", children: [], block: b({ type: "box" }) },
      ] },
    ];
    expect(countAnswerStatus(sections)).toEqual({ unset: 2, over: 1 });
  });
});
