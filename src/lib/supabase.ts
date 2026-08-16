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
  cached = url && key
    ? createClient(url, key, {
        auth: {
          // 別の端末でメールのリンクを開けるようにするため implicit を明示する。
          // 職員室のPCでは私物のWebメールが開けないことが多く、登録の確認メールや
          // パスワード再設定のリンクは「職場のPCで申し込み → 手元のスマホで開く」
          // という使われ方をする。登録画面・再設定画面でもそう案内している。
          // PKCE はリクエストを開始した端末に残る検証コードを要求するため、この
          // 使い方だと失敗する。守っている情報は解答用紙の構造だけで生徒情報を
          // 含まないので、強度より「職員室で使えること」を優先する。
          // 既定値に任せると、ライブラリ側の既定が PKCE に変わった日に、
          // 案内文だけが残って静かに壊れる(しかも職員室の先生だけが登録できない
          // という、いちばん気づきにくい形で)。
          flowType: "implicit",
        },
      })
    : null;
  return cached;
}
