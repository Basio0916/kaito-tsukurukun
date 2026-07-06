import type { ExtractionResult, ExQuestion, ExAnswerField } from "./schema";
import type { Block, EditorDoc, Kanten, QNode } from "./types";
import { newId } from "./tree";

// 観点の既定は抽出スキーマ側のタイプ(ExAnswerField.type)基準。Block 型ではなく
// AI が出した意味タイプで判定する(kanji_*/choice/ordering/term/fill_in → 知・技)。
const kantenFallback = (t: ExAnswerField["type"]): Kanten =>
  t === "kanji_reading" || t === "kanji_writing" || t === "choice" ||
  t === "ordering" || t === "term" || t === "fill_in"
    ? "knowledge"
    : "thinking";

function toBlock(af: ExAnswerField, qConf: number): Block {
  const cl = af.charLimit;
  const n = cl?.max ?? cl?.min ?? null;
  let type: Block["type"];
  const out: Partial<Block> = {};
  switch (af.type) {
    case "kanji_reading": case "kanji_writing":
      type = "box"; out.n = 4; break;
    case "extraction":
      if (af.extractionFormat?.style === "endpoints") {
        type = "endpoints";
        out.nStart = af.extractionFormat.endpointCharCount?.start ?? 3;
        out.nEnd = af.extractionFormat.endpointCharCount?.end ?? 3;
      } else if (n != null) {
        type = "cells"; out.n = n;
      } else {
        type = "box"; out.n = 8;
      }
      break;
    case "description":
      if (n != null) { type = "cells"; out.n = n; }
      else { type = "box"; out.n = 8; }
      break;
    case "composition": type = "composition"; out.n = n ?? 100; out.colLen = 20; break;
    case "term": case "fill_in": type = "cells"; out.n = n ?? 4; break;
    case "choice": case "ordering": type = "choice"; break;
    default:
      throw new Error(`未対応の解答欄タイプ: ${af.type}`);
  }
  return {
    type, n: out.n ?? 0, nStart: out.nStart, nEnd: out.nEnd, colLen: out.colLen,
    prefix: af.fixedParts?.prefix ?? "", suffix: af.fixedParts?.suffix ?? "",
    count: af.answerCount ?? 1,
    kanten: af.kanten ?? kantenFallback(af.type),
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
