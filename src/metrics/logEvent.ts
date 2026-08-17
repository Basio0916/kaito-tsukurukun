import { track } from "@vercel/analytics";
import { getSupabase } from "../lib/supabase";
import { getAnonId } from "./anonId";
import {
  sanitizeProps,
  vercelNameOf,
  type AnalyticsOnlyEventName,
  type PropValue,
  type UsageEventName,
  type UsageEventProps,
} from "./events";

// 計測の唯一の入口。呼び出し側は記録先(Supabase / Vercel)を知らない。
//
// 記録は fire-and-forget。印刷や抽出を遅らせたり失敗させたりしてはならないので、
// await せず、失敗も握りつぶす(spec「記録は利用を妨げない」)。

export interface LogContext {
  /** 発生元のテスト(あれば)。作成 → 印刷の到達率を同じ id で追う。 */
  testId?: string | null;
  /** ログイン中のみ。React に依存しないよう呼び出し側から受ける。 */
  userId?: string | null;
}

// テストの id は UUID(crypto.randomUUID)。旧データ等で UUID でない値が
// 入り得るため、DB の uuid 列に渡す前に形を確かめる(submitFeedback と同じ)。
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asUuid = (v: string | null | undefined): string | null =>
  v && UUID_RE.test(v) ? v : null;

const appVersion = (): string | null => {
  try {
    return __APP_VERSION__;
  } catch {
    return null; // define 未適用の実行環境
  }
};

const swallow = (where: string) => (err: unknown) => {
  if (import.meta.env.DEV) console.debug(`metrics: ${where} に失敗しました`, err);
};

/** Vercel Analytics にだけ送る(feedback の各イベントと pdf_upload)。 */
export function logAnalyticsEvent(
  event: AnalyticsOnlyEventName,
  props?: Record<string, PropValue>,
): void {
  try {
    track(event, props);
  } catch (err) {
    swallow("Vercel Analytics への送信")(err);
  }
}

/**
 * 利用イベントを記録する。usage_events に 1 行入れ、あわせて Vercel にも送る。
 *
 * 付帯情報は events.ts の許可リストに載っているキーだけが保存される。
 * 記録先が未設定・到達不能・失敗のいずれでも、呼び出し側の処理は続く。
 */
export function logEvent<E extends UsageEventName>(
  event: E,
  ...rest: UsageEventProps[E] extends void
    ? [props?: undefined, ctx?: LogContext]
    : [props: UsageEventProps[E], ctx?: LogContext]
): void {
  const [rawProps, ctx] = rest as [unknown, LogContext | undefined];
  const props = sanitizeProps(event, rawProps);

  const vercelName = vercelNameOf(event, props);
  if (vercelName) {
    try {
      track(vercelName, props);
    } catch (err) {
      swallow("Vercel Analytics への送信")(err);
    }
  }

  const supabase = getSupabase();
  if (!supabase) return; // 記録先が未設定(ローカル開発など)

  const anonId = getAnonId();
  if (!anonId) return; // 主体を識別できない環境では記録しない

  try {
    void supabase
      .from("usage_events")
      .insert({
        anon_id: anonId,
        user_id: asUuid(ctx?.userId),
        event,
        test_id: asUuid(ctx?.testId),
        props,
        app_version: appVersion(),
      })
      .then(({ error }) => {
        if (error) swallow("usage_events への記録")(error);
      }, swallow("usage_events への記録"));
  } catch (err) {
    swallow("usage_events への記録")(err);
  }
}
