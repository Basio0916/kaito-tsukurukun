import type { ExtractionResult } from "../model/schema";
import { normalizeExtraction } from "./normalize";

// ── Anthropic クライアントの最小注入インタフェース ──────────────────
// テストはこの形のモックで完結する(実 SDK は @anthropic-ai/sdk の
// client.messages.create がこの形に構造的に適合する)。
export interface CreateParams {
  model: string;
  max_tokens: number;
  system: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }>;
  messages: Array<{ role: "user"; content: unknown }>;
}
export interface MessageResponse {
  content: Array<{ type: string; text?: string }>;
}
export interface AnthropicLike {
  messages: { create(params: CreateParams): Promise<MessageResponse> };
}

// claude-api リファレンス(node_modules の .d.ts)で確認した確定値:
//   モデルID     : "claude-sonnet-4-6"(検証機の Sonnet 4.6。日付サフィックス無し)
//   PDFブロック  : { type:"document", source:{ type:"base64", media_type:"application/pdf", data } }
//   caching      : cache_control:{ type:"ephemeral" } を document ブロックと system text に付与
const MODEL_ID = "claude-sonnet-4-6";
const MAX_TOKENS = 8000;
const MAX_PDF_BYTES = 3 * 1024 * 1024;

// docs/schema-v0.4.md レイヤー1型定義(フェーズ2プロンプトの {SCHEMA_DEF} に埋め込む正文)
const SCHEMA_DEF = `interface Section {
  label: string;                 // "一", "二" (漢数字のまま保持)
  passageType: "評論・説明文"|"小説・随筆"|"詩歌"|"古文"|"漢文"|"言語知識"|null;
  questions: Question[];
}
interface Question {
  label: string;                 // "問一", "(1)", "①", "A"
  children: Question[];          // 再帰。深さ制限なし
  answerField: AnswerField | null; // childrenを持つ場合はnull
  confidence: number;            // 0-1
}
interface AnswerField {
  type: "choice"|"extraction"|"description"|"composition"|"kanji_reading"|"kanji_writing"|"term"|"fill_in"|"ordering";
  kanten: "knowledge"|"thinking"|null;
  charLimit: { min: number|null; max: number|null; approximate: boolean; includesPunctuation: boolean|null } | null;
  extractionFormat: { style: "full"|"endpoints"; endpointCharCount: { start: number|null; end: number|null } | null } | null;
  fixedParts: { prefix: string|null; suffix: string|null } | null;
  answerCount: number;           // 既定 1
  points: number|null;
  note: string|null;
  confidence: number;            // 0-1
}`;

const PHASE1_SYSTEM = `あなたは中学国語の定期テスト問題用紙を解析するシステムです。
この問題用紙の全体構成だけを把握し、次の形式の最小JSONのみを出力してください(コードフェンス・説明禁止)。

{"meta":{"title":string|null,"grade":string|null},"sections":[{"label":string,"passageType":string|null}]}

- label は大問番号を原文の表記(漢数字等)のまま
- passageType は "評論・説明文"|"小説・随筆"|"詩歌"|"古文"|"漢文"|"言語知識"|null
- 設問の詳細はこの段階では不要`;

function phase2System(label: string): string {
  return `あなたは中学国語の定期テスト問題用紙を解析し、解答用紙生成のための論理構造を抽出するシステムです。
この問題用紙のうち「大問${label}」だけを対象に、以下の型に準拠した Section オブジェクト1個のJSONを出力してください。他の大問は無視してください。

${SCHEMA_DEF}

抽出ルール:
- 問題文に明記された情報のみを抽出する。推測でフィールドを埋めない
- 字数指定(「三十字以内」等)は charLimit に変換。「程度」は approximate: true
- 「最初と最後の◯字を抜き出せ」型は extractionFormat.style = "endpoints"
- 「『〜べからず』となるように」等の固定文字指定は fixedParts に格納
- 各 answerField で kanten(観点)を出力する。知識・技能(漢字/文法/語彙/記号の知識問題)は "knowledge"、思考・判断・表現(読解/記述/作文)は "thinking"。判断に迷えば null
- 自信がない箇所は confidence を下げる(0.7未満は要人間確認)
- 出力は整形なしの最小JSON。null・空配列・既定値フィールドは省略する
- マークダウンのコードフェンスや説明文は一切含めない`;
}

