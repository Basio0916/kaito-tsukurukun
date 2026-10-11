import type { QNode } from "./types";

let _id = 0;
export const newId = () => `q${++_id}_${Math.random().toString(36).slice(2, 7)}`;

export const mapQ = (qs: QNode[], fn: (q: QNode) => QNode): QNode[] =>
  qs.map((x) => fn({ ...x, children: mapQ(x.children ?? [], fn) }));

export const filterQ = (qs: QNode[], pred: (q: QNode) => boolean): QNode[] =>
  qs.filter(pred).map((x) => ({ ...x, children: filterQ(x.children ?? [], pred) }));

export const findQ = (qs: QNode[], id: string): QNode | null => {
  for (const x of qs) {
    if (x.id === id) return x;
    const f = findQ(x.children ?? [], id);
    if (f) return f;
  }
  return null;
};

// 祖先ラベル1件。starts=true は「この祖先の部分木がこのリーフで始まる」=
// このリーフでラベルを再掲すべき、を表す。starts フラグは祖先チェーンの接尾
// (末尾に向かって連続する true の並び)になる。
export interface Ancestor { label: string; starts: boolean; }
export interface Leaf { q: QNode; ancestors: Ancestor[]; }

export function flattenLeaves(questions: QNode[]): Leaf[] {
  const out: Leaf[] = [];
  // labels: 祖先ラベル列(浅→深)。idx: 各祖先が親の子として何番目か。
  // 祖先 k の starts は「祖先 k の部分木がこのリーフで始まる」= このリーフが
  // 祖先 k の先頭(最左)リーフ = 祖先 k からリーフまで全レベルで idx===0。
  // これは idx 列の末尾(最深)から連続して 0 が続く接尾で true になる。
  const walk = (node: QNode, labels: string[], idx: number[]) => {
    if (node.children.length) {
      node.children.forEach((c, i) => walk(c, [...labels, node.label], [...idx, i]));
    } else if (node.block) {
      // 最深から遡って idx===0 が続く間だけ starts=true(先頭リーフの接尾)。
      const ancestors: Ancestor[] = labels.map((label) => ({ label, starts: false }));
      for (let k = labels.length - 1; k >= 0 && idx[k] === 0; k--) ancestors[k].starts = true;
      out.push({ q: node, ancestors });
    }
  };
  questions.forEach((n) => walk(n, [], []));
  return out;
}

// 改行以外のリーフブロックの数(大問を消すときに「中のブロック N 個」として見せる)。
// 親の問は子のブロックとして数えるので二重に数えない。
export const countAnswerBlocks = (questions: QNode[]): number =>
  flattenLeaves(questions).filter((l) => l.q.block!.type !== "break").length;
