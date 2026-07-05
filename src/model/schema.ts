export type ExAnswerType =
  | "choice" | "extraction" | "description" | "composition"
  | "kanji_reading" | "kanji_writing" | "term" | "fill_in" | "ordering";

export interface ExAnswerField {
  type: ExAnswerType;
  kanten: "knowledge" | "thinking" | null;   // v0.4 追加
  charLimit: {
    min: number | null; max: number | null;
    approximate: boolean; includesPunctuation: boolean | null;
  } | null;
  extractionFormat: {
    style: "full" | "endpoints";
    endpointCharCount: { start: number | null; end: number | null } | null;
  } | null;
  fixedParts: { prefix: string | null; suffix: string | null } | null;
  answerCount: number;
  points: number | null;
  note: string | null;
  confidence: number;
}
export interface ExQuestion {
  label: string; children: ExQuestion[];
  answerField: ExAnswerField | null; confidence: number;
}
export interface ExSection { label: string; passageType: string | null; questions: ExQuestion[]; }
export interface ExtractionResult {
  meta: { title: string | null; grade: string | null; overallConfidence: number | null };
  sections: ExSection[];
}
