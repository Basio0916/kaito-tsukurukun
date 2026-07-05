import type {
  ExtractionResult,
  ExSection,
  ExQuestion,
  ExAnswerField,
  ExAnswerType,
} from "../model/schema";

// フェーズ2のモデル出力は schema v0.4 の「レイヤー1型定義」に沿うが、
// null・空配列・既定値フィールドは省略される(extraction-prompt.md の後処理指示)。
// ここでそれを完全形の ExtractionResult に補完する。決定的で AI 非依存。

type Raw = Record<string, unknown>;

const asObject = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);
const numOr = (v: unknown, d: number): number => (typeof v === "number" ? v : d);
const numOrNull = (v: unknown): number | null => (typeof v === "number" ? v : null);
const boolOr = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);
const boolOrNull = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

function normalizeAnswerField(raw: Raw): ExAnswerField {
  const cl = raw.charLimit != null ? asObject(raw.charLimit) : null;
  const ef = raw.extractionFormat != null ? asObject(raw.extractionFormat) : null;
  const fp = raw.fixedParts != null ? asObject(raw.fixedParts) : null;

  let endpointCharCount: { start: number | null; end: number | null } | null = null;
  if (ef && ef.endpointCharCount != null) {
    const ec = asObject(ef.endpointCharCount);
    endpointCharCount = { start: numOrNull(ec.start), end: numOrNull(ec.end) };
  }

  const kanten = raw.kanten;
  return {
    type: raw.type as ExAnswerType,
    kanten: kanten === "knowledge" || kanten === "thinking" ? kanten : null,
    charLimit: cl
      ? {
          min: numOrNull(cl.min),
          max: numOrNull(cl.max),
          approximate: boolOr(cl.approximate, false),
          includesPunctuation: boolOrNull(cl.includesPunctuation),
        }
      : null,
    extractionFormat: ef
      ? {
          style: ef.style === "endpoints" ? "endpoints" : "full",
          endpointCharCount,
        }
      : null,
    fixedParts: fp
      ? { prefix: strOrNull(fp.prefix), suffix: strOrNull(fp.suffix) }
      : null,
    answerCount: numOr(raw.answerCount, 1),
    points: numOrNull(raw.points),
    note: strOrNull(raw.note),
    confidence: numOr(raw.confidence, 1),
  };
}

function normalizeQuestion(raw: Raw): ExQuestion {
  const children = asArray(raw.children).map((c) => normalizeQuestion(asObject(c)));
  const af = raw.answerField;
  return {
    label: strOrNull(raw.label) ?? "",
    children,
    // children を持つ設問は answerField を持たない(schema v0.4)
    answerField:
      children.length === 0 && af != null ? normalizeAnswerField(asObject(af)) : null,
    confidence: numOr(raw.confidence, 1),
  };
}

export function normalizeSection(raw: unknown): ExSection {
  const o = asObject(raw);
  const pt = strOrNull(o.passageType);
  return {
    label: strOrNull(o.label) ?? "",
    passageType: pt,
    questions: asArray(o.questions).map((q) => normalizeQuestion(asObject(q))),
  };
}

export function normalizeExtraction(raw: unknown): ExtractionResult {
  const o = asObject(raw);
  const meta = asObject(o.meta);
  return {
    meta: {
      title: strOrNull(meta.title),
      grade: strOrNull(meta.grade),
      overallConfidence: numOrNull(meta.overallConfidence),
    },
    sections: asArray(o.sections).map((s) => normalizeSection(s)),
  };
}
