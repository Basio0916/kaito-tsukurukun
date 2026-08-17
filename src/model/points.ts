import type { EditorDoc, Kanten, QNode } from "./types";

// 配点の集計。React 非依存の純関数として持ち、ツリーペインの小計・合計表示と、
// 後続の大問小計の帯・観点集計表が同じ値を使う。
//
// 配点を持つのは「配点を持てるブロック」= block があり type !== "break" のリーフ。
// 親ノードは自分では持たず、子の合計として扱う(design §3)。
// 未設定は null / undefined の両方があるため判定は `== null` に統一する
// (旧データは points フィールド自体が無い)。

const hasPoints = (q: QNode): boolean => !!q.block && q.block.type !== "break";

// 配点を持てるブロックを深さ優先で列挙する。
function eachScorable(nodes: QNode[], fn: (q: QNode) => void): void {
  for (const q of nodes) {
    if (hasPoints(q)) fn(q);
    eachScorable(q.children ?? [], fn);
  }
}

/** 部分木の配点の合計。未設定は 0 として足す。 */
export function sumPoints(nodes: QNode[]): number {
  let sum = 0;
  eachScorable(nodes, (q) => {
    const p = q.block!.points;
    if (p != null) sum += p;
  });
  return sum;
}

/** 部分木のうち配点が未設定の解答欄の数(改行は数えない)。 */
export function countUnset(nodes: QNode[]): number {
  let n = 0;
  eachScorable(nodes, (q) => {
    if (q.block!.points == null) n++;
  });
  return n;
}

/** 大問ごとの小計。 */
export function sectionTotals(doc: EditorDoc): Array<{ id: string; label: string; total: number }> {
  return doc.sections.map((s) => ({ id: s.id, label: s.label, total: sumPoints(s.questions) }));
}

/** 紙面全体の合計。 */
export function totalPoints(doc: EditorDoc): number {
  return doc.sections.reduce((sum, s) => sum + sumPoints(s.questions), 0);
}

/** 紙面全体で配点が未設定の解答欄の数。 */
export function countUnsetPoints(doc: EditorDoc): number {
  return doc.sections.reduce((n, s) => n + countUnset(s.questions), 0);
}

/** 観点ごとの合計。 */
export function pointsByKanten(doc: EditorDoc): Record<Kanten, number> {
  const out: Record<Kanten, number> = { knowledge: 0, thinking: 0 };
  for (const s of doc.sections) {
    eachScorable(s.questions, (q) => {
      const p = q.block!.points;
      if (p != null) out[q.block!.kanten] += p;
    });
  }
  return out;
}
