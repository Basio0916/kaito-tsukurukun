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
// 二重実行のように bootstrap が同時に走ったとき両方が「0 件」を見てシードが重複する。
// マーカーの読み書きは同期なので、await の前に立てれば競合しない。
// 副次的な効果として、ユーザーが全件削除した後の再訪でサンプルが復活しない。
const BOOTSTRAP_KEY = "kaito-tsukurukun:bootstrapped";
// シードしたサンプルの id。未ログインの件数制限は「自分で作ったテスト」を数えるので、
// こちらから用意したサンプルは対象外にする(初回訪問者が 1 件も作れない状態を防ぐ)。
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

// 初回起動時にシードするサンプル。初見の人が「何ができるか」を見られる状態にする。
export const sampleDoc = (): EditorDoc => ({
  version: 1,
  title: "前期中間テスト(三年国語)",
  nameText: defaultNameText(),
  sections: [
    {
      id: newId(),
      label: "一",
      questions: [
        {
          id: newId(),
          label: "問一",
          children: [
            {
              id: newId(),
              label: "①",
              children: [],
              block: { type: "box", n: 4, prefix: "", suffix: "", count: 1, kanten: "knowledge", low: false, reviewed: false },
            },
            {
              id: newId(),
              label: "②",
              children: [],
              block: { type: "box", n: 4, prefix: "", suffix: "", count: 1, kanten: "knowledge", low: false, reviewed: false },
            },
          ],
        },
        {
          id: newId(),
          label: "問二",
          children: [],
          block: { type: "choice", n: 0, prefix: "", suffix: "", count: 1, kanten: "knowledge", low: false, reviewed: false },
        },
      ],
    },
  ],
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

// 初回だけ走る。旧データがあればそれを 1 件として引き継ぎ、無ければサンプルを
// 1 件シードする。既にテストがあれば何もしない。2 回目以降は即座に何もしない。
export async function bootstrapLibrary(
  store: TestStore,
  storage: StorageLike = localStorage as StorageLike,
): Promise<void> {
  if (storage.getItem(BOOTSTRAP_KEY)) return;
  storage.setItem(BOOTSTRAP_KEY, "1"); // await の前に立てる(同時実行での重複シード防止)

  const existing = await store.list();
  if (existing.length > 0) return;

  const legacy = readLegacyDoc(storage);
  const created = await store.create({ doc: legacy ?? sampleDoc(), config: defaultLayoutConfig() });
  // 旧データの引き継ぎは「その先生が作ったもの」なので印を付けない。
  if (!legacy) storage.setItem(SAMPLE_ID_KEY, created.id);
}
