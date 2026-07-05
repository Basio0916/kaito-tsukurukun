import type { QNode } from "../model/types";
import { flattenLeaves } from "../model/tree";
import { blockCells } from "./blocks";

export interface Piece { q: QNode; pre: string[]; }
export type Unit =
  | { kind: "col"; pieces: Piece[] }
  | { kind: "span"; leaf: Piece; chunks: number[] };

export function packSection(questions: QNode[], H: number): Unit[] {
  const leaves = flattenLeaves(questions);
  const units: Unit[] = [];
  let cur: Piece[] = [];
  let used = 0;
  const flush = () => {
    if (cur.length) { units.push({ kind: "col", pieces: cur }); cur = []; used = 0; }
  };
  for (const leaf of leaves) {
    const b = leaf.q.block!;
    const cells = blockCells(b);
    const isComp = b.type === "composition";
    let pre = used === 0 ? leaf.ancestors : leaf.isGroupStart ? leaf.ancestors : [];
    let total = pre.length + 1 + cells;
    if (!isComp && total <= H - used) {
      cur.push({ q: leaf.q, pre });
      used += total;
    } else {
      pre = leaf.ancestors;
      total = pre.length + 1 + cells;
      if (!isComp && total <= H) {
        flush();
        cur.push({ q: leaf.q, pre });
        used = total;
      } else {
        flush();
        const labels = pre.length + 1;
        const chunkSize = isComp ? Math.min(b.colLen ?? 20, H - labels) : H - labels;
        const chunks: number[] = [];
        let remain = cells;
        while (remain > 0) { const t = Math.min(chunkSize, remain); chunks.push(t); remain -= t; }
        units.push({ kind: "span", leaf: { q: leaf.q, pre }, chunks });
      }
    }
  }
  flush();
  return units;
}
