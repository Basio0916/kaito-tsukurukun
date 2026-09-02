import type { Block } from "../model/types";
import { answerMarks, answerOf, boxBodyCells, compositionSlots } from "../model/answers";
import { LABEL_CELLS, SIZE_FACTOR } from "./scale";

const EPS = 1e-9;

// 文字列を n マスに割り付ける。超えるぶんは捨て、足りないマスは null(空)。
const fill = (chars: (string | null)[], n: number): (string | null)[] =>
  Array.from({ length: n }, (_, i) => chars[i] ?? null);

/**
 * 生徒記入部分(空マス)に入れる模範解答のスロット列。長さは常に生徒記入部分のマス数と
 * 同じ(cells/composition=n、box=n||8、choice=count、endpoints=nStart+nEnd の順)で、
 * 模範解答を出さないときは全 null。長さを変えないので列またぎ・高さの計算はそのまま成り立つ。
 */
export function answerSlots(b: Block, showAnswers: boolean): (string | null)[] {
  const n = studentCells(b);
  if (!showAnswers) return fill([], n);
  const a = answerOf(b);
  switch (b.type) {
    case "choice":
      return fill(answerMarks(b).map((m) => m || null), n);
    case "endpoints":
      return [...fill([...a.start], b.nStart ?? 3), ...fill([...a.end], b.nEnd ?? 3)];
    case "composition":
      return fill(compositionSlots(a.text, b.colLen ?? 20), n);
    default:
      return fill([...a.text], n);
  }
}

// 生徒記入部分のマス数(固定印字・マーカーを含まない)。
export function studentCells(b: Block): number {
  switch (b.type) {
    case "break": return 0;
    case "choice": return b.count;
    case "box": return boxBodyCells(b);
    case "endpoints": return (b.nStart ?? 3) + (b.nEnd ?? 3);
    default: return b.n || 0;
  }
}

/**
 * 自由枠の模範解答を枠(内寸 innerW × innerH)に縦書きで折り返して収める字の高さ。
 * emMax(固定印字の中サイズ)から 1 unit ずつ下げ、行数 × 1 行の字数 ≥ 文字数 を満たす
 * 最大値を返す(整数刻みの決定的探索。画面と印刷で同じ結果になる)。収まらなければ emMin。
 * 行間・字幅の丸めで 1 行増えることがあるので、幅 4%・高さ 2% の余裕を見る。
 */
export function fitBoxEm(len: number, innerW: number, innerH: number, emMax: number, emMin: number): number {
  for (let em = emMax; em >= emMin; em--) {
    const lines = Math.floor((innerW * 0.96) / em);
    const perLine = Math.floor((innerH * 0.98) / em);
    if (lines * perLine >= len) return em;
  }
  return emMin;
}

// 自由枠の印字(書き出し・末尾)の文字送り(マス換算)。小は 0.5 マスに詰める。
// マス目型は字数に数える印字なので常に 1 マス 1 文字のまま。
export function printedCells(b: Block): number {
  return b.type === "box" && b.printSize === "s" ? 0.5 : 1;
}

// 印字の字の高さ(マス換算)。マスに対する比率 × 大中小の倍率。描画層はこれをそのまま使う。
export const PRINTED_EM_CELLS = 0.55;
export function printedEmCells(b: Block): number {
  return PRINTED_EM_CELLS * SIZE_FACTOR[b.printSize ?? "m"];
}

// 自由枠の中身を上から順に、要素ごとの高さ(マス換算)で並べたもの。
// 印字 = printedCells、生徒の記入マス = 1。文字列と同じ並びなので添字で対応づく。
export function boxItemCells(b: Block): number[] {
  const p = printedCells(b);
  return [
    ...Array([...b.prefix].length).fill(p),
    ...Array(b.n || 8).fill(1),
    ...Array([...b.suffix].length).fill(p),
  ];
}

// 要素の並びを前から chunkSize 以下のまとまりに詰める(要素は割らない)。
// 返り値は各まとまりの高さ(マス換算)。
export function chunkItems(items: number[], chunkSize: number): number[] {
  const chunks: number[] = [];
  let cur = 0;
  for (const h of items) {
    if (cur > 0 && cur + h > chunkSize + EPS) { chunks.push(cur); cur = 0; }
    cur += h;
  }
  if (cur > 0) chunks.push(cur);
  return chunks;
}

// ブロックのマス幅の倍率。自由枠(漢字欄)だけが広い枠を持てる。
export function blockWidthFactor(b: Block): number {
  return b.type === "box" ? (b.widthFactor ?? 1) : 1;
}

export function blockCells(b: Block): number {
  // 改行は pack が先に消費するため、レイアウト emit 経路には到達しない(実行時到達なし)。
  if (b.type === "break") return 0;
  if (b.type === "choice") return b.count;
  if (b.type === "box") return boxItemCells(b).reduce((a, h) => a + h, 0);
  // 始・終マーカーはラベル帯と同じ高さ(0.5マス)で描かれるので、予約も 0.5 マスずつ。
  if (b.type === "endpoints") return (b.nStart ?? 3) + (b.nEnd ?? 3) + 2 * LABEL_CELLS;
  return (b.n || 0) + b.prefix.length + b.suffix.length;
}
