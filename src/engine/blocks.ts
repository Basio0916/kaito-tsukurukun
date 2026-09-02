import type { Block } from "../model/types";
import { LABEL_CELLS, SIZE_FACTOR } from "./scale";

const EPS = 1e-9;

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
