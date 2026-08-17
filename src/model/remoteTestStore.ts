import type { SupabaseClient } from "@supabase/supabase-js";
import type { EditorDoc, LayoutConfig, SavedTest, TestSummary } from "./types";
import type { TestStore } from "./testStore";
import { hydrateSavedTest } from "./normalize";

// アカウントに保存する実装。ローカル実装と同じ TestStore なので、UI は
// どちらで動いているかを知らない。行の絞り込みは RLS(user_id = auth.uid())が
// 担うため、ここでは user_id を書くだけで読み出し条件には入れない。
interface Row {
  id: string;
  doc: EditorDoc;
  config: LayoutConfig;
  created_at: string;
  updated_at: string;
}

const toSaved = (r: Row): SavedTest =>
  hydrateSavedTest({
    id: r.id,
    doc: r.doc,
    config: r.config,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });

export function createRemoteTestStore(supabase: SupabaseClient, userId: string): TestStore {
  const nowIso = () => new Date().toISOString();

  const insertRow = async (t: SavedTest): Promise<SavedTest> => {
    const { error } = await supabase.from("tests").insert({
      id: t.id,
      user_id: userId,
      doc: t.doc,
      config: t.config,
      created_at: t.createdAt,
      updated_at: t.updatedAt,
    });
    if (error) throw new Error(error.message);
    return t;
  };

  return {
    async list(): Promise<TestSummary[]> {
      // 一覧に必要な列だけ引く(doc 全体は落とさない)。
      const { data, error } = await supabase
        .from("tests")
        .select("id, updated_at, doc->>title, doc->>gradeLabel")
        .order("updated_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []).map((r) => {
        const row = r as { id: string; updated_at: string; title: string | null; gradeLabel: string | null };
        return {
          id: row.id,
          title: row.title ?? "",
          gradeLabel: row.gradeLabel ?? "",
          updatedAt: row.updated_at,
        };
      });
    },

    async get(id) {
      const { data, error } = await supabase.from("tests").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? toSaved(data as Row) : null;
    },

    async create(init) {
      const at = nowIso();
      return insertRow({
        id: crypto.randomUUID(),
        doc: init.doc,
        config: init.config,
        createdAt: at,
        updatedAt: at,
      });
    },

    async save(id, patch) {
      const { error } = await supabase
        .from("tests")
        .update({ doc: patch.doc, config: patch.config, updated_at: nowIso() })
        .eq("id", id);
      if (error) throw new Error(error.message);
    },

    async duplicate(id) {
      const { data, error } = await supabase.from("tests").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw new Error("テストが見つかりません");
      const src = toSaved(data as Row);
      const at = nowIso();
      return insertRow({
        id: crypto.randomUUID(),
        doc: { ...src.doc, title: `${src.doc.title}(コピー)` },
        config: { ...src.config },
        createdAt: at,
        updatedAt: at,
      });
    },

    async remove(id) {
      const { error } = await supabase.from("tests").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
  };
}

// ローカルのテストをアカウントへ移す。id はどちらも UUID なので衝突しない前提だが、
// 同 id が既にある場合は updatedAt の新しい方を残す。呼び出し側が成功後に
// ローカルを空にする(共用 PC への残留を避けるため)。
export async function upsertForMigration(
  supabase: SupabaseClient,
  userId: string,
  t: SavedTest,
): Promise<void> {
  const { data, error } = await supabase
    .from("tests")
    .select("updated_at")
    .eq("id", t.id)
    .maybeSingle();
  if (error) throw new Error(error.message);

  if (data && (data as { updated_at: string }).updated_at >= t.updatedAt) return; // 既存の方が新しい

  const row = {
    id: t.id,
    user_id: userId,
    doc: t.doc,
    config: t.config,
    created_at: t.createdAt,
    updated_at: t.updatedAt,
  };
  const { error: upsertError } = await supabase.from("tests").upsert(row, { onConflict: "id" });
  if (upsertError) throw new Error(upsertError.message);
}
