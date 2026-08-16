import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { getSupabase } from "../lib/supabase";
import { SessionContext, type SessionState } from "./session";

// Supabase のセッションを購読して配る。ログイン/ログアウト/トークン更新は
// onAuthStateChange から流れてくるので、画面側は useSession() を見るだけでよい。
export function SessionProvider({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => getSupabase(), []);
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Supabase 未設定(ローカル開発など)ではログイン機能を使えない状態として扱う。
    if (!supabase) {
      setReady(true);
      return;
    }
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setReady(true);
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  const value: SessionState = useMemo(
    () => ({
      status: !ready ? "loading" : session ? "signedIn" : "signedOut",
      session,
      userId: session?.user.id ?? null,
      email: session?.user.email ?? null,
    }),
    [ready, session],
  );

  return <SessionContext value={value}>{children}</SessionContext>;
}
