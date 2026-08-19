import type { ExtractionResult, ExQuestion, ExAnswerField } from "./schema";
import type { Block, EditorDoc, Kanten, QNode } from "./types";
import { newId } from "./tree";
import { defaultNameText } from "./normalize";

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
    case "extraction": {
      // 端点は「最初の◯字と最後の◯字」が両方そろって初めて成立する。片方だけの
      // 「最初の五字を抜き出せ」型は端点ではなく、その字数のマス目にする。
      const ep = af.extractionFormat?.style === "endpoints" ? af.extractionFormat.endpointCharCount : null;
      if (ep?.start != null && ep.end != null) {
        type = "endpoints"; out.nStart = ep.start; out.nEnd = ep.end;
      } else if (ep?.start != null || ep?.end != null) {
        type = "cells"; out.n = (ep.start ?? ep.end)!;
      } else if (n != null) {
        type = "cells"; out.n = n;
      } else {
        type = "box"; out.n = 8;
      }
      break;
    }
    case "description":
      if (n != null) { type = "cells"; out.n = n; }
      else { type = "box"; out.n = 8; }
      break;
    case "composition": type = "composition"; out.n = n ?? 100; out.colLen = 20; break;
    case "term": type = "box"; out.n = n ?? 4; break;
    case "fill_in": type = "cells"; out.n = n ?? 1; break;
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
    points: af.points ?? null,   // 0 は 0 のまま。読み取れなかった(null)は未設定
  };
}

// 丸数字ラベル①〜⑳。⑳を超えたら素の数字(21, 22, …)にフォールバックする。
const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";
const enumLabel = (i: number): string => (i < CIRCLED.length ? CIRCLED[i] : String(i + 1));

// choice/ordering(記号)は count 欄1ブロックで描くので展開しない。それ以外の
// answerField で answerCount>1 かつ children 未列挙のとき、モデルが小問を圧縮したと
// みなして answerCount 個の子(ラベル ①②③…)に展開する(F17 の安全網)。
function shouldExpand(q: ExQuestion): boolean {
  const af = q.answerField;
  return (
    !!af &&
    (q.children?.length ?? 0) === 0 &&
    af.type !== "choice" &&
    af.type !== "ordering" &&
    (af.answerCount ?? 1) > 1
  );
}

function toQNode(q: ExQuestion): QNode {
  if (shouldExpand(q)) {
    const af = q.answerField!;
    const children: QNode[] = Array.from({ length: af.answerCount }, (_, i) => ({
      id: newId(), label: enumLabel(i), children: [],
      block: toBlock(af, q.confidence),
    }));
    return { id: newId(), label: q.label, children, block: undefined };
  }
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
    // 氏名欄は既定の形。学年の部分だけ、問題用紙から読み取れた学年に差し替える。
    nameText: defaultNameText(ex.meta.grade || undefined),
    sections: ex.sections.map((s) => ({
      id: newId(), label: s.label, questions: s.questions.map(toQNode),
    })),
  };
}
