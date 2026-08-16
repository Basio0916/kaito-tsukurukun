import { createAdminClient, userIdFromAuthHeader } from "../src/server/supabaseAdmin.js";

// 退会。ユーザーの削除は service role でしかできないためサーバー側に置く。
// 消えるもの: アカウント本体と、FK の連鎖でそのアカウントのテスト全件。
// 残るもの: フィードバックの本文(user_id が null になり送信者と切り離される)。
interface RequestLike {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
}
interface ResponseLike {
  status(code: number): ResponseLike;
  json(body: object): void;
}

const headerValue = (v: string | string[] | undefined): string | undefined =>
  Array.isArray(v) ? v[0] : v;

export default async function handler(req: RequestLike, res: ResponseLike): Promise<void> {
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST のみ受け付けます" });
    return;
  }

  const admin = createAdminClient(process.env);
  if (!admin) {
    res.status(500).json({ error: "Supabase の環境変数が設定されていません" });
    return;
  }

  // 本人以外が他人のアカウントを消せないよう、必ずトークンから本人を特定する。
  const authorization = headerValue(req.headers?.authorization ?? req.headers?.Authorization);
  const userId = await userIdFromAuthHeader(admin, authorization);
  if (!userId) {
    res.status(401).json({ error: "ログインが必要です" });
    return;
  }

  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) {
    res.status(500).json({ error: "退会処理に失敗しました" });
    return;
  }
  res.status(200).json({ ok: true });
}
