import { describe, it, expect } from "vitest";
import { flattenLeaves, findQ, mapQ, filterQ } from "../../src/model/tree";
import { defaultBlock, type QNode } from "../../src/model/types";

const leaf = (id: string, label: string): QNode =>
  ({ id, label, children: [], block: defaultBlock() });
const parent = (id: string, label: string, children: QNode[]): QNode =>
  ({ id, label, children });

const tree = [
  parent("p1", "問一", [leaf("a", "①"), leaf("b", "②")]),
  leaf("c", "問二"),
];

describe("flattenLeaves", () => {
  it("末端リーフを文書順に返し、祖先ラベルを付ける", () => {
    const out = flattenLeaves(tree);
    expect(out.map((l) => l.q.id)).toEqual(["a", "b", "c"]);
    expect(out[0].ancestors).toEqual(["問一"]);
    expect(out[1].ancestors).toEqual(["問一"]);
    expect(out[2].ancestors).toEqual([]);
  });
  it("グループ先頭のリーフだけ isGroupStart=true", () => {
    const out = flattenLeaves(tree);
    expect(out.map((l) => l.isGroupStart)).toEqual([true, false, true]);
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
