import type { EditorDoc, LayoutConfig, SavedTest } from "./types";
import type { StorageLike } from "./localTestStore";
import { normalizeDoc, normalizeLayoutConfig } from "./normalize";

// 保存に失敗した編集の退避先。テスト 1 件につき 1 つだけ持ち、後勝ちで上書きする
// (キューにはしない)。通信が戻ったら再送し、成功したら消す。
export const DRAFT_KEY_PREFIX = "kaito-tsukurukun:draft:";

export interface Draft {
  doc: EditorDoc;
  config: LayoutConfig;
  updatedAt: string;
}

const keyOf = (id: string) => `${DRAFT_KEY_PREFIX}${id}`;

export function saveDraft(id: string, draft: Draft, storage: StorageLike = localStorage as StorageLike): void {
  try {
    storage.setItem(keyOf(id), JSON.stringify(draft));
  } catch {
    // 下書きすら置けない場合は諦める(画面には「保存できていません」が出ている)
  }
}

export function loadDraft(id: string, storage: StorageLike = localStorage as StorageLike): Draft | null {
  try {
    const raw = storage.getItem(keyOf(id));
    if (!raw) return null;
    const d: unknown = JSON.parse(raw);
    if (typeof d !== "object" || d === null) return null;
    const draft = d as Partial<Draft>;
    if (!draft.doc || !draft.config || typeof draft.updatedAt !== "string") return null;
    return {
      doc: normalizeDoc(draft.doc),
      config: normalizeLayoutConfig(draft.config),
      updatedAt: draft.updatedAt,
    };
  } catch {
    return null;
  }
}

export function clearDraft(id: string, storage: StorageLike = localStorage as StorageLike): void {
  try {
    storage.removeItem(keyOf(id));
  } catch {
    // 消せなくても実害は無い(次の保存成功で上書きされる)
  }
}

// 開いたときにどちらを採るか。下書きが保存済みより新しければ下書きを採用する。
export function pickNewer(saved: SavedTest, draft: Draft | null): { doc: EditorDoc; config: LayoutConfig; fromDraft: boolean } {
  if (draft && draft.updatedAt > saved.updatedAt) {
    return { doc: draft.doc, config: draft.config, fromDraft: true };
  }
  return { doc: saved.doc, config: saved.config, fromDraft: false };
}
