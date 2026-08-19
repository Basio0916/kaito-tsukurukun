import { describe, it, expect } from "vitest";
import { createLocalTestStore, type StorageLike } from "../../src/model/localTestStore";
import { bootstrapLibrary, emptyDoc } from "../../src/model/bootstrap";
import { defaultBlock, defaultLayoutConfig } from "../../src/model/types";
import type { EditorDoc } from "../../src/model/types";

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

const legacyDoc: EditorDoc = {
  version: 1,
  title: "旧データのテスト",
  gradeLabel: "二年",
  sections: [
    { id: "s1", label: "一", questions: [{ id: "a", label: "問一", children: [], block: defaultBlock() }] },
  ],
};

const setup = () => {
  const storage = new FakeStorage();
  const store = createLocalTestStore({ storage });
  return { storage, store };
};

describe("bootstrapLibrary", () => {
  it("テストも旧データも無ければ何も作らない(0 件から始める)", async () => {
    const { storage, store } = setup();
    await bootstrapLibrary(store, storage);

    expect(await store.list()).toHaveLength(0);
  });

  it("旧データがあればそれを 1 件として引き継ぐ", async () => {
    const { storage, store } = setup();
    storage.setItem("kaito-tsukurukun:doc", JSON.stringify(legacyDoc));

    await bootstrapLibrary(store, storage);

    const list = await store.list();
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe("旧データのテスト");
    expect(list[0].gradeLabel).toBe("二年");
  });

  it("旧称キー(toan:doc)からも引き継ぐ", async () => {
    const { storage, store } = setup();
    storage.setItem("toan:doc", JSON.stringify(legacyDoc));

    await bootstrapLibrary(store, storage);
    expect((await store.list())[0].title).toBe("旧データのテスト");
  });

  it("引き継いだ後も旧キーは残す(ロールバック耐性)", async () => {
    const { storage, store } = setup();
    storage.setItem("kaito-tsukurukun:doc", JSON.stringify(legacyDoc));

    await bootstrapLibrary(store, storage);
    expect(storage.getItem("kaito-tsukurukun:doc")).not.toBeNull();
  });

  it("既にテストがあれば何も追加しない(旧データがあっても)", async () => {
    const { storage, store } = setup();
    await store.create({ doc: emptyDoc(), config: defaultLayoutConfig() });
    storage.setItem("kaito-tsukurukun:doc", JSON.stringify(legacyDoc));

    await bootstrapLibrary(store, storage);

    const list = await store.list();
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe("無題のテスト");
  });

  it("同時に走っても引き継ぎは 1 件だけ(StrictMode の二重実行)", async () => {
    const { storage, store } = setup();
    storage.setItem("kaito-tsukurukun:doc", JSON.stringify(legacyDoc));

    await Promise.all([bootstrapLibrary(store, storage), bootstrapLibrary(store, storage)]);

    expect(await store.list()).toHaveLength(1);
  });

  it("2 回目以降は何もしない(引き継いだ分を消しても復活しない)", async () => {
    const { storage, store } = setup();
    storage.setItem("kaito-tsukurukun:doc", JSON.stringify(legacyDoc));
    await bootstrapLibrary(store, storage);
    const migrated = (await store.list())[0];
    await store.remove(migrated.id);

    await bootstrapLibrary(store, storage);
    expect(await store.list()).toHaveLength(0);
  });

  it("旧データが壊れていれば何も作らない", async () => {
    const { storage, store } = setup();
    storage.setItem("kaito-tsukurukun:doc", "{ not json");

    await bootstrapLibrary(store, storage);
    expect(await store.list()).toHaveLength(0);
  });
});
