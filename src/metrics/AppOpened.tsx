import { useEffect, useRef } from "react";
import { useSession } from "../auth/session";
import { logEvent } from "./logEvent";

/**
 * 「アプリを開いた」を 1 回だけ記録する。継続率(初回のあと戻ってきたか)の土台。
 *
 * セッションの復元が終わってから送る。ログイン中なら user_id も添えたいので
 * "loading" の間は待つ(複数端末の同一人物をアカウント基準で束ねられるようにする)。
 * 画面は描かない。
 */
export function AppOpened() {
  const { status, userId } = useSession();
  const sent = useRef(false);

  useEffect(() => {
    if (status === "loading" || sent.current) return;
    sent.current = true;
    logEvent("app_opened", undefined, { userId });
  }, [status, userId]);

  return null;
}
