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
const brk = (): QNode =>
  ({ id: `t${n++}`, label: "改行", children: [], block: { ...defaultBlock(), type: "break" } });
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
  it("改行ブロックは次のブロックを新しい列の先頭に送る(小ブロック2つが2列に)", () => {
    // 改行なしなら 問一(1+3)+問二(1+3)=8 <= H=10 で1列。改行を挟むと2列。
    const units = packSection([leaf("問一", { n: 3 }), brk(), leaf("問二", { n: 3 })], H);
    expect(units.length).toBe(2);
    expect(units.every((u) => u.kind === "col")).toBe(true);
    expect((units[0] as Col).pieces.map((p) => p.q.label)).toEqual(["問一"]);
    expect((units[1] as Col).pieces.map((p) => p.q.label)).toEqual(["問二"]);
  });
  it("改行はグループを分割し、後半先頭で祖先チェーンを再掲する", () => {
    // 問一>{①,②}。①のあとに改行を入れると②は列頭に落ちるので祖先を再掲する。
    const tree = [parent("問一", [leaf("①", { n: 2 })]), brk(), parent("問一b", [leaf("②", { n: 2 })])];
    // 別々の親にすると分かりにくいので、同一親内の改行は範囲外。ここは section 直下の
    // 改行が「次リーフを列頭にする→ full chain 再掲」を確認する。
    const units = packSection(tree, H);
    expect(units.length).toBe(2);
    expect((units[1] as Col).pieces[0].pre).toEqual(["問一b"]);
  });
  it("連続する改行でも空列は生じない(ちょうど2列)", () => {
    const units = packSection([leaf("問一", { n: 3 }), brk(), brk(), leaf("問二", { n: 3 })], H);
    expect(units.length).toBe(2);
  });
  it("section 先頭・末尾の改行は無効果・クラッシュしない", () => {
    const units = packSection([brk(), leaf("問一", { n: 3 }), brk()], H);
    expect(units.length).toBe(1);
    expect((units[0] as Col).pieces.map((p) => p.q.label)).toEqual(["問一"]);
  });
  it("またぎのラベル帯は1行にマージされるので、祖先があっても予約は1行ぶん", () => {
    // 問四>{（１）,（２）}。（２）は 25 マスで H=10 を超えるので span。
    // 帯は「問四 （２）」の1行なので chunkSize = H-1 = 9(祖先ぶん引かない)。
    const tree = [parent("問四", [leaf("（１）", { n: 2 }), leaf("（２）", { n: 25 })])];
    const units = packSection(tree, H);
    const span = units[1] as Span;
    expect(span.kind).toBe("span");
    expect(span.leaf.pre).toEqual(["問四"]);
    expect(span.chunks).toEqual([9, 9, 7]);
  });
  it("またぎが1列に収まる幅だと帯に「問四 （２）」が入らないので、ラベルを縦積みして取り直す", () => {
    // （２）は 1+1+9=11 > H=10 で col に入らず span。1行帯なら chunkSize=9 で1列に
    // 収まってしまうが、1列幅の帯に「問四 （２）」は入らない(折り返して崩れる)。
    // → col と同じ縦積み(2行)にして chunkSize=8 → 8,1 の2列に割る。
    const tree = [parent("問四", [leaf("（１）", { n: 1 }), leaf("（２）", { n: 9 })])];
    const units = packSection(tree, H);
    const span = units[1] as Span;
    expect(span.band).toEqual(["問四", "（２）"]);
    expect(span.chunks).toEqual([8, 1]);
  });
  it("2列以上に広がる帯なら「問四 （２）」を1行にマージする", () => {
    const tree = [parent("問四", [leaf("（１）", { n: 1 }), leaf("（２）", { n: 10 })])];
    const units = packSection(tree, H);
    const span = units[1] as Span;
    expect(span.band).toEqual(["問四 （２）"]);
    expect(span.chunks).toEqual([9, 1]);
  });
  it("祖先がなければ帯は常に1行(自ラベルだけ)", () => {
    const span = packSection([leaf("問一", { n: 25 })], H)[0] as Span;
    expect(span.band).toEqual(["問一"]);
  });
  it("またぎのあとは自動改列せず、最終列の余りに後続を積む", () => {
    // 問一 25マス → chunks=[9,9,7]。最終列は 帯1 + 7 = 8 使用、残り2。
    // 問二(1+1=2)はそこへ入るので新しい列を起こさない。
    const units = packSection([leaf("問一", { n: 25 }), leaf("問二", { n: 1 })], H);
    expect(units.length).toBe(1);
    const span = units[0] as Span;
    expect(span.tail.map((p) => p.q.label)).toEqual(["問二"]);
  });
  it("またぎ最終列の余りに入らない後続は次の列へ送る", () => {
    // 問二(1+5=6) は残り2に入らない → span の左に新しい col。
    const units = packSection([leaf("問一", { n: 25 }), leaf("問二", { n: 5 })], H);
    expect(units.length).toBe(2);
    expect((units[0] as Span).tail).toEqual([]);
    expect((units[1] as Col).pieces.map((p) => p.q.label)).toEqual(["問二"]);
  });
  it("またぎ直後に改行を置けば従来どおり改列する", () => {
    const units = packSection([leaf("問一", { n: 25 }), brk(), leaf("問二", { n: 1 })], H);
    expect(units.length).toBe(2);
    expect((units[0] as Span).tail).toEqual([]);
    expect((units[1] as Col).pieces[0].pre).toEqual([]); // 列頭なので fullChain(祖先なし)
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
