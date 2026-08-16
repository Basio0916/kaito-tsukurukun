import { getSupabase } from "../lib/supabase";

export type FeedbackTrigger = "after_print" | "manual";

// 所要時間の区分。DB には表示文言ではなくこのコードで入れる(文言を変えても
// 過去データと突き合わせられる)。SQL 側の CHECK 制約と同じ集合。
export const MINUTES_OPTIONS = [
  { value: "lte5", label: "5分以下" },
  { value: "5to15", label: "5〜15分" },
  { value: "15to30", label: "15〜30分" },
  { value: "30to60", label: "30分〜1時間" },
  { value: "gt60", label: "1時間以上" },
] as const;
export type MinutesCode = (typeof MINUTES_OPTIONS)[number]["value"];

export interface FeedbackInput {
  minutes: MinutesCode | "";
  usability: string;
  pain: string;
  contactOk: boolean;
  trigger: FeedbackTrigger;
  testId?: string | null;
}

// 送信できる最小条件: 所要時間か自由記述のいずれかに中身がある。
// 連絡同意のチェックだけでは中身が無いので送らない(DB の CHECK と同じ判定)。
export const hasAnyInput = (
  v: Pick<FeedbackInput, "minutes" | "usability" | "pain">,
): boolean => v.minutes !== "" || [v.usability, v.pain].some((s) => s.trim().length > 0);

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
    minutes: input.minutes || null,
    usability: trimOrNull(input.usability, 2000),
    pain: trimOrNull(input.pain, 2000),
    contact_ok: input.contactOk,
    user_agent: navigator.userAgent.slice(0, 500),
    app_version: __APP_VERSION__,
  });
  if (error) throw new Error(error.message);
}
