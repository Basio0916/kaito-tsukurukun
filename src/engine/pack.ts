import type { QNode } from "../model/types";
import { flattenLeaves } from "../model/tree";
import { blockCells } from "./blocks";

export interface Piece { q: QNode; pre: string[]; }
export type Unit =
  | { kind: "col"; pieces: Piece[] }
  // tail = またぎ最終列(左端)の本体の下に続けて積む piece。span のあとで必ず改列
  // させると最終列の余りが死ぬので、入るぶんはここへ詰める(改列したいときは
  // 利用者が改行ブロックを置く)。
  | { kind: "span"; leaf: Piece; chunks: number[]; tail: Piece[] };

export function packSection(questions: QNode[], H: number): Unit[] {
  const leaves = flattenLeaves(questions);
  const units: Unit[] = [];
  let cur: Piece[] = [];
  let used = 0;
  // 非 null のとき、開いている列は「その span の最終列の余り」= piece は tail へ積む。
  let openSpan: Extract<Unit, { kind: "span" }> | null = null;
  const put = (p: Piece) => { (openSpan ? openSpan.tail : cur).push(p); };
  const flush = () => {
    if (!openSpan && cur.length) units.push({ kind: "col", pieces: cur });
    cur = []; used = 0; openSpan = null;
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
      put({ q: leaf.q, pre });
      used += total;
    } else {
      pre = fullChain(leaf);
      total = pre.length + 1 + cells;
      if (!isComp && total <= H) {
        flush();
        put({ q: leaf.q, pre });
        used = total;
      } else {
        flush();
        // またぎのラベル帯も col と同じく祖先+自ラベルを1行ずつ縦積みにする
        // (「問四 （２）」と1行にマージすると帯幅が足りず折り返して崩れるし、
        // 列とまたぎで見え方が変わる)。予約する高さもその行数ぶん。
        const labelRows = pre.length + 1;
        const chunkSize = isComp ? Math.min(b.colLen ?? 20, H - labelRows) : H - labelRows;
        const chunks: number[] = [];
        let remain = cells;
        while (remain > 0) { const t = Math.min(chunkSize, remain); chunks.push(t); remain -= t; }
        const span: Extract<Unit, { kind: "span" }> =
          { kind: "span", leaf: { q: leaf.q, pre }, chunks, tail: [] };
        units.push(span);
        // 最終列は「帯 + 最終チャンク」ぶんだけ埋まっている。残りには後続を積める。
        openSpan = span;
        used = labelRows + chunks[chunks.length - 1];
      }
    }
  }
  flush();
  return units;
}
