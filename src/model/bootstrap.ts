import type { EditorDoc } from "./types";
import { defaultLayoutConfig } from "./types";
import { newId } from "./tree";
import { defaultNameText, normalizeDoc } from "./normalize";
import type { TestStore } from "./testStore";
import type { StorageLike } from "./localTestStore";

// 旧バージョンの単一スロット保存キー(読み込みのみ。今回のリリースでは削除しない=
// ロールバック耐性のため。次のリリースで削除する)。
const LEGACY_KEYS = ["kaito-tsukurukun:doc", "toan:doc"];
// 初期化を 1 回に固定するマーカー。list() の判定だけだと、React StrictMode の
// 二重実行のように bootstrap が同時に走ったとき両方が「0 件」を見て引き継ぎが重複する。
// マーカーの読み書きは同期なので、await の前に立てれば競合しない。
const BOOTSTRAP_KEY = "kaito-tsukurukun:bootstrapped";
// かつてシードしたサンプルの id。サンプルのシードは廃止したが、既にシード済みの
// ブラウザではその 1 件が残っているので、件数制限とアンケートの判定のために読み取りは
// 残す(書き込む側はもう無い)。
const SAMPLE_ID_KEY = "kaito-tsukurukun:sampleId";

export function seededSampleId(storage: StorageLike = localStorage as StorageLike): string | null {
  try {
    return storage.getItem(SAMPLE_ID_KEY);
  } catch {
    return null;
  }
}

// 新規テストの中身。空の大問 1 つだけを持つ最小構成。
export const emptyDoc = (): EditorDoc => ({
  version: 1,
  title: "無題のテスト",
  nameText: defaultNameText(),
  sections: [{ id: newId(), label: "一", questions: [] }],
});

const readLegacyDoc = (storage: StorageLike): EditorDoc | null => {
  for (const key of LEGACY_KEYS) {
    const raw = storage.getItem(key);
    if (!raw) continue;
    try {
      const data: unknown = JSON.parse(raw);
      if (
        typeof data === "object" &&
        data !== null &&
        (data as EditorDoc).version === 1 &&
        Array.isArray((data as EditorDoc).sections)
      ) {
        return normalizeDoc(data);
      }
    } catch {
      // 壊れていれば次のキーへ
    }
  }
  return null;
};

// 初回だけ走る。旧データがあればそれを 1 件として引き継ぐ。無ければ何も作らない
// (先生は 0 件から自分のテストを作り始める)。2 回目以降は即座に何もしない。
export async function bootstrapLibrary(
  store: TestStore,
  storage: StorageLike = localStorage as StorageLike,
): Promise<void> {
  if (storage.getItem(BOOTSTRAP_KEY)) return;
  storage.setItem(BOOTSTRAP_KEY, "1"); // await の前に立てる(同時実行での重複引き継ぎ防止)

  const existing = await store.list();
  if (existing.length > 0) return;

  const legacy = readLegacyDoc(storage);
  if (!legacy) return;
  await store.create({ doc: legacy, config: defaultLayoutConfig() });
}
