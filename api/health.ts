import { createAdminClient } from "../src/server/supabaseAdmin.js";

// Supabase 無料プランは一定期間アクセスが無いとプロジェクトが一時停止する。
// 定期テストは季節利用で数か月の谷間があるため、Vercel Cron から週1で叩いて
// 起こしておく(vercel.json の crons)。運用者が手で叩いて疎通確認にも使う。
//
// anon キーでは RLS により feedback を select できない(insert のみ許可)ため、
// ここだけはサーバー専用の service role キーで読む。
interface RequestLike {
  method?: string;
}
interface ResponseLike {
  status(code: number): ResponseLike;
  json(body: object): void;
}

export default async function handler(_req: RequestLike, res: ResponseLike): Promise<void> {
  const admin = createAdminClient(process.env);
  if (!admin) {
    // どの変数が足りないかを名前だけ返す(値は返さない)。
    // 設定漏れの切り分けに毎回デプロイし直すのは高くつくので、ここで分かるようにする。
    const missing = [
      process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ? null : "VITE_SUPABASE_URL",
      process.env.SUPABASE_SERVICE_ROLE_KEY ? null : "SUPABASE_SERVICE_ROLE_KEY",
    ].filter(Boolean);
    res.status(500).json({
      ok: false,
      error: "Supabase の環境変数が設定されていません",
      missing,
    });
    return;
  }

  try {
    // 行を返す必要はない。接続してクエリが通ることだけを確かめる。
    const { error } = await admin.from("feedback").select("id").limit(1);
    if (error) {
      res.status(500).json({ ok: false, error: error.message });
      return;
    }
    res.status(200).json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e instanceof Error ? e.message : "unknown error" });
  }
}
