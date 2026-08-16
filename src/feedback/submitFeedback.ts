import { getSupabase } from "../lib/supabase";

export type FeedbackTrigger = "after_print" | "manual";

export interface FeedbackInput {
  usability: string;
  pain: string;
  contact: string;
  trigger: FeedbackTrigger;
  testId?: string | null;
}

// 送信できる最小条件: 少なくとも 1 欄に入力がある(DB の CHECK 制約と同じ判定を
// クライアント側でも先に行い、無駄な往復とエラー表示を避ける)。
export const hasAnyInput = (v: Pick<FeedbackInput, "usability" | "pain" | "contact">): boolean =>
  [v.usability, v.pain, v.contact].some((s) => s.trim().length > 0);

// テストの id は UUID(crypto.randomUUID)。旧データ移行などで UUID でない値が
// 入り得るため、DB の uuid 列に渡す前に形を確かめる(不正なら null で送る)。
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const trimOrNull = (s: string, max: number): string | null => {
  const t = s.trim();
  return t ? t.slice(0, max) : null;
};

// フィードバックを保存する。失敗は例外で伝える(呼び出し側が再送できるように、
// 入力はここでは破棄しない)。
export async function submitFeedback(input: FeedbackInput): Promise<void> {
  if (!hasAnyInput(input)) throw new Error("入力がありません");

  const supabase = getSupabase();
  if (!supabase) throw new Error("送信先が設定されていません");

  const { error } = await supabase.from("feedback").insert({
    trigger: input.trigger,
    test_id: input.testId && UUID_RE.test(input.testId) ? input.testId : null,
    usability: trimOrNull(input.usability, 2000),
    pain: trimOrNull(input.pain, 2000),
    contact: trimOrNull(input.contact, 200),
    user_agent: navigator.userAgent.slice(0, 500),
    app_version: __APP_VERSION__,
  });
  if (error) throw new Error(error.message);
}
