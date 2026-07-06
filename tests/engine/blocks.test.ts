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
  it("endpoints は 始n + 終n + マーカー2", () => {
    expect(blockCells(b({ type: "endpoints", nStart: 5, nEnd: 3 }))).toBe(10);
  });
  it("マス目系は n + prefix + suffix の字数", () => {
    expect(blockCells(b({ type: "cells", n: 22, suffix: "べからず。" }))).toBe(27);
    expect(blockCells(b({ type: "cells", n: 10, prefix: "例" }))).toBe(11);
  });
});
