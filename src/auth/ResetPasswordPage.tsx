import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getSupabase } from "../lib/supabase";
import { useSession } from "./session";
import { AuthShell, ErrorNote, InfoNote, authField, authLabel, primaryButton } from "./AuthShell";

// 1 画面で 2 役: 通常はメール送信のフォーム、メールのリンクから戻ってきた
// (=一時的にログイン状態になっている)ときは新しいパスワードの設定フォーム。
export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const { status } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recovering, setRecovering] = useState(false);

  // 再設定リンクから開かれたかを URL とセッションで判定する。
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.includes("type=recovery") || status === "signedIn") setRecovering(true);
  }, [status]);

  const sendMail = (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabase();
    if (!supabase) {
      setError("この機能が利用できません。時間をおいてお試しください。");
      return;
    }
    setBusy(true);
    setError(null);
    void supabase.auth
      .resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` })
      .then(() => {
        setBusy(false);
        // 送信の成否でメールアドレスの存在を推測されないよう、常に同じ表示にする。
        setSent(true);
      })
      .catch(() => {
        setBusy(false);
        setSent(true);
      });
  };

  const setNewPassword = (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    void supabase.auth
      .updateUser({ password })
      .then(({ error }) => {
        setBusy(false);
        if (error) {
          setError("パスワードを変更できませんでした。リンクの有効期限が切れている可能性があります。");
          return;
        }
        navigate("/app");
      })
      .catch(() => {
        setBusy(false);
        setError("パスワードを変更できませんでした。");
      });
  };

  if (recovering) {
    return (
      <AuthShell title="新しいパスワードを設定">
        {error && <ErrorNote>{error}</ErrorNote>}
        <form onSubmit={setNewPassword}>
          <div style={{ marginBottom: 16 }}>
            <label style={authLabel} htmlFor="new-password">
              新しいパスワード
            </label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={authField}
            />
          </div>
          <button type="submit" style={primaryButton} disabled={busy}>
            {busy ? "変更中…" : "パスワードを変更する"}
          </button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="パスワードの再設定">
      {error && <ErrorNote>{error}</ErrorNote>}
      {sent ? (
        <>
          <InfoNote>
            入力されたメールアドレスが登録されていれば、再設定用のリンクを送りました。
          </InfoNote>
          <div style={{ fontSize: 13, color: "#5f5a4f", lineHeight: 1.8 }}>
            職場のパソコンでメールが開けない場合は、スマートフォンなど別の端末でリンクを開いて
            設定できます。
          </div>
        </>
      ) : (
        <form onSubmit={sendMail}>
          <div style={{ marginBottom: 16 }}>
            <label style={authLabel} htmlFor="reset-email">
              登録したメールアドレス
            </label>
            <input
              id="reset-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={authField}
            />
          </div>
          <button type="submit" style={primaryButton} disabled={busy}>
            {busy ? "送信中…" : "再設定用のメールを送る"}
          </button>
        </form>
      )}

      <div style={{ marginTop: 16, fontSize: 13 }}>
        <Link to="/login" style={{ color: "#9b1c1c" }}>
          ログイン画面へ戻る
        </Link>
      </div>
    </AuthShell>
  );
}
