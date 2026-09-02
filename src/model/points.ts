import type { EditorDoc, Kanten, QNode } from "./types";

// 配点の集計。React 非依存の純関数として持ち、ツリーペインの小計・合計表示と、
// 後続の大問小計の帯・観点集計表が同じ値を使う。
//
// 配点を持つのは「配点を持てるブロック」= block があり type !== "break" のリーフ。
// 親ノードは自分では持たず、子の合計として扱う(design §3)。
// 未設定は null / undefined の両方があるため判定は `== null` に統一する
// (旧データは points フィールド自体が無い)。

const hasPoints = (q: QNode): boolean => !!q.block && q.block.type !== "break";

/**
 * 配点の丸め。小数は 2 桁まで(0.5 刻み・0.25 刻みを想定)、負は 0 に倒す。
 * 入力値の正規化と、合計の浮動小数誤差(0.1 + 0.2)の除去の両方に使う。
 */
export function roundPoints(n: number): number {
  return Math.max(0, Math.round((n + Number.EPSILON) * 100) / 100);
}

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
  return roundPoints(sum);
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
  return roundPoints(doc.sections.reduce((sum, s) => sum + sumPoints(s.questions), 0));
}

/** 紙面全体で配点が未設定の解答欄の数。 */
export function countUnsetPoints(doc: EditorDoc): number {
  return doc.sections.reduce((n, s) => n + countUnset(s.questions), 0);
}

// 観点ごとの合計を溜める。配点が 1 つも設定されていない観点は null のまま残す
// (紙面では「分母は空欄」になる)。0 点だけが入っている場合は 0。
function accumulateByKanten(nodes: QNode[], acc: Record<Kanten, number | null>): void {
  eachScorable(nodes, (q) => {
    const p = q.block!.points;
    if (p == null) return;
    const k = q.block!.kanten;
    acc[k] = roundPoints((acc[k] ?? 0) + p);
  });
}

const emptyKanten = (): Record<Kanten, number | null> => ({ knowledge: null, thinking: null });

/**
 * 大問ごと・観点ごとの合計(section id → 観点 → 合計)。
 * 下帯の「大問ごとの合計欄」の分母に使う。
 */
export function sectionKantenTotals(doc: EditorDoc): Record<string, Record<Kanten, number | null>> {
  const out: Record<string, Record<Kanten, number | null>> = {};
  for (const s of doc.sections) {
    const acc = emptyKanten();
    accumulateByKanten(s.questions, acc);
    out[s.id] = acc;
  }
  return out;
}

/** 紙面全体の観点ごとの合計(観点別合計欄の分母)。 */
export function pointsByKanten(doc: EditorDoc): Record<Kanten, number | null> {
  const acc = emptyKanten();
  for (const s of doc.sections) accumulateByKanten(s.questions, acc);
  return acc;
}
