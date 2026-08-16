import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// サーバー(Vercel 関数)専用の Supabase クライアント。service role キーは RLS を
// 無視できる強い鍵なので、クライアントには絶対に出さない(VITE_ を付けない)。
// 使うのはヘルスチェックと退会だけ。
export function createAdminClient(env: Record<string, string | undefined>): SupabaseClient | null {
  const url = env.VITE_SUPABASE_URL ?? env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Authorization: Bearer <JWT> から本人を特定する。トークンの検証は Supabase に任せる
// (署名・失効の判定を自前で持たない)。取れなければ null。
export async function userIdFromAuthHeader(
  admin: SupabaseClient,
  authorization: string | undefined,
): Promise<string | null> {
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user.id;
}
