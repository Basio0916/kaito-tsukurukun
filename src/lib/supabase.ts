import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// クライアントから直接 Supabase を叩く。anon キーは公開前提の設計で、読み書きの
// 可否は RLS が決める(feedback は insert のみ許可・select 不可)。
// 環境変数が未設定なら null を返し、呼び出し側は「送信できません」として扱う
// (ローカル開発や設定漏れでアプリ全体を落とさない)。
let cached: SupabaseClient | null | undefined;

export function getSupabase(): SupabaseClient | null {
  if (cached !== undefined) return cached;
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  cached = url && key ? createClient(url, key) : null;
  return cached;
}
