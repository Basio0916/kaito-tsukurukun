import { describe, it, expect } from "vitest";
import { blockCells } from "../../src/engine/blocks";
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
