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

export interface Leaf { q: QNode; ancestors: string[]; isGroupStart: boolean; }

export function flattenLeaves(questions: QNode[]): Leaf[] {
  const out: Leaf[] = [];
  const walk = (node: QNode, ancestors: string[], isFirst: boolean) => {
    if (node.children.length) {
      node.children.forEach((c, i) => walk(c, [...ancestors, node.label], isFirst && i === 0));
    } else if (node.block) {
      out.push({ q: node, ancestors, isGroupStart: isFirst });
    }
  };
  questions.forEach((n) => walk(n, [], true));
  return out;
}