const isBase64 = (s: string): boolean =>
  s.length > 0 && s.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(s);

/** base64 文字列のデコード後バイト数(Buffer に依存しない算術)。 */
function base64ByteLength(s: string): number {
  const padding = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  return (s.length / 4) * 3 - padding;
}

function pdfDocumentBlock(pdfBase64: string) {
  return {
    type: "document" as const,
    source: {
      type: "base64" as const,
      media_type: "application/pdf" as const,
      data: pdfBase64,
    },
    cache_control: { type: "ephemeral" as const },
  };
}

function textResponse(res: MessageResponse): string {
  return res.content
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("");
}

/** コードフェンス除去・前後テキスト除去の寛容パース。失敗時は null。 */
function lenientParse(text: string): unknown | null {
  const stripped = text.replace(/```(?:json)?/gi, "").trim();
  const candidates = [stripped];
  // 前後に説明文がある場合、最初の { から最後の } までを抜き出す
  const first = stripped.indexOf("{");
  const last = stripped.lastIndexOf("}");
  if (first !== -1 && last > first) candidates.push(stripped.slice(first, last + 1));
  for (const c of candidates) {
    try {
      return JSON.parse(c);
    } catch {
      /* 次の候補へ */
    }
  }
  return null;
}

/** 1コール実行し、寛容パース失敗なら1回だけリトライする。 */
async function callParsed(
  client: AnthropicLike,
  system: string,
  pdfBase64: string,
): Promise<unknown> {
  const params: CreateParams = {
    model: MODEL_ID,
    max_tokens: MAX_TOKENS,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: [pdfDocumentBlock(pdfBase64)] }],
  };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await client.messages.create(params);
    const parsed = lenientParse(textResponse(res));
    if (parsed !== null) return parsed;
  }
  throw new Error("model response was not parseable JSON");
}

interface OutlineSection {
  label: string;
}

export async function extractHandler(
  body: unknown,
  deps: { client: AnthropicLike },
): Promise<{ status: number; json: object }> {
  // ── バリデーション ──────────────────────────────
  if (!body || typeof body !== "object") {
    return { status: 400, json: { error: "リクエスト形式が不正です" } };
  }
  const pdf = (body as Record<string, unknown>).pdf;
  if (typeof pdf !== "string" || !isBase64(pdf)) {
    return { status: 400, json: { error: "リクエスト形式が不正です" } };
  }
  if (base64ByteLength(pdf) > MAX_PDF_BYTES) {
    return { status: 413, json: { error: "PDFが大きすぎます(上限3MB)" } };
  }

  try {
    // ── フェーズ1: アウトライン ──────────────────────
    const outlineRaw = await callParsed(deps.client, PHASE1_SYSTEM, pdf);
    const outline = outlineRaw as { sections?: unknown };
    const outlineSections = (Array.isArray(outline.sections) ? outline.sections : []).map(
      (s): OutlineSection => ({
        label:
          s && typeof s === "object" && typeof (s as Record<string, unknown>).label === "string"
            ? ((s as Record<string, unknown>).label as string)
            : "",
      }),
    );

    // ── フェーズ2: 大問ごとに並列(Promise.all)────────
    const sectionResults = await Promise.all(
      outlineSections.map((s) => callParsed(deps.client, phase2System(s.label), pdf)),
    );

    // meta はフェーズ1由来、sections はフェーズ2由来。
    // Promise.all は入力順を保つのでフェーズ1の大問順で結合される。
    // normalizeExtraction が各 section を補完・完全形に展開する。
    const merged: ExtractionResult = normalizeExtraction({
      meta: (outlineRaw as { meta?: unknown }).meta,
      sections: sectionResults,
    });

    return { status: 200, json: { extraction: merged } };
  } catch {
    // 上流エラー・パース不能は詳細をサーバーログに委ね、汎用500を返す
    return { status: 500, json: { error: "抽出に失敗しました" } };
  }
}
