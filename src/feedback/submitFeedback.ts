import { getSupabase } from "../lib/supabase";

export type FeedbackTrigger = "after_print" | "manual";

// 選択肢は DB には表示文言ではなくコードで入れる(文言を変えても過去データと
// 突き合わせられる)。値の集合は SQL 側の CHECK 制約と揃える。

// 今回の解答用紙が本番で使われたものか。印刷到達者のうち何人が本番利用者かを数える。
export const USAGE_OPTIONS = [
  { value: "real", label: "実際のテストで使った" },
  { value: "planned", label: "今後使う予定のテストで試した" },
  { value: "sample", label: "サンプルで試した" },
  { value: "other", label: "その他" },
] as const;
export type UsageKind = (typeof USAGE_OPTIONS)[number]["value"];

// 普段かかる時間。上端は 1 時間以上まで刻む(Excel 手作業の実態を拾う)。
export const USUAL_MINUTES_OPTIONS = [
  { value: "lte5", label: "5分以下" },
  { value: "5to15", label: "5〜15分" },
  { value: "15to30", label: "15〜30分" },
  { value: "30to60", label: "30分〜1時間" },
  { value: "gt60", label: "1時間以上" },
] as const;
export type UsualMinutes = (typeof USUAL_MINUTES_OPTIONS)[number]["value"];

// 今回つくるくんでかかった時間。30 分を超えたなら短縮できていないので、
// それ以上は刻まずまとめる。
export const NOW_MINUTES_OPTIONS = [
  { value: "lte5", label: "5分以下" },
  { value: "5to15", label: "5〜15分" },
  { value: "15to30", label: "15〜30分" },
  { value: "gte30", label: "30分以上" },
] as const;
export type NowMinutes = (typeof NOW_MINUTES_OPTIONS)[number]["value"];

export interface FeedbackInput {
  usageKind: UsageKind | "";
  minutesUsual: UsualMinutes | "";
  minutesNow: NowMinutes | "";
  usability: string;
  pain: string;
  contactOk: boolean;
  trigger: FeedbackTrigger;
  testId?: string | null;
  // ログイン中は誰の声かが分かるように付ける(未ログインは null)。
  userId?: string | null;
}

// 送信できる最小条件: 選択式 3 つか自由記述 2 つのどれかに中身がある。
// 連絡同意のチェックだけでは中身が無いので送らない(DB の CHECK と同じ判定)。
export const hasAnyInput = (
  v: Pick<FeedbackInput, "usageKind" | "minutesUsual" | "minutesNow" | "usability" | "pain">,
): boolean =>
  [v.usageKind, v.minutesUsual, v.minutesNow].some((s) => s !== "") ||
  [v.usability, v.pain].some((s) => s.trim().length > 0);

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
    user_id: input.userId ?? null,
    trigger: input.trigger,
    test_id: input.testId && UUID_RE.test(input.testId) ? input.testId : null,
    usage_kind: input.usageKind || null,
    minutes_usual: input.minutesUsual || null,
    minutes_now: input.minutesNow || null,
    usability: trimOrNull(input.usability, 2000),
    pain: trimOrNull(input.pain, 2000),
    contact_ok: input.contactOk,
    user_agent: navigator.userAgent.slice(0, 500),
    app_version: __APP_VERSION__,
  });
  if (error) throw new Error(error.message);
}
