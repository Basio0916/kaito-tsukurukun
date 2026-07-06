import type { ExtractionResult } from "../model/schema";
// .js 拡張子は Vercel(素のNode ESM)での実行時解決のため必須(api/extract.ts のコメント参照)
import { normalizeExtraction } from "./normalize.js";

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
  // 実SDKの Usage(cache_read_input_tokens 等)に構造的適合。
  // 一部フィールドは null になりうるため寛容に受ける。
  usage?: {
    input_tokens?: number;
    cache_creation_input_tokens?: number | null;
    cache_read_input_tokens?: number | null;
    output_tokens?: number;
  };
}

// 200応答に含めるコール毎の usage(caching が本番で効いている実証に使う)。
export interface CallUsage {
  stage: string;
  input_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  output_tokens: number;
}
export interface AnthropicLike {
  messages: { create(params: CreateParams): Promise<MessageResponse> };
}

// claude-api リファレンス(node_modules の .d.ts)で確認した確定値:
//   モデルID     : "claude-sonnet-4-6"(検証機の Sonnet 4.6。日付サフィックス無し)
//   PDFブロック  : { type:"document", source:{ type:"base64", media_type:"application/pdf", data } }
//   caching      : cache_control:{ type:"ephemeral" } を document ブロックと system text に付与
//
// キャッシュはレンダリング順 tools→system→messages の左から右のプレフィックス一致。
// したがって全コール(phase1 + 全phase2)で
//   system(バイト同一・共通) → PDF document(user content 先頭) → 可変指示(末尾 text)
// の順に固定し、cache_control は system 末尾と document ブロックに置く。
// コール毎に変わる指示は必ずキャッシュ境界より後ろに置く。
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

// 共通システムプロンプト(全コールでバイト同一 — プレフィックスキャッシュの前提)。
// extraction-prompt.md のフェーズ2正文から、コール間で変わる部分(対象大問の指定)だけを
// user 側の指示に移し、役割説明 + 型定義 + 抽出ルールをここに集約した。
// フェーズ1でも矛盾しないよう、抽出ルールは「詳細を抽出する際」の規範として同居させている。
export const SHARED_SYSTEM = `あなたは中学国語の定期テスト問題用紙を解析し、解答用紙生成のための論理構造を抽出するシステムです。
添付の問題用紙(PDF)について、この後の指示で求められた範囲のJSONのみを出力してください。

Section の型定義:
${SCHEMA_DEF}

抽出ルール(設問の詳細を抽出する際に適用):
- 問題文に明記された情報のみを抽出する。推測でフィールドを埋めない
- 字数指定(「三十字以内」等)は charLimit に変換。「程度」は approximate: true
- 「最初と最後の◯字を抜き出せ」型は extractionFormat.style = "endpoints"
- 「『〜べからず』となるように」等の固定文字指定は fixedParts に格納
- 各 answerField で kanten(観点)を出力する。知識・技能(漢字/文法/語彙/記号の知識問題)は "knowledge"、思考・判断・表現(読解/記述/作文)は "thinking"。判断に迷えば null
- 紙面で①②③…等の番号が振られた小問は、必ず questions の children として1つずつ個別に列挙する。answerCount による圧縮は、1つの設問に対して解答欄が複数ある場合(例: 記号で2つ選べ)に限る
- 自信がない箇所は confidence を下げる(0.7未満は要人間確認)
- 出力は整形なしの最小JSON。null・空配列・既定値フィールドは省略する
- マークダウンのコードフェンスや説明文は一切含めない`;

// フェーズ1の指示(extraction-prompt.md フェーズ1正文から、共通systemへ移した役割行を除く逐語)
export const PHASE1_INSTRUCTION = `この問題用紙の全体構成だけを把握し、次の形式の最小JSONのみを出力してください(コードフェンス・説明禁止)。

{"meta":{"title":string|null,"grade":string|null},"sections":[{"label":string,"passageType":string|null}]}

- sections は紙面の出現順(ページ順)で列挙する。番号順への並べ替えはしない(紙面が 一,二,三,五,五,四 の順なら出力もその順)
- label は大問番号を原文の表記(漢数字等)のまま
- passageType は "評論・説明文"|"小説・随筆"|"詩歌"|"古文"|"漢文"|"言語知識"|null
- 設問の詳細はこの段階では不要`;

// フェーズ2の指示対象。フェーズ1のアウトライン要素(label, passageType)に加え、
// 出現順(index=0始まり)と全大問ラベル列(labels)を呼び出し側から渡す。
// ラベルが重複する問題用紙でも「出現順N番目」で一意に対象を指定できるようにする。
export interface Phase2Target {
  label: string;
  passageType: string | null;
  index: number; // 0始まり(アウトライン内の出現順)
  labels: string[]; // 全大問ラベルを出現順に列挙(重複は原文のまま)
}

