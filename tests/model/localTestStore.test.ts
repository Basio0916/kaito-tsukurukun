import { describe, it, expect } from "vitest";
import { createLocalTestStore, type StorageLike } from "../../src/model/localTestStore";
import { defaultBlock, defaultLayoutConfig } from "../../src/model/types";
import type { EditorDoc } from "../../src/model/types";

// localStorage の最小代替(vitest は node 環境のため実物が無い)。
class FakeStorage implements StorageLike {
  map = new Map<string, string>();
  quotaExceeded = false;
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
    if (this.quotaExceeded) throw new Error("QuotaExceededError");
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

const docOf = (title: string, gradeLabel = "三年"): EditorDoc => ({
  version: 1,
  title,
  gradeLabel,
  sections: [
    { id: "s1", label: "一", questions: [{ id: "a", label: "問一", children: [], block: defaultBlock() }] },
  ],
});

// 呼ぶたびに 1 秒進む時計(更新日時の順序を決定的にする)
const makeClock = () => {
  let t = Date.parse("2026-09-01T00:00:00.000Z");
  return () => {
    t += 1000;
    return new Date(t).toISOString();
  };
};

const setup = () => {
  const storage = new FakeStorage();
  const store = createLocalTestStore({ storage, now: makeClock() });
  return { storage, store };
};

describe("localTestStore", () => {
  it("create したテストを get で読み戻せる(doc と config の両方)", async () => {
    const { store } = setup();
    const config = { ...defaultLayoutConfig(), paperSize: "A3" as const, cellSizeMm: 8 };
    const created = await store.create({ doc: docOf("前期中間"), config });

    const got = await store.get(created.id);
    expect(got?.doc.title).toBe("前期中間");
    expect(got?.config.paperSize).toBe("A3");
    expect(got?.config.cellSizeMm).toBe(8);
  });

  it("テストごとに独立したキーへ保存する", async () => {
    const { storage, store } = setup();
    const a = await store.create({ doc: docOf("A"), config: defaultLayoutConfig() });
    const b = await store.create({ doc: docOf("B"), config: defaultLayoutConfig() });

    expect(a.id).not.toBe(b.id);
    expect(storage.getItem(`kaito-tsukurukun:test:${a.id}`)).not.toBeNull();
    expect(storage.getItem(`kaito-tsukurukun:test:${b.id}`)).not.toBeNull();
  });

  it("list は更新日時の降順で、タイトルと学年を doc から導出する", async () => {
    const { store } = setup();
    const a = await store.create({ doc: docOf("古い", "一年"), config: defaultLayoutConfig() });
    await store.create({ doc: docOf("新しい", "二年"), config: defaultLayoutConfig() });
    // a を更新して最新にする
    await store.save(a.id, { doc: docOf("古いが更新済み", "一年"), config: defaultLayoutConfig() });

    const list = await store.list();
    expect(list.map((t) => t.title)).toEqual(["古いが更新済み", "新しい"]);
    expect(list[0].gradeLabel).toBe("一年");
  });

  it("save は updatedAt を更新し createdAt を保つ", async () => {
    const { store } = setup();
    const created = await store.create({ doc: docOf("T"), config: defaultLayoutConfig() });
    await store.save(created.id, { doc: docOf("T2"), config: defaultLayoutConfig() });

    const got = await store.get(created.id);
    expect(got?.createdAt).toBe(created.createdAt);
    expect(got?.updatedAt).not.toBe(created.updatedAt);
    expect(got?.doc.title).toBe("T2");
  });

  it("duplicate はタイトルに(コピー)を付けた別テストを作り、元は変えない", async () => {
    const { store } = setup();
    const config = { ...defaultLayoutConfig(), paperSize: "A4" as const };
    const a = await store.create({ doc: docOf("前期中間"), config });

    const copy = await store.duplicate(a.id);
    expect(copy.id).not.toBe(a.id);
    expect(copy.doc.title).toBe("前期中間(コピー)");
    expect(copy.config.paperSize).toBe("A4");
    expect((await store.get(a.id))?.doc.title).toBe("前期中間");
  });

  it("remove したテストは list からも get からも消える", async () => {
    const { store } = setup();
    const a = await store.create({ doc: docOf("消す"), config: defaultLayoutConfig() });
    await store.remove(a.id);

    expect(await store.get(a.id)).toBeNull();
    expect(await store.list()).toHaveLength(0);
  });

  it("存在しない id の get は null", async () => {
    const { store } = setup();
    expect(await store.get("nope")).toBeNull();
  });

  it("保存できないときは例外で伝える", async () => {
    const { storage, store } = setup();
    const a = await store.create({ doc: docOf("T"), config: defaultLayoutConfig() });
    storage.quotaExceeded = true;

    await expect(store.save(a.id, { doc: docOf("T2"), config: defaultLayoutConfig() })).rejects.toThrow();
  });

  it("markFeedbackAsked は記録され、save で消えない", async () => {
    const { store } = setup();
    const a = await store.create({ doc: docOf("T"), config: defaultLayoutConfig() });

    await store.markFeedbackAsked(a.id, "2026-09-01T10:00:00.000Z");
    await store.save(a.id, { doc: docOf("T2"), config: defaultLayoutConfig() });

    expect((await store.get(a.id))?.feedbackAskedAt).toBe("2026-09-01T10:00:00.000Z");
  });

  it("duplicate は feedbackAskedAt を引き継がない(複製先では改めて聞く)", async () => {
    const { store } = setup();
    const a = await store.create({ doc: docOf("T"), config: defaultLayoutConfig() });
    await store.markFeedbackAsked(a.id, "2026-09-01T10:00:00.000Z");

    const copy = await store.duplicate(a.id);
    expect(copy.feedbackAskedAt).toBeUndefined();
    expect((await store.get(copy.id))?.feedbackAskedAt).toBeUndefined();
  });

  it("壊れたレコードは list から除外し、他のテストを巻き添えにしない", async () => {
    const { storage, store } = setup();
    await store.create({ doc: docOf("無事"), config: defaultLayoutConfig() });
    storage.setItem("kaito-tsukurukun:test:broken", "{ not json");

    const list = await store.list();
    expect(list.map((t) => t.title)).toEqual(["無事"]);
  });
});
