import type { QNode } from "../model/types";
import { flattenLeaves } from "../model/tree";
import { blockCells } from "./blocks";

export interface Piece { q: QNode; pre: string[]; }
export type Unit =
  | { kind: "col"; pieces: Piece[] }
  // band = ラベル帯に描く行。幅が足りれば ["問四 （２）"] の1行にマージし、足りなければ
  // ["問四", "（２）"] と col と同じ縦積みにする(1行に詰めると折り返して帯からはみ出す)。
  // tail = またぎ最終列(左端)の本体の下に続けて積む piece。span のあとで必ず改列
  // させると最終列の余りが死ぬので、入るぶんはここへ詰める(改列したいときは
  // 利用者が改行ブロックを置く)。
  | { kind: "span"; leaf: Piece; band: string[]; chunks: number[]; tail: Piece[] };

// ラベル帯の1文字の幅(マス幅比)。帯の字サイズは SheetView が帯高 * 0.55、帯高は
// scale が cell * 0.6 で決めるので 0.33 マス幅。全角1文字=1em として概算する。
const LABEL_EM = 0.55 * 0.6;
// 全角=1em / 半角=0.5em の概算幅。
const emWidth = (s: string) =>
  [...s].reduce((a, ch) => a + (ch.charCodeAt(0) < 0x100 ? 0.5 : 1), 0);
// cols 列ぶんの帯にラベルを1行で並べられるか。帯の内寸はおよそ cols マス幅。
const bandFits = (labels: string[], cols: number) =>
  emWidth(labels.join(" ")) * LABEL_EM <= cols;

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
        // またぎのラベルは祖先+自ラベルを1行の横結合帯にまとめて描くので、予約も
        // 1行ぶん(祖先の数だけ引くとマスが祖先ぶん少なくなる)。ただし帯が狭くて
        // 1行に収まらないときは col と同じ縦積みにし、その行数ぶんを予約する。
        // 列数と帯の行数は相互依存なので、まず1行帯で列数を出し、収まらなければ
        // 縦積みで取り直す(1回だけ)。
        const labels = [...pre, leaf.q.label];
        const split = (rows: number) => {
          const chunkSize = isComp ? Math.min(b.colLen ?? 20, H - rows) : H - rows;
          const out: number[] = [];
          let remain = cells;
          while (remain > 0) { const t = Math.min(chunkSize, remain); out.push(t); remain -= t; }
          return out;
        };
        let band = [labels.join(" ")];
        let chunks = split(1);
        if (!bandFits(labels, chunks.length)) {
          band = labels;
          chunks = split(labels.length);
        }
        const span: Extract<Unit, { kind: "span" }> =
          { kind: "span", leaf: { q: leaf.q, pre }, band, chunks, tail: [] };
        units.push(span);
        // 最終列は「帯 + 最終チャンク」ぶんだけ埋まっている。残りには後続を積める。
        openSpan = span;
        used = band.length + chunks[chunks.length - 1];
      }
    }
  }
  flush();
  return units;
}
