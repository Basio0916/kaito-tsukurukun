import { createContext, use } from "react";
import type { Session } from "@supabase/supabase-js";

export interface SessionState {
  // 初回のセッション復元が終わるまでは "loading"。ここで待たないと
  // 「一瞬ログアウト状態に見えてローカルの一覧が出る」ちらつきが起きる。
  status: "loading" | "signedIn" | "signedOut";
  session: Session | null;
  userId: string | null;
  email: string | null;
}

export const SessionContext = createContext<SessionState>({
  status: "loading",
  session: null,
  userId: null,
  email: null,
});

export const useSession = (): SessionState => use(SessionContext);
