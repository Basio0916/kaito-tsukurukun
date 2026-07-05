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
  // 列頭(改列時)は祖先チェーン全体を再掲(原則5)。列途中は「部分木がこのリーフで
  // 始まる祖先」だけを再掲する = starts=true の接尾。
  const fullChain = (leaf: (typeof leaves)[number]) => leaf.ancestors.map((a) => a.label);
  const startingSuffix = (leaf: (typeof leaves)[number]) =>
    leaf.ancestors.filter((a) => a.starts).map((a) => a.label);
  for (const leaf of leaves) {
    const b = leaf.q.block!;
    // 改行(改列): ここまでの列を確定し、次リーフを新しい列の先頭に落とす。
    // piece も unit も出さない(cur が空なら flush は no-op なので連続改行・
    // section 端の改行でも空列は生じない)。次リーフは used===0 で fullChain を再掲する。
    if (b.type === "break") { flush(); continue; }
    const cells = blockCells(b);
    const isComp = b.type === "composition";
    let pre = used === 0 ? fullChain(leaf) : startingSuffix(leaf);
    let total = pre.length + 1 + cells;
    if (!isComp && total <= H - used) {
      cur.push({ q: leaf.q, pre });
      used += total;
    } else {
      pre = fullChain(leaf);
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