// フェーズ2の指示(型定義・抽出ルールは共通systemに集約済み。可変なのは対象大問のみ)。
// 大問ラベルが重複する実例(作問側の番号被り)があるため、ラベル単独ではなく
// 「出現順N番目」で一意に対象を指定する。指示文には全大問の出現順・ラベルを列挙し、
// 重複があっても原文のまま扱う旨を明記する。
export function phase2Instruction(target: Phase2Target): string {
  const { label, passageType, index, labels } = target;
  const ordinal = index + 1; // 1始まりの出現順
  const outline = labels
    .map((l, i) => `${i + 1}番目「${l}」`)
    .join("、");
  const passageDesc = passageType ? `、passageType「${passageType}」` : "";
  return [
    `この問題用紙には大問が出現順に ${labels.length} 個あります: ${outline}(ラベルが重複していても原文のまま列挙しています)。`,
    `このうち、出現順 ${ordinal} 番目の大問(ラベル「${label}」${passageDesc})だけを対象に、システムプロンプトの型定義に準拠した Section オブジェクト1個のJSONのみを出力してください。`,
    `label は原文表記(漢数字等)のままにし、他の大問は無視してください。`,
    `説明や断り書き(ラベルが重複している等の指摘を含む)は一切出力せず、JSONのみを返してください。`,
  ].join("");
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
export function lenientParse(text: string): unknown | null {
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

/** 応答の usage を CallUsage に正規化(欠損・null は 0 で埋める)。 */
function toCallUsage(stage: string, res: MessageResponse): CallUsage {
  const u = res.usage ?? {};
  return {
    stage,
    input_tokens: u.input_tokens ?? 0,
    cache_creation_input_tokens: u.cache_creation_input_tokens ?? 0,
    cache_read_input_tokens: u.cache_read_input_tokens ?? 0,
    output_tokens: u.output_tokens ?? 0,
  };
}

/**
 * 1コール実行し、寛容パース失敗なら1回だけリトライする。
 * プレフィックス共有のため system は常に SHARED_SYSTEM、
 * コール毎に変わる指示はキャッシュ境界(document ブロック)の後ろの text に置く。
 * パース済み結果とともに、そのコールの usage(最後の成功応答)を返す。
 */
async function callParsed(
  client: AnthropicLike,
  stage: string,
  instruction: string,
  pdfBase64: string,
): Promise<{ parsed: unknown; usage: CallUsage }> {
  const params: CreateParams = {
    model: MODEL_ID,
    max_tokens: MAX_TOKENS,
    system: [
      { type: "text", text: SHARED_SYSTEM, cache_control: { type: "ephemeral" } },
    ],
    messages: [
      {
        role: "user",
        content: [
          pdfDocumentBlock(pdfBase64),
          { type: "text", text: instruction },
        ],
      },
    ],
  };
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const res = await client.messages.create(params);
    const text = textResponse(res);
    const parsed = lenientParse(text);
    if (parsed !== null) return { parsed, usage: toCallUsage(stage, res) };
    // PDF本体・APIキーはログに出さない。応答の先頭断片のみ。
    console.error(
      `extract: ${stage} のモデル応答がJSONとしてパース不能(attempt ${attempt}/2): ${text.slice(0, 200)}`,
    );
  }
  throw new Error(`${stage}: model response was not parseable JSON after retry`);
}

interface OutlineSection {
  label: string;
  passageType: string | null;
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
    const phase1 = await callParsed(deps.client, "phase1", PHASE1_INSTRUCTION, pdf);
    const outlineRaw = phase1.parsed;
    const outline = outlineRaw as { sections?: unknown };
    const outlineSections = (Array.isArray(outline.sections) ? outline.sections : []).map(
      (s): OutlineSection => {
        const rec = s && typeof s === "object" ? (s as Record<string, unknown>) : {};
        return {
          label: typeof rec.label === "string" ? rec.label : "",
          passageType: typeof rec.passageType === "string" ? rec.passageType : null,
        };
      },
    );
    const outlineLabels = outlineSections.map((s) => s.label);

    // ── フェーズ2: 大問ごとに並列(Promise.all)────────
    // phase1 の応答完了後なのでキャッシュ(system + PDF)は書き込み済み。
    // 並列の phase2 群はプレフィックスを読み取りで再利用できる。
    // ラベル重複時も「出現順N番目」で一意に対象を指定する(phase2Instruction)。
    const phase2 = await Promise.all(
      outlineSections.map((s, index) =>
        callParsed(
          deps.client,
          `phase2(大問${s.label})`,
          phase2Instruction({
            label: s.label,
            passageType: s.passageType,
            index,
            labels: outlineLabels,
          }),
          pdf,
        ),
      ),
    );

    // meta はフェーズ1由来、sections はフェーズ2由来。
    // Promise.all は入力順を保つのでフェーズ1の大問順で結合される。
    // normalizeExtraction が各 section を補完・完全形に展開する。
    const merged: ExtractionResult = normalizeExtraction({
      meta: (outlineRaw as { meta?: unknown }).meta,
      sections: phase2.map((r) => r.parsed),
    });

    // コール毎の usage を phase1 → phase2(大問順) で集約。
    // cache_read_input_tokens > 0 が本番で caching が効いている実証になる。
    const usage: CallUsage[] = [phase1.usage, ...phase2.map((r) => r.usage)];

    return { status: 200, json: { extraction: merged, usage } };
  } catch (err) {
    // 詳細はサーバーログのみに記録し、クライアントには汎用500を返す
    // (APIキー・PDF本体はログに含めない)
    console.error("extract: 抽出に失敗しました:", err);
    return { status: 500, json: { error: "抽出に失敗しました" } };
  }
}
