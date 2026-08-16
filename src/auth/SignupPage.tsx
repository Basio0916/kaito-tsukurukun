import { useState } from "react";
import { Link } from "react-router-dom";
import { getSupabase } from "../lib/supabase";
import { AuthShell, ErrorNote, InfoNote, authField, authLabel, primaryButton } from "./AuthShell";
import { GoogleButton, SHOW_GOOGLE_SIGN_IN } from "./GoogleButton";

export default function SignupPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreed) {
      setError("利用規約とプライバシーポリシーへの同意が必要です。");
      return;
    }
    const supabase = getSupabase();
    if (!supabase) {
      setError("登録機能が利用できません。時間をおいてお試しください。");
      return;
    }
    setBusy(true);
    setError(null);
    void supabase.auth
      .signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/`,
          // 同意した日時を残す(いつの版に同意したかを後から追えるように)
          data: { terms_accepted_at: new Date().toISOString() },
        },
      })
      .then(({ error }) => {
        setBusy(false);
        if (error) {
          setError("登録できませんでした。入力内容をご確認ください。");
          return;
        }
        setSent(true);
      })
      .catch(() => {
        setBusy(false);
        setError("登録できませんでした。通信状況をご確認ください。");
      });
  };

  if (sent) {
    return (
      <AuthShell title="確認メールを送りました">
        <InfoNote>
          {email} 宛に確認メールを送りました。メール内のリンクを開くと登録が完了します。
        </InfoNote>
        <div style={{ fontSize: 13, color: "#5f5a4f", lineHeight: 1.8 }}>
          職場のパソコンでメールが開けない場合は、スマートフォンなど別の端末でリンクを開いても
          かまいません。完了後、このパソコンからログインできます。
        </div>
        <div style={{ marginTop: 16, fontSize: 13 }}>
          <Link to="/login" style={{ color: "#9b1c1c" }}>
            ログイン画面へ
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="アカウントを作る">
      <div style={{ fontSize: 13, color: "#5f5a4f", lineHeight: 1.8, marginBottom: 16 }}>
        アカウントを作ると、作った解答用紙が自宅でも職場でも同じように開けます。
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}

      <form onSubmit={onSubmit}>
        <div style={{ marginBottom: 12 }}>
          <label style={authLabel} htmlFor="signup-email">
            メールアドレス
          </label>
          <input
            id="signup-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={authField}
          />
        </div>

        <div style={{ marginBottom: 14 }}>
          <label style={authLabel} htmlFor="signup-password">
            パスワード
          </label>
          <input
            id="signup-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={authField}
          />
        </div>

        <label
          style={{
            display: "flex",
            alignItems: "start",
            gap: 7,
            marginBottom: 16,
            fontSize: 12,
            color: "#5f5a4f",
            lineHeight: 1.7,
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            style={{ marginTop: 2 }}
          />
          <span>
            <Link to="/terms" style={{ color: "#9b1c1c" }}>
              利用規約
            </Link>
            と
            <Link to="/privacy" style={{ color: "#9b1c1c" }}>
              プライバシーポリシー
            </Link>
            に同意します
          </span>
        </label>

        <button type="submit" style={primaryButton} disabled={busy}>
          {busy ? "登録中…" : "同意して登録する"}
        </button>
      </form>

      {SHOW_GOOGLE_SIGN_IN && (
        <>
          <div style={{ margin: "14px 0", textAlign: "center", fontSize: 12, color: "#8a8578" }}>
            または
          </div>
          <GoogleButton label="Googleで登録・ログイン" />
        </>
      )}

      <div style={{ marginTop: 16, fontSize: 13 }}>
        <Link to="/login" style={{ color: "#9b1c1c" }}>
          すでにアカウントをお持ちの方
        </Link>
      </div>
    </AuthShell>
  );
}
