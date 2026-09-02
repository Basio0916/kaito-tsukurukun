import type { QNode } from "../model/types";
import { flattenLeaves } from "../model/tree";
import { blockCells, blockWidthFactor, boxItemCells, chunkItems } from "./blocks";
import { LABEL_CELLS } from "./scale";

// マス換算の高さは 0.5 刻み + 罫線ぶん(line/cell)なので二進小数の誤差が乗る。
// 「ちょうど列高ぴったり」の判定が誤差で落ちないよう、比較にこの余裕を足す
// (1e-9 マス = 実寸で 1e-8mm 未満。実害のない幅)。
const EPS = 1e-9;

export interface Piece { q: QNode; pre: string[]; }
export type Unit =
  | { kind: "col"; pieces: Piece[] }
  // tail = またぎ最終列(左端)の本体の下に続けて積む piece。span のあとで必ず改列
  // させると最終列の余りが死ぬので、入るぶんはここへ詰める(改列したいときは
  // 利用者が改行ブロックを置く)。
  | { kind: "span"; leaf: Piece; chunks: number[]; tail: Piece[] };

// lineCells = 罫線1本の太さのマス換算(scale.line / scale.cell)。piece の下境界に引く
// 罫線も紙を食うので、1 piece あたりこれを上乗せして予約する。ラベル帯が実寸ちょうど
// (0.5マス)になった今、これを無視すると小ブロックを多数積んだ列やまたぎのチャンクが
// 列高をわずかに超え、紙面下端をはみ出す。
export function packSection(questions: QNode[], H: number, lineCells: number): Unit[] {
  const leaves = flattenLeaves(questions);
  const units: Unit[] = [];
  let cur: Piece[] = [];
  let used = 0;
  // 開いている列(またぎ最終列の余りを含む)のマス幅の倍率。列は縦線を共有するため
  // 幅の違うブロックは同じ列に積めない(幅が変わったら改列する)。
  let curWidth = 1;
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
    const width = blockWidthFactor(b);
    if (used > 0 && width !== curWidth) flush();
    curWidth = width;
    const cells = blockCells(b);
    const isComp = b.type === "composition";
    // piece が食う高さ(マス換算)= ラベル帯(1行 0.5マス) + セル数 + 下境界の罫線。
    const pieceCost = (labelRows: number) => labelRows * LABEL_CELLS + cells + lineCells;
    let pre = used === 0 ? fullChain(leaf) : startingSuffix(leaf);
    let total = pieceCost(pre.length + 1);
    if (!isComp && total <= H - used + EPS) {
      put({ q: leaf.q, pre });
      used += total;
    } else {
      pre = fullChain(leaf);
      total = pieceCost(pre.length + 1);
      if (!isComp && total <= H + EPS) {
        flush();
        put({ q: leaf.q, pre });
        used = total;
      } else {
        flush();
        // またぎのラベル帯も col と同じく祖先+自ラベルを1行ずつ縦積みにする
        // (「問四 （２）」と1行にマージすると帯幅が足りず折り返して崩れるし、
        // 列とまたぎで見え方が変わる)。予約する高さもその行数ぶん。
        // 帯が使う高さは行数 × 0.5 マス。本体の境界罫線ぶんも引き、チャンクはマス単位
        // なので端数は切り捨てる。
        const labelRows = pre.length + 1;
        const band = labelRows * LABEL_CELLS + lineCells;
        const avail = Math.floor(H - band + EPS);
        const chunkSize = isComp ? Math.min(b.colLen ?? 20, avail) : avail;
        // 自由枠は要素(印字 0.5 or 1 マス・生徒マス 1)の境界で切り、マスを割らない。
        const chunks: number[] = [];
        if (b.type === "box") {
          chunks.push(...chunkItems(boxItemCells(b), chunkSize));
        } else {
          let remain = cells;
          while (remain > 0) { const t = Math.min(chunkSize, remain); chunks.push(t); remain -= t; }
        }
        const span: Extract<Unit, { kind: "span" }> =
          { kind: "span", leaf: { q: leaf.q, pre }, chunks, tail: [] };
        units.push(span);
        // 最終列は「帯 + 最終チャンク」ぶんだけ埋まっている。残りには後続を積める。
        openSpan = span;
        used = band + chunks[chunks.length - 1];
      }
    }
  }
  flush();
  return units;
}
