import { useState } from "react";
import { getSupabase } from "../lib/supabase";
import { ErrorNote, secondaryButton } from "./AuthShell";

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
