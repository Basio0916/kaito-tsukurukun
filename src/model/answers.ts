import type { Answer, Block, QNode, SectionNode } from "./types";
import { emptyAnswer } from "./types";

// 模範解答の読み取り・集計(React 非依存)。紙面への割り付けは engine/blocks.ts の
// answerSlots が担い、ここは「何文字あるか・上限は何か・未入力か・超えているか」だけを見る。

/** ブロックの模範解答。欠損は空として読む。 */
export const answerOf = (b: Block): Answer => b.answer ?? emptyAnswer();

/** 記号枠の各解答(count ぶん)。marks の長さは count に同期していないので読む側で合わせる。 */
export const answerMarks = (b: Block): string[] =>
  Array.from({ length: Math.max(0, b.count) }, (_, i) => [...(answerOf(b).marks[i] ?? "")].slice(0, 1).join(""));

/** 自由枠の生徒記入部分の高さ(マス数)。 */
export const boxBodyCells = (b: Block): number => b.n || 8;

/**
 * 作文のテキストをマスに割り付けたときのスロット列。改行は次の行(colLen の倍数境界)の
 * 先頭へ送り、空いたマスは null。長さは切り詰めない(呼び出し側が n に合わせる)。
 */
export function compositionSlots(text: string, colLen: number): (string | null)[] {
  const out: (string | null)[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  lines.forEach((line, i) => {
    if (i > 0 && out.length % colLen !== 0) {
      out.push(...Array(colLen - (out.length % colLen)).fill(null));
    }
    out.push(...line);
  });
  return out;
}

/**
 * 模範解答の各部分(入力欄 1 つ = 1 部分)を、その部分の使用マス数と上限で返す。
 * 上限 null は「収まる大きさに縮める」自由枠(超過の概念が無い)。
 */
export function answerParts(b: Block): Array<{ used: number; limit: number | null }> {
  const a = answerOf(b);
  switch (b.type) {
    case "cells":
      return [{ used: [...a.text].length, limit: b.n || 0 }];
    case "composition":
      return [{ used: compositionSlots(a.text, b.colLen ?? 20).length, limit: b.n || 0 }];
    case "box":
      return [{ used: [...a.text].length, limit: null }];
    case "endpoints":
      return [
        { used: [...a.start].length, limit: b.nStart ?? 3 },
        { used: [...a.end].length, limit: b.nEnd ?? 3 },
      ];
    case "choice":
      return answerMarks(b).map((m) => ({ used: m.length, limit: 1 }));
    default:
      return [];
  }
}

/** 模範解答がまったく入っていないか。改行ブロックは常に false(集計の対象外)。 */
export function isAnswerEmpty(b: Block): boolean {
  if (b.type === "break") return false;
  return answerParts(b).every((p) => p.used === 0);
}

/** いずれかの部分が上限を超えているか。 */
export function isAnswerOver(b: Block): boolean {
  return answerParts(b).some((p) => p.limit != null && p.used > p.limit);
}

const leafBlocks = (qs: QNode[]): Block[] =>
  qs.flatMap((q) => (q.children.length ? leafBlocks(q.children) : q.block ? [q.block] : []));

/** 紙面全体の未入力数・超過数。改行ブロックは数えない。 */
export function countAnswerStatus(sections: SectionNode[]): { unset: number; over: number } {
  const blocks = sections.flatMap((s) => leafBlocks(s.questions)).filter((b) => b.type !== "break");
  return {
    unset: blocks.filter(isAnswerEmpty).length,
    over: blocks.filter(isAnswerOver).length,
  };
}
