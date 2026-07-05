import type { Block } from "../model/types";

export function blockCells(b: Block): number {
  if (b.type === "choice") return b.count;
  if (b.type === "kanji") return b.n || 4;
  if (b.type === "endpoints") return (b.nStart ?? 3) + (b.nEnd ?? 3) + 2;
  return (b.n || 0) + b.prefix.length + b.suffix.length;
}
