import { describe, it, expect } from "vitest";
import { answerSlots, blockCells, fitBoxEm } from "../../src/engine/blocks";
import { defaultBlock } from "../../src/model/types";

const b = (over: object) => ({ ...defaultBlock(), ...over });

describe("blockCells", () => {
  it("choice は解答数ぶん", () => {
    expect(blockCells(b({ type: "choice", count: 3 }))).toBe(3);
  });
  it("box は高さ字数換算(既定8)", () => {
    expect(blockCells(b({ type: "box", n: 4 }))).toBe(4);
    expect(blockCells(b({ type: "box", n: 0 }))).toBe(8);
  });
  it("box は prefix/suffix ぶんも高さに足す(F14-4)", () => {
    // 生徒記入部分 n + prefix + suffix の字数。n 未指定は既定8。
    expect(blockCells(b({ type: "box", n: 8, suffix: "べからず。" }))).toBe(13);
    expect(blockCells(b({ type: "box", n: 0, suffix: "べからず。" }))).toBe(13);
    expect(blockCells(b({ type: "box", n: 4, prefix: "例", suffix: "こと。" }))).toBe(8);
  });
  it("box の印字を小にすると印字は 0.5 マス送りになる(マス目型は 1 マスのまま)", () => {
    expect(blockCells(b({ type: "box", n: 8, prefix: "例", suffix: "こと。", printSize: "s" }))).toBe(10);
    expect(blockCells(b({ type: "box", n: 8, suffix: "こと。", printSize: "m" }))).toBe(11);
    expect(blockCells(b({ type: "cells", n: 8, suffix: "こと。", printSize: "s" }))).toBe(11);
  });
  it("endpoints は 始n + 終n + マーカー2(1つ 0.5 マス)", () => {
    expect(blockCells(b({ type: "endpoints", nStart: 5, nEnd: 3 }))).toBe(9);
  });
  it("マス目系は n + prefix + suffix の字数", () => {
    expect(blockCells(b({ type: "cells", n: 22, suffix: "べからず。" }))).toBe(27);
    expect(blockCells(b({ type: "cells", n: 10, prefix: "例" }))).toBe(11);
  });
});

describe("answerSlots(模範解答の空マスへの割り付け)", () => {
  const A = (over: object) => ({ text: "", start: "", end: "", marks: [], ...over });
  it("出さないときは生徒記入部分の長さぶん全 null", () => {
    expect(answerSlots(b({ type: "cells", n: 3, answer: A({ text: "あい" }) }), false)).toEqual([null, null, null]);
    expect(answerSlots(b({ type: "endpoints", nStart: 2, nEnd: 1 }), false)).toEqual([null, null, null]);
  });
  it("マス目は n に切り詰め、足りないマスは null", () => {
    expect(answerSlots(b({ type: "cells", n: 3, answer: A({ text: "あいうえ" }) }), true)).toEqual(["あ", "い", "う"]);
    expect(answerSlots(b({ type: "cells", n: 3, answer: A({ text: "あ" }) }), true)).toEqual(["あ", null, null]);
  });
  it("自由枠は n||8 マスぶん", () => {
    expect(answerSlots(b({ type: "box", n: 0, answer: A({ text: "花" }) }), true)).toHaveLength(8);
    expect(answerSlots(b({ type: "box", n: 2, answer: A({ text: "花" }) }), true)).toEqual(["花", null]);
  });
  it("作文は改行を行頭送りにしてから総字数に切り詰める", () => {
    expect(answerSlots(b({ type: "composition", n: 8, colLen: 15, answer: A({ text: "春。\n夏" }) }), true))
      .toEqual(["春", "。", null, null, null, null, null, null]);
  });
  it("端点は始め nStart・終わり nEnd の順に並ぶ", () => {
    expect(answerSlots(b({ type: "endpoints", nStart: 3, nEnd: 2, answer: A({ start: "いづれ", end: "けれ。" }) }), true))
      .toEqual(["い", "づ", "れ", "け", "れ"]);
  });
  it("記号は count ぶん、未入力は null", () => {
    expect(answerSlots(b({ type: "choice", count: 3, answer: A({ marks: ["ア", "", "ウ"] }) }), true)).toEqual(["ア", null, "ウ"]);
  });
  it("欠損(旧データ)は全 null", () => {
    const blk = b({ type: "cells", n: 2 });
    delete (blk as { answer?: unknown }).answer;
    expect(answerSlots(blk, true)).toEqual([null, null]);
  });
});

describe("fitBoxEm(自由枠の模範解答の字の高さ)", () => {
  // 内寸 幅 200 × 高さ 1600(=マス 200 × 8)。中サイズ em=110。
  it("短い文は上限(中サイズ)のまま", () => {
    expect(fitBoxEm(1, 200, 1600, 110, 40)).toBe(110);
    expect(fitBoxEm(14, 200, 1600, 110, 40)).toBe(110); // 1 行 14 字まで入る
  });
  it("長い文は行数 × 1 行の字数が足りる大きさまで下げる", () => {
    const em = fitBoxEm(40, 200, 1600, 110, 40);
    expect(em).toBeLessThan(110);
    expect(Math.floor((200 * 0.96) / em) * Math.floor((1600 * 0.98) / em)).toBeGreaterThanOrEqual(40);
    // 1 unit 大きいと収まらない(最大値を返している)
    expect(Math.floor((200 * 0.96) / (em + 1)) * Math.floor((1600 * 0.98) / (em + 1))).toBeLessThan(40);
  });
  it("収まらない長文は下限で止まる", () => {
    expect(fitBoxEm(10000, 200, 1600, 110, 40)).toBe(40);
  });
});
