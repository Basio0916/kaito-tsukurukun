import type { EditorDoc, LayoutConfig, SavedTest, TestSummary } from "./types";
import type { TestStore } from "./testStore";

export const TEST_KEY_PREFIX = "kaito-tsukurukun:test:";

// localStorage の必要な部分だけを受ける(テストで差し替えるため)。
export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const isSavedTest = (v: unknown): v is SavedTest => {
  if (typeof v !== "object" || v === null) return false;
  const t = v as Partial<SavedTest>;
  return typeof t.id === "string" && !!t.doc && !!t.config && typeof t.updatedAt === "string";
};

// テストごとに 1 キー(kaito-tsukurukun:test:<id>)。索引キーは持たず、一覧は
// キー走査で作る(索引とレコードの二重書き込みによる不整合を避ける)。
export function createLocalTestStore(opts?: {
  storage?: StorageLike;
  now?: () => string;
  newId?: () => string;
}): TestStore {
  const storage = opts?.storage ?? (localStorage as StorageLike);
  const now = opts?.now ?? (() => new Date().toISOString());
  const newId = opts?.newId ?? (() => crypto.randomUUID());

  const keyOf = (id: string) => `${TEST_KEY_PREFIX}${id}`;

  const readAll = (): SavedTest[] => {
    const out: SavedTest[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || !k.startsWith(TEST_KEY_PREFIX)) continue;
      const raw = storage.getItem(k);
      if (!raw) continue;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isSavedTest(parsed)) out.push(parsed);
      } catch {
        // 壊れたレコードは無視する(他のテストを巻き添えにしない)
      }
    }
    return out;
  };

  const write = (t: SavedTest) => storage.setItem(keyOf(t.id), JSON.stringify(t));

  const get = async (id: string): Promise<SavedTest | null> => {
    const raw = storage.getItem(keyOf(id));
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return isSavedTest(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };

  const create = async (init: { doc: EditorDoc; config: LayoutConfig }): Promise<SavedTest> => {
    const at = now();
    const t: SavedTest = { id: newId(), doc: init.doc, config: init.config, createdAt: at, updatedAt: at };
    write(t);
    return t;
  };

  return {
    async list(): Promise<TestSummary[]> {
      return readAll()
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
        .map((t) => ({
          id: t.id,
          title: t.doc.title,
          gradeLabel: t.doc.gradeLabel ?? "",
          updatedAt: t.updatedAt,
        }));
    },
    get,
    create,
    async save(id, patch) {
      const prev = await get(id);
      write({
        id,
        doc: patch.doc,
        config: patch.config,
        createdAt: prev?.createdAt ?? now(),
        updatedAt: now(),
        // 編集の保存でフィードバックの記録を落とさない
        ...(prev?.feedbackAskedAt ? { feedbackAskedAt: prev.feedbackAskedAt } : {}),
      });
    },
    async duplicate(id) {
      const src = await get(id);
      if (!src) throw new Error("テストが見つかりません");
      // feedbackAskedAt は引き継がない(複製先では改めて 1 回聞く)
      return create({
        doc: { ...src.doc, title: `${src.doc.title}(コピー)` },
        config: { ...src.config },
      });
    },
    async markFeedbackAsked(id, at) {
      const prev = await get(id);
      if (!prev) return;
      write({ ...prev, feedbackAskedAt: at });
    },
    async remove(id) {
      storage.removeItem(keyOf(id));
    },
  };
}

// アプリが使う既定のストア(ブラウザの localStorage)。
export const localTestStore = (): TestStore => createLocalTestStore();
