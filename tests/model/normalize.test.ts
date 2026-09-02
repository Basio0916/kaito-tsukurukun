import { describe, it, expect } from "vitest";
import {
  DEFAULT_GRADE_LABEL,
  defaultNameText,
  hydrateSavedTest,
  normalizeDoc,
  normalizeLayoutConfig,
} from "../../src/model/normalize";
import { createLocalTestStore, TEST_KEY_PREFIX, type StorageLike } from "../../src/model/localTestStore";
import { loadDraft, saveDraft } from "../../src/model/draft";
import { bootstrapLibrary } from "../../src/model/bootstrap";
import { defaultBlock, defaultLayoutConfig } from "../../src/model/types";
import type { EditorDoc, LayoutConfig, SavedTest } from "../../src/model/types";

class FakeStorage implements StorageLike {
  map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

describe("normalizeLayoutConfig", () => {
  it("設定を持たない(導入前の)紙面設定を既定値で補う", () => {
    const legacy = {
      paperSize: "A3",
      cellSizeMm: 8,
      showRubricBoxes: false,
      rubricCategories: ["知・技", "思・表"],
    };
    expect(normalizeLayoutConfig(legacy)).toEqual({
      ...legacy,
      // 旧い既定の観点名は言い換える
      rubricCategories: ["知・技", "思・判・表"],
      showPoints: false,
      rubricBandMode: "columns",
      showKantenTotals: false,
      titleSize: "m",
      nameSize: "m",
    });
  });

  it("保存済みの値は保たれる", () => {
    const saved = {
      ...defaultLayoutConfig(),
      showPoints: true,
      rubricBandMode: "sections" as const,
      showKantenTotals: true,
      titleSize: "l" as const,
      nameSize: "s" as const,
    };
    expect(normalizeLayoutConfig(saved)).toEqual(saved);
  });

  it("不正値・欠損はすべて既定値に倒す", () => {
    const broken = {
      paperSize: "B5",
      cellSizeMm: 0,
      showRubricBoxes: "yes",
      rubricCategories: [],
      showPoints: 1,
      rubricBandMode: "rows",
      titleSize: "xl",
    };
    expect(normalizeLayoutConfig(broken)).toEqual(defaultLayoutConfig());
    expect(normalizeLayoutConfig(null)).toEqual(defaultLayoutConfig());
    expect(normalizeLayoutConfig(undefined)).toEqual(defaultLayoutConfig());
  });
});

describe("normalizeDoc", () => {
  const base = { version: 1, title: "T", sections: [{ id: "s1", label: "一", questions: [] }] };

  it("氏名欄が無く学年ラベルがあれば、そこから既定の形を組み立てる", () => {
    const d = normalizeDoc({ ...base, gradeLabel: "二年" });
    expect(d.nameText).toBe("二年　　組　　　号　氏名　　　　　　　　");
    expect(d.gradeLabel).toBe("二年"); // 旧フィールドはそのまま残す(読むだけ)
  });

  it("氏名欄も学年ラベルも無ければ既定の学年で組み立てる", () => {
    expect(normalizeDoc(base).nameText).toBe(defaultNameText(DEFAULT_GRADE_LABEL));
  });

  it("氏名欄があればそのまま使う(学年ラベルは無視する)", () => {
    const d = normalizeDoc({ ...base, gradeLabel: "二年", nameText: "教室名　　氏名　　" });
    expect(d.nameText).toBe("教室名　　氏名　　");
  });

  it("空文字の氏名欄は空文字のまま(先生が消した状態を尊重する)", () => {
    expect(normalizeDoc({ ...base, nameText: "" }).nameText).toBe("");
  });

  it("不正な doc も最低限の形に整える", () => {
    expect(normalizeDoc({ title: 1, sections: "x" })).toEqual({
      version: 1,
      title: "",
      sections: [],
      nameText: defaultNameText(),
    });
  });
});

describe("hydrateSavedTest", () => {
  it("doc と config の両方を正規化し、メタは保つ", () => {
    const raw = {
      id: "t1",
      doc: { version: 1, title: "T", gradeLabel: "一年", sections: [] },
      config: { paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true, rubricCategories: ["知・技"] },
      createdAt: "2026-08-01T00:00:00.000Z",
      updatedAt: "2026-08-02T00:00:00.000Z",
    } as unknown as SavedTest;
    const t = hydrateSavedTest(raw);
    expect(t.id).toBe("t1");
    expect(t.createdAt).toBe(raw.createdAt);
    expect(t.doc.nameText).toBe("一年　　組　　　号　氏名　　　　　　　　");
    expect(t.config.titleSize).toBe("m");
    expect(t.config.rubricCategories).toEqual(["知・技"]);
  });
});

// 呼び忘れが一番の事故なので、読み込みの経路すべてで同じ結果になることを押さえる。
describe("旧形式を 3 経路で開く", () => {
  // 導入前に保存された形(氏名欄も新しい設定も持たない)。
  const legacyDoc = {
    version: 1,
    title: "旧データのテスト",
    gradeLabel: "二年",
    sections: [
      { id: "s1", label: "一", questions: [{ id: "a", label: "問一", children: [], block: defaultBlock() }] },
    ],
  } as unknown as EditorDoc;
  const legacyConfig = {
    paperSize: "B4",
    cellSizeMm: 10,
    showRubricBoxes: true,
    rubricCategories: ["知・技", "思・表"],
  } as unknown as LayoutConfig;

  const expected = {
    nameText: "二年　　組　　　号　氏名　　　　　　　　",
    config: defaultLayoutConfig(),
  };

  it("ローカル保存から開く", async () => {
    const storage = new FakeStorage();
    storage.setItem(
      `${TEST_KEY_PREFIX}t1`,
      JSON.stringify({
        id: "t1",
        doc: legacyDoc,
        config: legacyConfig,
        createdAt: "2026-08-01T00:00:00.000Z",
        updatedAt: "2026-08-01T00:00:00.000Z",
      }),
    );
    const t = await createLocalTestStore({ storage }).get("t1");
    expect(t!.doc.nameText).toBe(expected.nameText);
    expect(t!.config).toEqual(expected.config);
  });

  it("下書きから開く", () => {
    const storage = new FakeStorage();
    saveDraft(
      "t1",
      { doc: legacyDoc, config: legacyConfig, updatedAt: "2026-08-01T00:00:00.000Z" },
      storage,
    );
    const d = loadDraft("t1", storage)!;
    expect(d.doc.nameText).toBe(expected.nameText);
    expect(d.config).toEqual(expected.config);
  });

  it("旧単一スロット(bootstrap)から引き継ぐ", async () => {
    const storage = new FakeStorage();
    const store = createLocalTestStore({ storage });
    storage.setItem("kaito-tsukurukun:doc", JSON.stringify(legacyDoc));
    await bootstrapLibrary(store, storage);

    const id = (await store.list())[0].id;
    const t = await store.get(id);
    expect(t!.doc.nameText).toBe(expected.nameText);
    expect(t!.config).toEqual(expected.config);
  });
});

describe("normalizeDoc: 模範解答の補完", () => {
  it("模範解答フィールドの無い旧データは未入力(空)として読める", () => {
    const raw = {
      version: 1, title: "t", nameText: "n",
      sections: [{ id: "s", label: "一", questions: [
        { id: "q", label: "問一", children: [], block: { ...defaultBlock(), answer: undefined } },
        { id: "p", label: "問二", children: [
          { id: "c", label: "①", children: [], block: { ...defaultBlock(), answer: { text: "花" } } },
        ] },
        { id: "b", label: "", children: [], block: { ...defaultBlock(), type: "break", answer: undefined } },
      ] }],
    };
    const doc = normalizeDoc(raw);
    const [q, p, b] = doc.sections[0].questions;
    expect(q.block!.answer).toEqual({ text: "", start: "", end: "", marks: [] });
    // 部分欠損は残りだけ補う
    expect(p.children[0].block!.answer).toEqual({ text: "花", start: "", end: "", marks: [] });
    // 改行ブロックには持たせない
    expect(b.block!.answer).toBeUndefined();
  });
  it("不正な型の値は空に倒す", () => {
    const raw = {
      version: 1, title: "t", nameText: "n",
      sections: [{ id: "s", label: "一", questions: [
        { id: "q", label: "問一", children: [], block: { ...defaultBlock(), answer: { text: 3, marks: "ア" } } },
      ] }],
    };
    expect(normalizeDoc(raw).sections[0].questions[0].block!.answer).toEqual({ text: "", start: "", end: "", marks: [] });
  });
});
