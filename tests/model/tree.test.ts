import { describe, it, expect } from "vitest";
import { countAnswerBlocks, flattenLeaves, findQ, mapQ, filterQ } from "../../src/model/tree";
import { defaultBlock, type QNode } from "../../src/model/types";

const leaf = (id: string, label: string): QNode =>
  ({ id, label, children: [], block: defaultBlock() });
const parent = (id: string, label: string, children: QNode[]): QNode =>
  ({ id, label, children });

const tree = [
  parent("p1", "問一", [leaf("a", "①"), leaf("b", "②")]),
  leaf("c", "問二"),
];

// ラベル文字列だけを取り出す補助(祖先チェーンの内容確認用)
const labels = (l: { ancestors: { label: string; starts: boolean }[] }) =>
  l.ancestors.map((a) => a.label);
// 部分木開始フラグ(pre として再掲される接尾)だけを取り出す補助
const starts = (l: { ancestors: { label: string; starts: boolean }[] }) =>
  l.ancestors.filter((a) => a.starts).map((a) => a.label);

describe("flattenLeaves", () => {
  it("末端リーフを文書順に返し、祖先ラベルを付ける", () => {
    const out = flattenLeaves(tree);
    expect(out.map((l) => l.q.id)).toEqual(["a", "b", "c"]);
    expect(labels(out[0])).toEqual(["問一"]);
    expect(labels(out[1])).toEqual(["問一"]);
    expect(labels(out[2])).toEqual([]);
  });
  it("各祖先の starts は「自分の部分木がこのリーフで始まる」ときだけ true", () => {
    const out = flattenLeaves(tree);
    // a=①: 問一の部分木の先頭 → 問一 starts
    expect(starts(out[0])).toEqual(["問一"]);
    // b=②: どの部分木の先頭でもない
    expect(starts(out[1])).toEqual([]);
    // c=問二: 祖先なし
    expect(starts(out[2])).toEqual([]);
  });
  it("多段(問二>{①(A,B),②(A,B)})で starts は開始する部分木の接尾になる", () => {
    const t2 = [
      parent("p", "問二", [
        parent("m1", "①", [leaf("1a", "A"), leaf("1b", "B")]),
        parent("m2", "②", [leaf("2a", "A"), leaf("2b", "B")]),
      ]),
    ];
    const out = flattenLeaves(t2);
    expect(out.map((l) => l.q.id)).toEqual(["1a", "1b", "2a", "2b"]);
    // 全リーフの祖先チェーンは [問二, ①/②]
    expect(labels(out[0])).toEqual(["問二", "①"]);
    expect(labels(out[2])).toEqual(["問二", "②"]);
    // ①A: 問二と①の両方の部分木がここで始まる
    expect(starts(out[0])).toEqual(["問二", "①"]);
    // ①B: どの部分木の先頭でもない
    expect(starts(out[1])).toEqual([]);
    // ②A: ②の部分木がここで始まる(問二はここで始まらない) ← バグ修正対象
    expect(starts(out[2])).toEqual(["②"]);
    // ②B: どの部分木の先頭でもない
    expect(starts(out[3])).toEqual([]);
  });
});

describe("tree utils", () => {
  it("findQ は深さ優先で id 一致ノードを返す", () => {
    expect(findQ(tree, "b")?.label).toBe("②");
    expect(findQ(tree, "zzz")).toBeNull();
  });
  it("mapQ は全ノードに fn を適用した新ツリーを返す(元は不変)", () => {
    const out = mapQ(tree, (x) => (x.id === "a" ? { ...x, label: "改" } : x));
    expect(findQ(out, "a")?.label).toBe("改");
    expect(findQ(tree, "a")?.label).toBe("①");
  });
  it("filterQ は pred=false のノードを子ごと除く", () => {
    const out = filterQ(tree, (x) => x.id !== "p1");
    expect(out.map((x) => x.id)).toEqual(["c"]);
  });
});

describe("countAnswerBlocks", () => {
  it("改行以外のリーフブロックを数える(親の問は子だけ数え、改行は数えない)", () => {
    const brk: QNode = { id: "br", label: "改行", children: [], block: { ...defaultBlock(), type: "break" } };
    expect(countAnswerBlocks(tree)).toBe(3); // ①②(親の問一は数えない)+ 問二
    expect(countAnswerBlocks([...tree, brk])).toBe(3);
    expect(countAnswerBlocks([brk])).toBe(0);
    expect(countAnswerBlocks([])).toBe(0);
  });
});
