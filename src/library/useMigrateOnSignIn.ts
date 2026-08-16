import { useEffect, useRef, useState } from "react";
import { getSupabase } from "../lib/supabase";
import { useSession } from "../auth/session";
import { migrateLocalToRemote } from "../model/migrateLocalToRemote";

// ログインが成立した直後に 1 回だけ、このブラウザのテストをアカウントへ移す。
// 戻り値は移した件数(未実行なら null)。呼び出し側が通知と一覧の読み直しに使う。
export function useMigrateOnSignIn(): number | null {
  const { status, userId } = useSession();
  const [moved, setMoved] = useState<number | null>(null);
  const doneFor = useRef<string | null>(null);

  useEffect(() => {
    if (status !== "signedIn" || !userId) return;
    if (doneFor.current === userId) return; // 同じユーザーで二重に走らせない
    doneFor.current = userId;

    const supabase = getSupabase();
    if (!supabase) return;
    void migrateLocalToRemote(supabase, userId)
      .then(setMoved)
      .catch(() => {
        // 失敗してもローカルは消さない(次回のログインで再試行される)
        doneFor.current = null;
      });
  }, [status, userId]);

  return moved;
}
