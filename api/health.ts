import { createClient } from "@supabase/supabase-js";

// Supabase 無料プランは一定期間アクセスが無いとプロジェクトが一時停止する。
// 定期テストは季節利用で数か月の谷間があるため、Vercel Cron から週1で叩いて
// 起こしておく(vercel.json の crons)。運用者が手で叩いて疎通確認にも使う。
//
// anon キーでは RLS により feedback を select できない(insert のみ許可)ため、
// ここだけはサーバー専用の service role キーで読む。クライアントには絶対に出さない。
interface RequestLike {
  method?: string;
}
interface ResponseLike {
  status(code: number): ResponseLike;
  json(body: object): void;
}

export default async function handler(_req: RequestLike, res: ResponseLike): Promise<void> {
  const url = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    res.status(500).json({ ok: false, error: "Supabase の環境変数が設定されていません" });
    return;
  }

  try {
    const supabase = createClient(url, key);
    // 行を返す必要はない。接続してクエリが通ることだけを確かめる。
    const { error } = await supabase.from("feedback").select("id").limit(1);
    if (error) {
      res.status(500).json({ ok: false, error: error.message });
      return;
    }
    res.status(200).json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e instanceof Error ? e.message : "unknown error" });
  }
}
