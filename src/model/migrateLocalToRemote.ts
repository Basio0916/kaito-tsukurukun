import type { SupabaseClient } from "@supabase/supabase-js";
import { createLocalTestStore, TEST_KEY_PREFIX, type StorageLike } from "./localTestStore";
import { upsertForMigration } from "./remoteTestStore";

// ログイン成立直後に 1 回だけ走る。このブラウザに残っているテストを全件
// アカウントへ移し、成功したらローカルを空にする。
// ローカルを残さない理由: 次回ログイン時に二重に見える/再移送の判断が要る、
// そして職員室の共用 PC にデータを置き去りにしないため。
export async function migrateLocalToRemote(
  supabase: SupabaseClient,
  userId: string,
  storage: StorageLike = localStorage as StorageLike,
): Promise<number> {
  const local = createLocalTestStore({ storage });
  const summaries = await local.list();
  if (summaries.length === 0) return 0;

  let moved = 0;
  for (const s of summaries) {
    const t = await local.get(s.id);
    if (!t) continue;
    await upsertForMigration(supabase, userId, t);
    moved++;
  }

  // 移送に成功したものだけ消す(途中で失敗したら残りは次回に持ち越す)。
  for (const s of summaries) storage.removeItem(`${TEST_KEY_PREFIX}${s.id}`);
  return moved;
}

// ログアウト時にこのブラウザのテストと下書きを消す(共用 PC 対策)。
export function clearLocalTests(storage: StorageLike = localStorage as StorageLike): void {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && (k.startsWith(TEST_KEY_PREFIX) || k.startsWith("kaito-tsukurukun:draft:"))) keys.push(k);
  }
  for (const k of keys) storage.removeItem(k);
}
