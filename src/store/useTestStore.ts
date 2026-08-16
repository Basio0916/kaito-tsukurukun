import { useMemo } from "react";
import { getSupabase } from "../lib/supabase";
import { useSession } from "../auth/session";
import { localTestStore } from "../model/localTestStore";
import { createRemoteTestStore } from "../model/remoteTestStore";
import type { TestStore } from "../model/testStore";

// いま使うストアを返す。ログイン中はアカウント、未ログインはこのブラウザ。
// 画面側はどちらかを知らない(TestStore として同じ形で使う)。
export function useTestStore(): { store: TestStore | null; signedIn: boolean; ready: boolean } {
  const { status, userId } = useSession();
  const supabase = useMemo(() => getSupabase(), []);

  return useMemo(() => {
    if (status === "loading") return { store: null, signedIn: false, ready: false };
    if (status === "signedIn" && supabase && userId) {
      return { store: createRemoteTestStore(supabase, userId), signedIn: true, ready: true };
    }
    return { store: localTestStore(), signedIn: false, ready: true };
  }, [status, userId, supabase]);
}
