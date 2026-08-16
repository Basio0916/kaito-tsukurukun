import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getSupabase } from "../lib/supabase";
import { AuthShell, ErrorNote, authField, authLabel, primaryButton } from "./AuthShell";
import { GoogleButton, SHOW_GOOGLE_SIGN_IN } from "./GoogleButton";

export default function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabase();
    if (!supabase) {
      setError("ログイン機能が利用できません。時間をおいてお試しください。");
      return;
    }
    setBusy(true);
    setError(null);
    void supabase.auth
      .signInWithPassword({ email, password })
      .then(({ error }) => {
        setBusy(false);
        // メールアドレスが存在するかどうかは明かさない(存在の探索を防ぐ)。
        if (error) {
          setError("メールアドレスまたはパスワードが正しくありません。");
          return;
        }
        navigate("/app");
      })
      .catch(() => {
        setBusy(false);
        setError("ログインできませんでした。通信状況をご確認ください。");
      });
  };

  return (
    <AuthShell title="ログイン">
      {error && <ErrorNote>{error}</ErrorNote>}

      <form onSubmit={onSubmit}>
        <div style={{ marginBottom: 12 }}>
          <label style={authLabel} htmlFor="login-email">
            メールアドレス
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={authField}
          />
        </div>

        <div style={{ marginBottom: 16 }}>
          <label style={authLabel} htmlFor="login-password">
            パスワード
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={authField}
          />
        </div>

        <button type="submit" style={primaryButton} disabled={busy}>
          {busy ? "ログイン中…" : "ログイン"}
        </button>
      </form>

      {SHOW_GOOGLE_SIGN_IN && (
        <>
          <div style={{ margin: "14px 0", textAlign: "center", fontSize: 12, color: "#8a8578" }}>
            または
          </div>
          <GoogleButton label="Googleでログイン" />
        </>
      )}

      <div style={{ marginTop: 16, fontSize: 13, lineHeight: 2 }}>
        <Link to="/reset-password" style={{ color: "#9b1c1c" }}>
          パスワードを忘れた場合
        </Link>
        <br />
        <Link to="/signup" style={{ color: "#9b1c1c" }}>
          アカウントを新規作成する
        </Link>
      </div>
    </AuthShell>
  );
}
