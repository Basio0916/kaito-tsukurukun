import type { Block } from "../model/types";
import { LABEL_CELLS } from "./scale";

export function blockCells(b: Block): number {
  // 改行は pack が先に消費するため、レイアウト emit 経路には到達しない(実行時到達なし)。
  if (b.type === "break") return 0;
  if (b.type === "choice") return b.count;
  if (b.type === "box") return (b.n || 8) + b.prefix.length + b.suffix.length;
  // 始・終マーカーはラベル帯と同じ高さ(0.5マス)で描かれるので、予約も 0.5 マスずつ。
  if (b.type === "endpoints") return (b.nStart ?? 3) + (b.nEnd ?? 3) + 2 * LABEL_CELLS;
  return (b.n || 0) + b.prefix.length + b.suffix.length;
}
