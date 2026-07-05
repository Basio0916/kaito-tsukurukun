import type { ExtractionResult, ExQuestion, ExAnswerField } from "./schema";
import type { Block, EditorDoc, Kanten, QNode } from "./types";
import { newId } from "./tree";

const kantenFallback = (t: Block["type"]): Kanten =>
  t === "kanji" || t === "choice" || t === "term" ? "knowledge" : "thinking";

function toBlock(af: ExAnswerField, qConf: number): Block {
  const cl = af.charLimit;
  const n = cl?.max ?? cl?.min ?? null;
  let type: Block["type"];
  const out: Partial<Block> = {};
  switch (af.type) {
    case "kanji_reading": case "kanji_writing":
      type = "kanji"; out.n = 4; break;
    case "extraction":
      if (af.extractionFormat?.style === "endpoints") {
        type = "endpoints";
        out.nStart = af.extractionFormat.endpointCharCount?.start ?? 3;
        out.nEnd = af.extractionFormat.endpointCharCount?.end ?? 3;
      } else { type = "extraction"; out.n = n ?? 8; }
      break;
    case "description": type = "description"; out.n = n ?? 8; break;
    case "composition": type = "composition"; out.n = n ?? 100; out.colLen = 20; break;
    case "term": case "fill_in": type = "term"; out.n = n ?? 4; break;
    case "choice": case "ordering": type = "choice"; break;
    default:
      throw new Error(`未対応の解答欄タイプ: ${af.type}`);
  }
  return {
    type, n: out.n ?? 0, nStart: out.nStart, nEnd: out.nEnd, colLen: out.colLen,
    prefix: af.fixedParts?.prefix ?? "", suffix: af.fixedParts?.suffix ?? "",
    count: af.answerCount ?? 1,
    kanten: af.kanten ?? kantenFallback(type),
    low: qConf < 0.85 || af.confidence < 0.85,
    reviewed: false,
  };
}

function toQNode(q: ExQuestion): QNode {
  return {
    id: newId(), label: q.label,
    children: (q.children ?? []).map(toQNode),
    block: q.answerField ? toBlock(q.answerField, q.confidence) : undefined,
  };
}

export function importExtraction(ex: ExtractionResult): EditorDoc {
  return {
    version: 1,
    title: ex.meta.title ?? "テスト解答用紙",
    sections: ex.sections.map((s) => ({
      id: newId(), label: s.label, questions: s.questions.map(toQNode),
    })),
  };
}
