// 利用イベントの語彙と、イベントごとに添えてよい付帯情報(props)の許可リスト。
//
// **ここが「保存されうる情報の全体」**。型で許可キーを固定し、実行時にも
// sanitizeProps で許可外を落とす。設問の文章・テストのタイトル・PDF の内容・
// 生徒に関する情報が入る経路を作らないための壁で、キーを増やすときは
// 「操作の種類・回数・数値・決められた列挙」に収まるかを必ず確認する。

/** Supabase の usage_events に保存するイベント。 */
export type UsageEventName =
  | "app_opened"
  | "test_created"
  | "test_opened"
  | "test_duplicated"
  | "test_deleted"
  | "print"
  | "export_xlsx"
  | "export_pdf"
  | "ai_extract";

/**
 * Vercel Analytics にだけ送るイベント。
 * 本体が別のテーブルにあるもの(feedback)と、成否確定前の補助イベント(pdf_upload)。
 * usage_events には「成否が確定した 1 行」だけを入れたいので二重に持たない。
 */
export type AnalyticsOnlyEventName =
  | "pdf_upload"
  | "feedback_shown"
  | "feedback_submitted"
  | "feedback_dismissed";

/** 印刷時の紙面設定と規模。ラベルや文章は含めない。 */
export interface PrintProps {
  paper_size: "A3" | "B4" | "A4";
  cell_mm: number;
  rubric_on: boolean;
  rubric_count: number;
  sections: number;
  blocks: number;
  columns: number;
  overflow: boolean;
  // 紙面の体裁の設定(どれが使われているかを見て、既定値の見直しに使う)。
  show_points: boolean;
  rubric_band: "columns" | "sections" | "off";
  kanten_totals: boolean;
  title_size: "s" | "m" | "l";
  name_size: "s" | "m" | "l";
  answers: boolean; // 模範解答入り(正解シート)の印刷か
}

/**
 * AI 抽出の失敗の分類。
 * config / upstream / parse はサーバーが返す種別(src/server/extractError.ts)、
 * too_large / network / unknown はクライアント側で確定するもの。
 */
export type ExtractFailureCode =
  | "config"
  | "upstream"
  | "parse"
  | "too_large"
  | "network"
  | "unknown";

/** AI 抽出 1 回ぶん。成功時はコスト(トークン)、失敗時は分類を残す。 */
export type AiExtractProps =
  | {
      status: "ok";
      // 応答に含まれない場合(古い API)は null。
      provider: string | null;
      model: string | null;
      calls: number;
      input_tokens: number;
      cache_read_tokens: number;
      output_tokens: number;
      duration_ms: number;
      pdf_bytes: number;
    }
  | {
      status: "error";
      reason: ExtractFailureCode;
      duration_ms: number;
      pdf_bytes: number;
    };

/** イベント名 → props の型。void は「付帯情報なし」。 */
export interface UsageEventProps {
  app_opened: void;
  test_created: { source: "blank" | "seeded_sample" };
  test_opened: void;
  test_duplicated: void;
  test_deleted: void;
  print: PrintProps;
  // Excel 出力(.xlsx)。印刷と同じ紙面の要約を添える。
  export_xlsx: PrintProps;
  // PDF 出力。印刷と同じ紙面の要約を添える。
  export_pdf: PrintProps;
  ai_extract: AiExtractProps;
}

const PRINT_KEYS = [
  "paper_size",
  "cell_mm",
  "rubric_on",
  "rubric_count",
  "sections",
  "blocks",
  "columns",
  "overflow",
  "show_points",
  "rubric_band",
  "kanten_totals",
  "title_size",
  "name_size",
  "answers",
] as const;

// 実行時の許可リスト。型は開発時にしか効かないので、送る直前にもここで絞る。
const ALLOWED_KEYS: Record<UsageEventName, readonly string[]> = {
  app_opened: [],
  test_created: ["source"],
  test_opened: [],
  test_duplicated: [],
  test_deleted: [],
  print: PRINT_KEYS,
  export_xlsx: PRINT_KEYS,
  export_pdf: PRINT_KEYS,
  ai_extract: [
    "status",
    "reason",
    "provider",
    "model",
    "calls",
    "input_tokens",
    "cache_read_tokens",
    "output_tokens",
    "duration_ms",
    "pdf_bytes",
  ],
};

// 文字列値の上限。ここに入るのは列挙かモデル名だけなので短くてよい
// (長い文字列が来たら、それは入れてはいけない何かが紛れている)。
const MAX_STRING = 64;

export type PropValue = string | number | boolean;

/**
 * 許可キーだけを、プリミティブ値だけ取り出す。
 * 許可外のキー・null・undefined・オブジェクト・配列・NaN は落とす。
 */
export function sanitizeProps(
  event: UsageEventName,
  props: unknown,
): Record<string, PropValue> {
  const out: Record<string, PropValue> = {};
  if (!props || typeof props !== "object") return out;
  const src = props as Record<string, unknown>;
  for (const key of ALLOWED_KEYS[event]) {
    const v = src[key];
    if (typeof v === "string") {
      if (v.length > 0) out[key] = v.slice(0, MAX_STRING);
    } else if (typeof v === "number") {
      if (Number.isFinite(v)) out[key] = v;
    } else if (typeof v === "boolean") {
      out[key] = v;
    }
  }
  return out;
}

/**
 * Vercel Analytics 側のイベント名。ダッシュボードの継続性のため既存名を使う。
 * null を返したイベントは Vercel には送らない。
 */
export function vercelNameOf(
  event: UsageEventName,
  props: Record<string, PropValue>,
): string | null {
  if (event === "test_opened") return "test_reopened";
  if (event === "ai_extract") {
    // 失敗は Vercel には送らない(pdf_upload との差分で失敗数は出る)。
    return props.status === "ok" ? "pdf_generate_complete" : null;
  }
  return event;
}
