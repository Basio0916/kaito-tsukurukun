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

// 2大問の doc(並び替え検証用)。各大問の設問 id で「まるごと移動」を確認する。
const doc2 = (): EditorDoc => ({
  version: 1, title: "T",
  sections: [
    { id: "s1", label: "五", questions: [
      { id: "a", label: "問一", children: [], block: defaultBlock() },
    ]},
    { id: "s2", label: "六", questions: [
      { id: "b", label: "問一", children: [], block: defaultBlock() },
    ]},
  ],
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
  it("updateSectionLabel: 対象大問のラベルだけ変わる(他は不変)", () => {
    const d1 = docReducer(doc2(), { type: "updateSectionLabel", index: 1, label: "七" });
    expect(d1.sections[1].label).toBe("七");
    expect(d1.sections[0].label).toBe("五");
    // 設問はそのまま
    expect(d1.sections[1].questions.map((q) => q.id)).toEqual(["b"]);
  });
  it("moveSection: 大問を設問ごと上下入替する", () => {
    const d1 = docReducer(doc2(), { type: "moveSection", index: 1, dir: -1 });
    expect(d1.sections.map((s) => s.label)).toEqual(["六", "五"]);
    // 設問が大問ごと一緒に動く
    expect(d1.sections[0].questions.map((q) => q.id)).toEqual(["b"]);
    expect(d1.sections[1].questions.map((q) => q.id)).toEqual(["a"]);
  });
  it("moveSection: 端では無変更", () => {
    const d1 = docReducer(doc2(), { type: "moveSection", index: 0, dir: -1 });
    expect(d1.sections.map((s) => s.label)).toEqual(["五", "六"]);
    const d2 = docReducer(doc2(), { type: "moveSection", index: 1, dir: 1 });
    expect(d2.sections.map((s) => s.label)).toEqual(["五", "六"]);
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
  describe("大問の削除と空の大問", () => {
    // 3 大問: 一(問 2 個)・二(問 1 個)・三(問 1 個)。
    const doc3 = (): EditorDoc => ({
      version: 1, title: "T",
      sections: [
        { id: "s1", label: "一", questions: [
          { id: "a", label: "問一", children: [], block: defaultBlock() },
          { id: "b", label: "問二", children: [], block: defaultBlock() },
        ]},
        { id: "s2", label: "二", questions: [{ id: "c", label: "問一", children: [], block: defaultBlock() }] },
        { id: "s3", label: "三", questions: [{ id: "d", label: "問一", children: [], block: defaultBlock() }] },
      ],
    });

    it("removeSection: 対象の大問だけが中身ごと消え、残りのラベルと中身は変わらない", () => {
      const d0 = doc3();
      const d1 = docReducer(d0, { type: "removeSection", index: 1 });
      expect(d1.sections.map((s) => s.label)).toEqual(["一", "三"]);
      expect(d1.sections[0]).toBe(d0.sections[0]);
      expect(d1.sections[1]).toBe(d0.sections[2]);
    });

    it("removeSection: 範囲外の index は無変更", () => {
      const d0 = doc3();
      expect(docReducer(d0, { type: "removeSection", index: 3 })).toBe(d0);
      expect(docReducer(d0, { type: "removeSection", index: -1 })).toBe(d0);
    });

    it("removeNode: 他の大問は空でも消えず、そのままのオブジェクトで残る", () => {
      const d0 = docReducer(doc3(), { type: "addSection" }); // 空の大問「四」
      const d1 = docReducer(d0, { type: "removeNode", id: "a" });
      expect(d1.sections.map((s) => s.label)).toEqual(["一", "二", "三", "四"]);
      expect(d1.sections[0].questions.map((q) => q.id)).toEqual(["b"]);
      expect(d1.sections[3]).toBe(d0.sections[3]);
      expect(d1.sections[1]).toBe(d0.sections[1]);
    });

    it("removeNode: 大問の最後のブロックを消すと、その大問だけが消える", () => {
      const d0 = docReducer(doc3(), { type: "addSection" });
      const d1 = docReducer(d0, { type: "removeNode", id: "c" });
      expect(d1.sections.map((s) => s.label)).toEqual(["一", "三", "四"]);
    });

    it("addSection: 間を消してから追加しても、ラベルは既存の最大の続き", () => {
      const d1 = docReducer(docReducer(doc3(), { type: "removeSection", index: 1 }), { type: "addSection" });
      expect(d1.sections.map((s) => s.label)).toEqual(["一", "三", "四"]);
    });

    it("addSection: 五・六 → 七 / 十 → 十一 / 十九 → 二十 / 漢数字として読めなければ数 + 1", () => {
      expect(docReducer(doc2(), { type: "addSection" }).sections[2].label).toBe("七");
      const withLabels = (...labels: string[]): EditorDoc => ({
        version: 1, title: "T",
        sections: labels.map((label, i) => ({ id: `s${i}`, label, questions: [] })),
      });
      expect(docReducer(withLabels("十"), { type: "addSection" }).sections[1].label).toBe("十一");
      expect(docReducer(withLabels("十九"), { type: "addSection" }).sections[1].label).toBe("二十");
      expect(docReducer(withLabels("二十三", "五"), { type: "addSection" }).sections[2].label).toBe("二十四");
      expect(docReducer(withLabels("漢字", "読解"), { type: "addSection" }).sections[2].label).toBe("三");
      expect(docReducer(withLabels(), { type: "addSection" }).sections[0].label).toBe("一");
    });
  });

  it("moveNode: break リーフを並べ替えできる", () => {
    let d = docReducer(doc(), { type: "addBreak", sectionIndex: 0 });
    const brkId = d.sections[0].questions[2].id;
    d = docReducer(d, { type: "moveNode", id: brkId, dir: -1 });
    expect(d.sections[0].questions.map((q) => q.id)).toEqual(["a", brkId, "b"]);
  });

  describe("addBlock: テンプレート引き継ぎ", () => {
    it("(a) 大問内の最後のブロックを引き継ぎ、prefix/low はリセットする", () => {
      const d0: EditorDoc = {
        version: 1, title: "T",
        sections: [{ id: "s1", label: "一", questions: [
          { id: "a", label: "問一", children: [], block: {
            type: "box", n: 6, prefix: "あ", suffix: "い", count: 1,
            kanten: "knowledge", low: true, reviewed: true,
          } },
        ]}],
      };
      const d1 = docReducer(d0, { type: "addBlock", sectionIndex: 0 });
      const added = d1.sections[0].questions[1].block!;
      expect(added.type).toBe("box");
      expect(added.n).toBe(6);
      expect(added.kanten).toBe("knowledge");
      expect(added.prefix).toBe("");
      expect(added.suffix).toBe("");
      expect(added.low).toBe(false);
      expect(added.reviewed).toBe(false);
    });
    it("(a') 配点も引き継ぐ(未設定なら未設定のまま)", () => {
      const withPoints: EditorDoc = {
        version: 1, title: "T",
        sections: [{ id: "s1", label: "一", questions: [
          { id: "a", label: "問一", children: [], block: { ...defaultBlock(), points: 3 } },
        ]}],
      };
      const d1 = docReducer(withPoints, { type: "addBlock", sectionIndex: 0 });
      expect(d1.sections[0].questions[1].block?.points).toBe(3);

      const unset: EditorDoc = {
        version: 1, title: "T",
        sections: [{ id: "s1", label: "一", questions: [
          { id: "a", label: "問一", children: [], block: { ...defaultBlock(), points: null } },
        ]}],
      };
      const d2 = docReducer(unset, { type: "addBlock", sectionIndex: 0 });
      expect(d2.sections[0].questions[1].block?.points).toBeNull();
    });
    it("(b) 大問が空なら前の大問の最後のブロックを引き継ぐ", () => {
      const d0: EditorDoc = {
        version: 1, title: "T",
        sections: [
          { id: "s1", label: "一", questions: [
            { id: "a", label: "問一", children: [], block: {
              ...defaultBlock(), type: "choice", count: 3,
            } },
          ]},
          { id: "s2", label: "二", questions: [] },
        ],
      };
      const d1 = docReducer(d0, { type: "addBlock", sectionIndex: 1 });
      const added = d1.sections[1].questions[0].block!;
      expect(added.type).toBe("choice");
      expect(added.count).toBe(3);
    });
    it("(c) どこにもブロックが無ければ defaultBlock", () => {
      const d0: EditorDoc = {
        version: 1, title: "T",
        sections: [{ id: "s1", label: "一", questions: [] }],
      };
      const d1 = docReducer(d0, { type: "addBlock", sectionIndex: 0 });
      expect(d1.sections[0].questions[0].block).toEqual(defaultBlock());
    });
    it("(d) 大問末尾が break ならその前のブロックを引き継ぐ", () => {
      const d0: EditorDoc = {
        version: 1, title: "T",
        sections: [{ id: "s1", label: "一", questions: [
          { id: "a", label: "問一", children: [], block: {
            ...defaultBlock(), type: "box", n: 7,
          } },
          { id: "brk", label: "改行", children: [], block: {
            ...defaultBlock(), type: "break",
          } },
        ]}],
      };
      const d1 = docReducer(d0, { type: "addBlock", sectionIndex: 0 });
      const added = d1.sections[0].questions[2].block!;
      expect(added.type).toBe("box");
      expect(added.n).toBe(7);
    });
  });

  describe("addChild: テンプレート引き継ぎ", () => {
    it("(a) 既存の子の最後のブロックを引き継ぐ", () => {
      const d0: EditorDoc = {
        version: 1, title: "T",
        sections: [{ id: "s1", label: "一", questions: [
          { id: "p", label: "問一", block: undefined, children: [
            { id: "c1", label: "①", children: [], block: {
              ...defaultBlock(), type: "cells", n: 15,
            } },
          ] },
        ]}],
      };
      const d1 = docReducer(d0, { type: "addChild", id: "p" });
      const p = findQ(d1.sections[0].questions, "p")!;
      const added = p.children[1].block!;
      expect(added.type).toBe("cells");
      expect(added.n).toBe(15);
    });
    it("(a') 子の配点も引き継ぐ", () => {
      const d0: EditorDoc = {
        version: 1, title: "T",
        sections: [{ id: "s1", label: "一", questions: [
          { id: "p", label: "問一", block: undefined, children: [
            { id: "c1", label: "①", children: [], block: { ...defaultBlock(), points: 2 } },
          ] },
        ]}],
      };
      const d1 = docReducer(d0, { type: "addChild", id: "p" });
      expect(findQ(d1.sections[0].questions, "p")!.children[1].block?.points).toBe(2);
    });
    it("(b) 子が無ければ対象ノード自身のブロックを引き継ぐ", () => {
      const d0: EditorDoc = {
        version: 1, title: "T",
        sections: [{ id: "s1", label: "一", questions: [
          { id: "p", label: "問一", children: [], block: {
            ...defaultBlock(), type: "box", n: 4, prefix: "X", low: true,
          } },
        ]}],
      };
      const d1 = docReducer(d0, { type: "addChild", id: "p" });
      const p = findQ(d1.sections[0].questions, "p")!;
      const added = p.children[0].block!;
      expect(added.type).toBe("box");
      expect(added.n).toBe(4);
      expect(added.prefix).toBe("");
      expect(added.low).toBe(false);
    });
    it("(c) 子も自身のブロックも無ければ defaultBlock", () => {
      const d0: EditorDoc = {
        version: 1, title: "T",
        sections: [{ id: "s1", label: "一", questions: [
          { id: "p", label: "問一", block: undefined, children: [] },
        ]}],
      };
      const d1 = docReducer(d0, { type: "addChild", id: "p" });
      const p = findQ(d1.sections[0].questions, "p")!;
      expect(p.children[0].block).toEqual(defaultBlock());
    });
  });
});

describe("模範解答(answer)", () => {
  it("update: answer を丸ごと差し替えられる(他のフィールドは不変)", () => {
    const doc: EditorDoc = {
      version: 1, title: "", sections: [{ id: "s", label: "一", questions: [
        { id: "q", label: "問一", children: [], block: { ...defaultBlock(), n: 5 } },
      ] }],
    };
    const answer = { text: "花", start: "", end: "", marks: [] };
    const next = docReducer(doc, { type: "update", id: "q", block: { answer } });
    expect(next.sections[0].questions[0].block!.answer).toEqual(answer);
    expect(next.sections[0].questions[0].block!.n).toBe(5);
    expect(doc.sections[0].questions[0].block!.answer).toEqual({ text: "", start: "", end: "", marks: [] });
  });
  it("addBlock / addChild: 前のブロックの模範解答は引き継がない", () => {
    const doc: EditorDoc = {
      version: 1, title: "", sections: [{ id: "s", label: "一", questions: [
        { id: "q", label: "問一", children: [], block: { ...defaultBlock(), n: 5, answer: { text: "花", start: "", end: "", marks: [] } } },
      ] }],
    };
    const added = docReducer(doc, { type: "addBlock", sectionIndex: 0 });
    const nb = added.sections[0].questions[1].block!;
    expect(nb.n).toBe(5);
    expect(nb.answer).toEqual({ text: "", start: "", end: "", marks: [] });
    const withChild = docReducer(doc, { type: "addChild", id: "q" });
    const child = withChild.sections[0].questions[0].children.at(-1)!.block!;
    expect(child.answer).toEqual({ text: "", start: "", end: "", marks: [] });
  });
});
