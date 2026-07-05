import { describe, it, expect } from "vitest";
import { docReducer } from "../../src/editor/reducer";
import { defaultBlock } from "../../src/model/types";
import type { EditorDoc } from "../../src/model/types";
import { findQ } from "../../src/model/tree";

const doc = (): EditorDoc => ({
  version: 1, title: "T",
  sections: [{ id: "s1", label: "一", questions: [
    { id: "a", label: "問一", children: [], block: defaultBlock() },
    { id: "b", label: "問二", children: [], block: defaultBlock() },
  ]}],
});

describe("docReducer", () => {
  it("update: block をパッチする(元は不変)", () => {
    const d0 = doc();
    const d1 = docReducer(d0, { type: "update", id: "a", block: { n: 22 } });
    expect(findQ(d1.sections[0].questions, "a")?.block?.n).toBe(22);
    expect(findQ(d0.sections[0].questions, "a")?.block?.n).toBe(10);
  });
  it("makeParent: 解答欄を①に移し②を追加して親化", () => {
    const d1 = docReducer(doc(), { type: "makeParent", id: "a" });
    const a = findQ(d1.sections[0].questions, "a")!;
    expect(a.block).toBeUndefined();
    expect(a.children.map((c) => c.label)).toEqual(["①", "②"]);
    expect(a.children[0].block?.n).toBe(10);
  });
  it("addChild: ①②…を自動採番", () => {
    let d = docReducer(doc(), { type: "makeParent", id: "a" });
    d = docReducer(d, { type: "addChild", id: "a" });
    expect(findQ(d.sections[0].questions, "a")!.children.map((c) => c.label))
      .toEqual(["①", "②", "③"]);
  });
  it("removeNode: 親は子ごと消え、空になった大問も消える", () => {
    let d = docReducer(doc(), { type: "removeNode", id: "a" });
    d = docReducer(d, { type: "removeNode", id: "b" });
    expect(d.sections.length).toBe(0);
  });
  it("moveNode: 同階層内で上下入替", () => {
    const d1 = docReducer(doc(), { type: "moveNode", id: "b", dir: -1 });
    expect(d1.sections[0].questions.map((q) => q.id)).toEqual(["b", "a"]);
    // 端では何もしない
    const d2 = docReducer(d1, { type: "moveNode", id: "b", dir: -1 });
    expect(d2.sections[0].questions.map((q) => q.id)).toEqual(["b", "a"]);
  });
  it("addSection: 漢数字を自動採番", () => {
    const d1 = docReducer(doc(), { type: "addSection" });
    expect(d1.sections[1].label).toBe("二");
  });
  it("addBreak: break リーフを section 末尾に追加する", () => {
    const d1 = docReducer(doc(), { type: "addBreak", sectionIndex: 0 });
    const qs = d1.sections[0].questions;
    expect(qs.length).toBe(3);
    expect(qs[2].block?.type).toBe("break");
    expect(qs[2].children).toEqual([]);
  });
  it("removeNode: break リーフを削除できる(childless でも刈られない)", () => {
    let d = docReducer(doc(), { type: "addBreak", sectionIndex: 0 });
    const brkId = d.sections[0].questions[2].id;
    // block を持つので removeNode 前は cleanup で刈られない
    expect(findQ(d.sections[0].questions, brkId)?.block?.type).toBe("break");
    d = docReducer(d, { type: "removeNode", id: brkId });
    expect(findQ(d.sections[0].questions, brkId)).toBeNull();
    expect(d.sections[0].questions.length).toBe(2);
  });
  it("moveNode: break リーフを並べ替えできる", () => {
    let d = docReducer(doc(), { type: "addBreak", sectionIndex: 0 });
    const brkId = d.sections[0].questions[2].id;
    d = docReducer(d, { type: "moveNode", id: brkId, dir: -1 });
    expect(d.sections[0].questions.map((q) => q.id)).toEqual(["a", brkId, "b"]);
  });
});
