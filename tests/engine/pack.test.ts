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
// 罫線ぶんの上乗せ(lineCells)は 0 にして、ラベル/マスの算術だけを見る
const pack = (qs: QNode[], h: number = H, lineCells = 0) => packSection(qs, h, lineCells);

describe("packSection", () => {
  it("収まるブロックは同一列に縦積み", () => {
    const units = pack([leaf("問一", { n: 3 }), leaf("問二", { n: 3 })], H);
    expect(units.length).toBe(1);
    expect(units[0].kind).toBe("col");
  });
  it("入らないブロックは分割せず次列へ(ブロック不可分)", () => {
    const units = pack([leaf("問一", { n: 5 }), leaf("問二", { n: 5 })], H);
    // 問一=0.5+5=5.5, 問二=5.5 → 合計11>H → 2列
    expect(units.length).toBe(2);
    expect(units.every((u) => u.kind === "col")).toBe(true);
  });
  it("列高を超えるブロックは span になり、chunk 合計 = セル数", () => {
    const q = leaf("問一", { n: 25 });
    const units = pack([q], H);
    expect(units[0].kind).toBe("span");
    const span = units[0] as Span;
    expect(span.chunks.reduce((a: number, c: number) => a + c, 0)).toBe(blockCells(q.block!));
    // ラベル1行 = 0.5 マス。端数はチャンクに使えないので実質 H-1 が上限
    expect(Math.max(...span.chunks)).toBeLessThanOrEqual(H - 1);
  });
  it("composition は colLen 単位で分割される", () => {
    const units = pack([leaf("問二", { type: "composition", n: 100, colLen: 20 })], 23);
    const span = units[0] as Span;
    expect(span.kind).toBe("span");
    expect(span.chunks).toEqual([20, 20, 20, 20, 20]);
  });
  it("祖先ラベルはグループ先頭に付き、改列時に再掲される", () => {
    const tree = [parent("問一", [leaf("①", { n: 6 }), leaf("②", { n: 6 })])];
    const units = pack(tree, H);
    // ① = (祖先1+自1)*0.5+6 = 7 → 列0。② は残り3に入らず改列 → 祖先再掲
    expect(units.length).toBe(2);
    expect((units[0] as Col).pieces[0].pre).toEqual(["問一"]);
    expect((units[1] as Col).pieces[0].pre).toEqual(["問一"]);
  });
  it("同一列のグループ2番目以降は祖先を表示しない", () => {
    const tree = [parent("問一", [leaf("①", { n: 2 }), leaf("②", { n: 2 })])];
    const units = pack(tree, H);
    expect((units[0] as Col).pieces[1].pre).toEqual([]);
  });
  it("改行ブロックは次のブロックを新しい列の先頭に送る(小ブロック2つが2列に)", () => {
    // 改行なしなら 問一(0.5+3)+問二(0.5+3)=7 <= H=10 で1列。改行を挟むと2列。
    const units = pack([leaf("問一", { n: 3 }), brk(), leaf("問二", { n: 3 })], H);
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
    const units = pack(tree, H);
    expect(units.length).toBe(2);
    expect((units[1] as Col).pieces[0].pre).toEqual(["問一b"]);
  });
  it("連続する改行でも空列は生じない(ちょうど2列)", () => {
    const units = pack([leaf("問一", { n: 3 }), brk(), brk(), leaf("問二", { n: 3 })], H);
    expect(units.length).toBe(2);
  });
  it("section 先頭・末尾の改行は無効果・クラッシュしない", () => {
    const units = pack([brk(), leaf("問一", { n: 3 }), brk()], H);
    expect(units.length).toBe(1);
    expect((units[0] as Col).pieces.map((p) => p.q.label)).toEqual(["問一"]);
  });
  it("またぎのラベル帯も col と同じ縦積みなので、祖先の行数ぶん予約する", () => {
    // 問四>{（１）,（２）}。（２）は 25 マスで H=10 を超えるので span。
    // 帯は「問四」「（２）」の2行 = 1 マスぶんなので chunkSize = floor(H-1) = 9。
    const tree = [parent("問四", [leaf("（１）", { n: 2 }), leaf("（２）", { n: 25 })])];
    const units = pack(tree, H);
    const span = units[1] as Span;
    expect(span.kind).toBe("span");
    expect(span.leaf.pre).toEqual(["問四"]);
    expect(span.chunks).toEqual([9, 9, 7]);
  });
  it("1列に収まりそうなギリギリのまたぎも、帯2行ぶん引いて2列に割る", () => {
    // （２）は 0.5+0.5+10=11 > H=10 で col に入らず span。帯2行=1マスぶん引いて chunkSize=9。
    const tree = [parent("問四", [leaf("（１）", { n: 1 }), leaf("（２）", { n: 10 })])];
    const units = pack(tree, H);
    const span = units[1] as Span;
    expect(span.chunks).toEqual([9, 1]);
  });
  it("またぎのあとは自動改列せず、最終列の余りに後続を積む", () => {
    // 問一 25マス(祖先なし=帯1行) → chunks=[9,9,7]。最終列は 帯0.5 + 7 = 7.5 使用、残り2.5。
    // 問二(0.5+1=1.5)はそこへ入るので新しい列を起こさない。
    const units = pack([leaf("問一", { n: 25 }), leaf("問二", { n: 1 })], H);
    expect(units.length).toBe(1);
    const span = units[0] as Span;
    expect(span.tail.map((p) => p.q.label)).toEqual(["問二"]);
  });
  it("またぎ最終列の余りに入らない後続は次の列へ送る", () => {
    // 問二(0.5+5=5.5) は残り2.5に入らない → span の左に新しい col。
    const units = pack([leaf("問一", { n: 25 }), leaf("問二", { n: 5 })], H);
    expect(units.length).toBe(2);
    expect((units[0] as Span).tail).toEqual([]);
    expect((units[1] as Col).pieces.map((p) => p.q.label)).toEqual(["問二"]);
  });
  it("またぎ直後に改行を置けば従来どおり改列する", () => {
    const units = pack([leaf("問一", { n: 25 }), brk(), leaf("問二", { n: 1 })], H);
    expect(units.length).toBe(2);
    expect((units[0] as Span).tail).toEqual([]);
    expect((units[1] as Col).pieces[0].pre).toEqual([]); // 列頭なので fullChain(祖先なし)
  });
  it("piece の境界罫線ぶん(lineCells)も予約するので、ぎりぎりの列は1つ溢れる", () => {
    // 1マスブロック(0.5+1=1.5)は H=10 に6個(9.0)。lineCells=0.1 を足すと1個1.6で
    // 6個=9.6 だが7個目は 11.2 で入らない…という境目を、罫線ぶんが効くかで見る。
    // lineCells=0 なら 1.5*6=9 + 7個目 1.5 = 10.5 でやはり6個。H=9.6 で差が出る。
    const six = () => Array.from({ length: 7 }, (_, i) => leaf(`問${i}`, { n: 1 }));
    expect((pack(six(), 9.6, 0)[0] as Col).pieces.length).toBe(6); // 1.5*6=9.0 ≤ 9.6
    expect((pack(six(), 9.6, 0.1)[0] as Col).pieces.length).toBe(6); // 1.6*6=9.6 ≤ 9.6
    expect((pack(six(), 9.5, 0.1)[0] as Col).pieces.length).toBe(5); // 1.6*6=9.6 > 9.5
  });
  it("またぎのチャンクも境界罫線ぶんを引いてから切り捨てる", () => {
    // 帯1行(0.5) + 罫線 0.1 → avail = floor(10 - 0.6) = 9
    const units = pack([leaf("問一", { n: 25 })], 10, 0.1);
    expect((units[0] as Span).chunks).toEqual([9, 9, 7]);
    // 罫線ぶんが 0.5 を超えると 1 マス減る: floor(10 - 0.5 - 0.6) = 8
    const units2 = pack([leaf("問一", { n: 25 })], 10, 0.6);
    expect((units2[0] as Span).chunks).toEqual([8, 8, 8, 1]);
  });
  it("中間祖先ラベルは部分木の開始リーフで再掲される(問二>{①(A,B),②(A,B)})", () => {
    // ユーザー報告ケース。1マスずつの小ブロックで H を十分大きくとり1列に収める。
    const tree = [
      parent("問二", [
        parent("①", [leaf("A", { n: 1 }), leaf("B", { n: 1 })]),
        parent("②", [leaf("A", { n: 1 }), leaf("B", { n: 1 })]),
      ]),
    ];
    // 各ピース高: (pre.length + 1)*0.5 + cells。①A=1.5+1=2.5, ①B=1.5, ②A=1+1=2, ②B=1.5 → 計7.5 < H
    const units = pack(tree, 20);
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

describe("自由枠の枠幅(widthFactor)による列の分離", () => {
  it("幅の違うブロックは同じ列に積まず、幅ごとに列を分ける", () => {
    const units = pack([
      leaf("問一", { n: 2 }),
      leaf("問二", { type: "box", n: 2, widthFactor: 2 }),
      leaf("問三", { type: "box", n: 2, widthFactor: 2 }),
      leaf("問四", { n: 2 }),
    ], H);
    // 問一 | 問二+問三(2倍幅) | 問四 の3列
    expect(units.length).toBe(3);
    expect(units.map((u) => (u as Col).pieces.length)).toEqual([1, 2, 1]);
  });
  it("幅の違うブロックはまたぎ最終列の余りにも積まない", () => {
    const units = pack([
      leaf("問一", { type: "box", n: 15, widthFactor: 1.5 }),
      leaf("問二", { n: 2 }),
    ], H);
    expect(units[0].kind).toBe("span");
    expect((units[0] as Span).tail.length).toBe(0);
    expect(units.length).toBe(2);
  });
  it("自由枠以外の widthFactor は無視する(同じ列に積む)", () => {
    const units = pack([leaf("問一", { n: 2, widthFactor: 2 }), leaf("問二", { n: 2 })], H);
    expect(units.length).toBe(1);
  });
});

describe("自由枠の小さい印字(0.5 マス送り)のまたぎ", () => {
  it("チャンクは要素境界で切り、生徒のマスを列またぎで割らない", () => {
    // 帯 0.5 → avail=9。要素は印字 0.5 + 生徒 1×15 + 印字 0.5。先頭列は 0.5+8=8.5
    // (次の生徒マスを足すと 9.5 で超える)、残りは 7+0.5。
    const q = leaf("問一", { type: "box", n: 15, prefix: "例", suffix: "。", printSize: "s" });
    const units = pack([q], H);
    expect(units[0].kind).toBe("span");
    const span = units[0] as Span;
    expect(span.chunks).toEqual([8.5, 7.5]);
    expect(span.chunks.reduce((a, c) => a + c, 0)).toBe(blockCells(q.block!));
  });
  it("印字だけでは列境界を越えられないときは生徒マスの手前で切る", () => {
    // avail=9。印字 3 文字(1.5) + 生徒 8 = 9.5 → 先頭列は 1.5+7=8.5、次列に 1 + 印字 0.5。
    const q = leaf("問一", { type: "box", n: 8, prefix: "例えば", suffix: "。", printSize: "s" });
    const span = pack([q], H)[0] as Span;
    expect(span.chunks).toEqual([8.5, 1.5]);
  });
});
