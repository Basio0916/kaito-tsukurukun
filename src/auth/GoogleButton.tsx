import { useState } from "react";
import { getSupabase } from "../lib/supabase";
import { ErrorNote, secondaryButton } from "./AuthShell";

// Google ログインは当面出さない。
//
// Google は、OAuth クライアントのリダイレクト先ドメインを所有していないアプリに対して、
// 同意画面にアプリ名ではなくホスト名を表示する(フィッシング対策)。リダイレクト先は
// Supabase の `<ref>.supabase.co` なので、先生には「nmghxqrynylzxfvxajvy.supabase.co に
// ログインします」と出る。見慣れないランダムな英数字のドメインは詐欺サイトの警告そのものに
// 見え、「先生個人が安心して使える」という前提と噛み合わない。
//
// 解消には Supabase のカスタムドメイン(有料)が要る。認証を auth.kaito-tsukurukun.com に
// すれば所有ドメインとして検証でき、アプリ名を出せる。課金の目処が立った時点で
// SHOW_GOOGLE_SIGN_IN を true に戻せば、この 1 行で復活する(Supabase 側の Google 設定は
// そのまま残してある)。
export const SHOW_GOOGLE_SIGN_IN = false;

// Google ログイン。学校の PC では accounts.google.com が遮断されていることが
// あるため、失敗したらメール+パスワードへ誘導する(design D10)。
export function GoogleButton({ label }: { label: string }) {
  const [failed, setFailed] = useState(false);

  const onClick = () => {
    const supabase = getSupabase();
    if (!supabase) {
      setFailed(true);
      return;
    }
    void supabase.auth
      .signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/` },
      })
      .then(({ error }) => {
        if (error) setFailed(true);
      })
      .catch(() => setFailed(true));
  };

  return (
    <>
      {failed && (
        <ErrorNote>
          Googleに接続できませんでした。学校のネットワークでは使えないことがあります。
          メールアドレスとパスワードでのログインをお試しください。
        </ErrorNote>
      )}
      <button type="button" style={secondaryButton} onClick={onClick}>
        {label}
      </button>
    </>
  );
}
