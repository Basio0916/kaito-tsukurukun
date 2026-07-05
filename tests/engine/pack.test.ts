import { describe, it, expect } from "vitest";
import { packSection } from "../../src/engine/pack";
import type { Unit } from "../../src/engine/pack";
import { blockCells } from "../../src/engine/blocks";
import { defaultBlock } from "../../src/model/types";
import type { QNode } from "../../src/model/types";

type Span = Extract<Unit, { kind: "span" }>;
type Col = Extract<Unit, { kind: "col" }>;

let n = 0;
const leaf = (label: string, over: object = {}): QNode =>
  ({ id: `t${n++}`, label, children: [], block: { ...defaultBlock(), ...over } });
const parent = (label: string, children: QNode[]): QNode =>
  ({ id: `t${n++}`, label, children });
const H = 10;

describe("packSection", () => {
  it("収まるブロックは同一列に縦積み", () => {
    const units = packSection([leaf("問一", { n: 3 }), leaf("問二", { n: 3 })], H);
    expect(units.length).toBe(1);
    expect(units[0].kind).toBe("col");
  });
  it("入らないブロックは分割せず次列へ(ブロック不可分)", () => {
    const units = packSection([leaf("問一", { n: 5 }), leaf("問二", { n: 5 })], H);
    // 問一=1+5=6, 問二=6 → 合計12>H → 2列
    expect(units.length).toBe(2);
    expect(units.every((u) => u.kind === "col")).toBe(true);
  });
  it("列高を超えるブロックは span になり、chunk 合計 = セル数", () => {
    const q = leaf("問一", { n: 25 });
    const units = packSection([q], H);
    expect(units[0].kind).toBe("span");
    const span = units[0] as Span;
    expect(span.chunks.reduce((a: number, c: number) => a + c, 0)).toBe(blockCells(q.block!));
    expect(Math.max(...span.chunks)).toBeLessThanOrEqual(H - 1); // ラベル1個ぶん引く
  });
  it("composition は colLen 単位で分割される", () => {
    const units = packSection([leaf("問二", { type: "composition", n: 100, colLen: 20 })], 23);
    const span = units[0] as Span;
    expect(span.kind).toBe("span");
    expect(span.chunks).toEqual([20, 20, 20, 20, 20]);
  });
  it("祖先ラベルはグループ先頭に付き、改列時に再掲される", () => {
    const tree = [parent("問一", [leaf("①", { n: 6 }), leaf("②", { n: 6 })])];
    const units = packSection(tree, H);
    // ① = 祖先1+自1+6 = 8 → 列0。② は残り2に入らず改列 → 祖先再掲
    expect(units.length).toBe(2);
    expect((units[0] as Col).pieces[0].pre).toEqual(["問一"]);
    expect((units[1] as Col).pieces[0].pre).toEqual(["問一"]);
  });
  it("同一列のグループ2番目以降は祖先を表示しない", () => {
    const tree = [parent("問一", [leaf("①", { n: 2 }), leaf("②", { n: 2 })])];
    const units = packSection(tree, H);
    expect((units[0] as Col).pieces[1].pre).toEqual([]);
  });
  it("中間祖先ラベルは部分木の開始リーフで再掲される(問二>{①(A,B),②(A,B)})", () => {
    // ユーザー報告ケース。1マスずつの小ブロックで H を十分大きくとり1列に収める。
    const tree = [
      parent("問二", [
        parent("①", [leaf("A", { n: 1 }), leaf("B", { n: 1 })]),
        parent("②", [leaf("A", { n: 1 }), leaf("B", { n: 1 })]),
      ]),
    ];
    // 各ピース高: pre.length + 1(自ラベル) + cells。①A=2+1+1=4, ①B=1, ②A=1+1+1=3, ②B=1 → 計9 < H
    const units = packSection(tree, 20);
    expect(units.length).toBe(1);
    const col = units[0] as Col;
    expect(col.pieces.map((p) => p.pre)).toEqual([
      ["問二", "①"], // ①A: 問二と①の部分木がここで始まる
      [],            // ①B
      ["②"],         // ②A: ②の部分木がここで始まる ← 現状は落ちる(②が出ない)
      [],            // ②B
    ]);
  });
});
