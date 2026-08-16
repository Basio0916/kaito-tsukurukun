import { useState } from "react";
import { Link } from "react-router-dom";
import { getSupabase } from "../lib/supabase";
import { useSession } from "../auth/session";
import { clearLocalTests } from "../model/migrateLocalToRemote";

const btn = {
  background: "#fff",
  border: "1px solid #ccc6b8",
  borderRadius: 6,
  padding: "6px 12px",
  fontSize: 13,
  cursor: "pointer",
  color: "#1f1d1a",
  textDecoration: "none",
  display: "inline-block",
} as const;

// 管理画面ヘッダのログイン状態。未ログインなら入口、ログイン中は
// メールアドレスとログアウト・退会。
export function AccountMenu() {
  const { status, email, session } = useSession();
  const [busy, setBusy] = useState(false);

  if (status === "loading") return null;

  if (status === "signedOut") {
    return (
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <Link to="/login" style={btn}>
          ログイン
        </Link>
        <Link to="/signup" style={{ ...btn, background: "#9b1c1c", color: "#fff", border: "none", fontWeight: 600 }}>
          アカウントを作る
        </Link>
      </div>
    );
  }

  const onSignOut = () => {
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(true);
    void supabase.auth.signOut().then(() => {
      // 共用 PC にデータを置き去りにしない。
      clearLocalTests();
      window.location.assign("/");
    });
  };

  const onDelete = () => {
    if (
      !window.confirm(
        "退会すると、アカウントと保存されている解答用紙がすべて削除されます。元に戻せません。よろしいですか?",
      )
    )
      return;
    const token = session?.access_token;
    if (!token) return;
    setBusy(true);
    void fetch("/api/account-delete", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("failed");
        const supabase = getSupabase();
        await supabase?.auth.signOut();
        clearLocalTests();
        window.location.assign("/");
      })
      .catch(() => {
        setBusy(false);
        window.alert("退会処理に失敗しました。時間をおいてお試しください。");
      });
  };

  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <span style={{ fontSize: 12, color: "#8a8578", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis" }}>
        {email}
      </span>
      <button style={btn} onClick={onSignOut} disabled={busy}>
        ログアウト
      </button>
      <button style={{ ...btn, color: "#8a1f1f" }} onClick={onDelete} disabled={busy}>
        退会
      </button>
    </div>
  );
}
