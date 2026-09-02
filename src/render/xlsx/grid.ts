import type { SheetLayout, TextItem } from "../../engine/layout";

// Excel 出力のグリッド写像(React / ExcelJS 非依存の純関数)。
//
// 線幅 0 の Scale(engine/scale.ts の xlsxScale)で組んだ SheetLayout を、
//   - 境界 xs / ys(engine 単位。xs は左端基準で昇順、ys は上端基準で昇順)
//   - セルごとの罫線と塗り(cells[row][col])
//   - 結合セルと文字(texts)
// に落とす。線分の位置と文字矩形の端をそのまま境界にした不等間隔グリッドなので、
// 什器(タイトル帯・氏名欄・観点表)の寸法も含めて紙面の寸法がそのまま保たれる。
//
// 罫線の所有: 横線は上側のセルの bottom(先頭行だけ top)、縦線は左側のセルの right
// (先頭列だけ left)。原則6「所有者 1 つ」が Excel の「セル境界に 1 本」に対応する。

export type BorderStyle = "solid" | "dashed";
export interface CellStyle {
  top?: BorderStyle; bottom?: BorderStyle; left?: BorderStyle; right?: BorderStyle;
  fill?: boolean;
}
/** 結合セルと文字。r1..r2 / c1..c2 は 0 始まりのセル index(両端を含む)。 */
export interface TextCell { r1: number; c1: number; r2: number; c2: number; item: TextItem }
export interface XlsxGrid {
  xs: number[]; ys: number[];
  cells: CellStyle[][];
  texts: TextCell[];
  /** 他の文字と重なるか、幅または高さが 0 に潰れて置けなかった文字。 */
  dropped: TextItem[];
}

// 配点はラベルセルと同じ矩形に重なる(エンジンは描画層が右下へ寄せる前提で同じ矩形を
// 出す)。Excel は 1 セル 1 テキストなので、ラベル矩形の右端をこの幅だけ配点セルとして
// 切り出し、ラベルの結合はその左までに縮める。
const POINTS_CELLS = 0.35;

type Cand = { v: number; w: number };

// 境界候補を昇順に並べ、tol 以内で連なるものを 1 つに畳む。代表値は重みが最大の候補
// (線の位置 > 線の端点 > 文字・網掛けの端)、同点なら 5mm 格子(cell/2)に近いもの。
// 線幅 0 で組んでいるので同じ線に由来する候補は一致し、丸めのノイズだけがここで消える。
function cluster(cands: Cand[], tol: number, grid: number): number[] {
  const sorted = [...cands].sort((a, b) => a.v - b.v);
  const reps: number[] = [];
  let group: Cand[] = [];
  const gridDist = (v: number) => Math.abs(v - Math.round(v / grid) * grid);
  const flush = () => {
    if (!group.length) return;
    const maxW = Math.max(...group.map((c) => c.w));
    const top = group.filter((c) => c.w === maxW).sort((a, b) => gridDist(a.v) - gridDist(b.v));
    reps.push(top[0].v);
    group = [];
  };
  for (const c of sorted) {
    if (group.length && c.v - group[group.length - 1].v > tol) flush();
    group.push(c);
  }
  flush();
  return reps;
}

// 昇順配列で v に最も近い要素の index(二分探索)。
function nearestIdx(arr: number[], v: number): number {
  let lo = 0, hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < v) lo = mid + 1; else hi = mid;
  }
  if (lo > 0 && Math.abs(arr[lo - 1] - v) < Math.abs(arr[lo] - v)) lo--;
  return lo;
}

export function buildGrid(layout: SheetLayout, cell: number): XlsxGrid {
  const { sheetW, sheetH } = layout.meta;
  const tol = Math.round(cell * 0.02); // 0.2mm@10mm マス
  const XL = (xr: number) => sheetW - xr; // エンジンの x(右端からの距離)→ 左端基準
  const pointsW = Math.round(cell * POINTS_CELLS);

  // ---- 1. 境界候補 ----
  const xc: Cand[] = [{ v: 0, w: 9 }, { v: sheetW, w: 9 }];
  const yc: Cand[] = [{ v: 0, w: 9 }, { v: sheetH, w: 9 }];
  for (const g of layout.segments) {
    if (g.kind === "v") {
      xc.push({ v: XL(g.x), w: 2 });
      yc.push({ v: g.y, w: 1 }, { v: g.y + g.len, w: 1 });
    } else {
      yc.push({ v: g.y, w: 2 });
      xc.push({ v: XL(g.x + g.len), w: 1 }, { v: XL(g.x), w: 1 });
    }
  }
  const addRect = (r: { x: number; y: number; w: number; h: number }) => {
    xc.push({ v: XL(r.x + r.w), w: 0 }, { v: XL(r.x), w: 0 });
    yc.push({ v: r.y, w: 0 }, { v: r.y + r.h, w: 0 });
  };
  for (const r of layout.shades) addRect(r);
  for (const t of layout.texts) {
    addRect(t);
    if (t.kind === "points") xc.push({ v: XL(t.x) - pointsW, w: 0 });
  }
  const xs = cluster(xc, tol, cell / 2);
  const ys = cluster(yc, tol, cell / 2);
  const qx = (v: number) => nearestIdx(xs, v);
  const qy = (v: number) => nearestIdx(ys, v);
  const nCols = xs.length - 1, nRows = ys.length - 1;

  // ---- 2. 罫線と塗り ----
  const cells: CellStyle[][] = Array.from({ length: nRows }, () =>
    Array.from({ length: nCols }, () => ({})),
  );
  for (const g of layout.segments) {
    if (g.kind === "h") {
      const j = qy(g.y), ia = qx(XL(g.x + g.len)), ib = qx(XL(g.x));
      for (let i = ia; i < ib; i++) {
        if (j > 0) cells[j - 1][i].bottom = g.style; else cells[0][i].top = g.style;
      }
    } else {
      const i = qx(XL(g.x)), ja = qy(g.y), jb = qy(g.y + g.len);
      for (let j = ja; j < jb; j++) {
        if (i > 0) cells[j][i - 1].right = g.style; else cells[j][0].left = g.style;
      }
    }
  }
  const rectCells = (r: { x: number; y: number; w: number; h: number }) => ({
    c1: qx(XL(r.x + r.w)), c2: qx(XL(r.x)) - 1, r1: qy(r.y), r2: qy(r.y + r.h) - 1,
  });
  for (const r of layout.shades) {
    const p = rectCells(r);
    for (let j = p.r1; j <= p.r2; j++) for (let i = p.c1; i <= p.c2; i++) cells[j][i].fill = true;
  }

  // ---- 3. 結合セルと文字 ----
  // 結合範囲の内部に落ちた罫線は Excel では描かれない(外周しか出ない)。エンジンの文字矩形は
  // 線をまたいでよい(例: タイトル帯は「計」ボックスの上まで伸びる)ので、内部に線が入る
  // 範囲は最初の線で切り、文字の始点側(上・左)を残す。
  const trim = (p: Omit<TextCell, "item">): Omit<TextCell, "item"> => {
    let { r2, c2 } = p;
    for (let r = p.r1 + 1; r <= r2; r++) {
      if (cells[r - 1].slice(p.c1, c2 + 1).some((cm) => cm.bottom)) { r2 = r - 1; break; }
    }
    for (let c = p.c1 + 1; c <= c2; c++) {
      let crossed = false;
      for (let r = p.r1; r <= r2; r++) if (cells[r][c - 1].right) { crossed = true; break; }
      if (crossed) { c2 = c - 1; break; }
    }
    return { ...p, r2, c2 };
  };
  // 配点以外を先に置き、配点はラベルの右端を切り出して置く(ラベルの結合を縮める)。
  const texts: TextCell[] = [];
  const dropped: TextItem[] = [];
  for (const t of layout.texts) if (t.kind !== "points") texts.push({ ...trim(rectCells(t)), item: t });
  for (const t of layout.texts) {
    if (t.kind !== "points") continue;
    const full = rectCells(t);
    const cut = qx(XL(t.x) - pointsW);
    const label = texts.find(
      (q) => q.item.kind === "label" && q.r1 === full.r1 && q.c1 <= full.c1 && q.c2 >= full.c2,
    );
    if (label) label.c2 = cut - 1;
    texts.push({ c1: cut, c2: full.c2, r1: full.r1, r2: full.r2, item: t });
  }
  // 重なり・潰れの検出。先に置いたものを優先し、後のものを落とす。
  const taken: boolean[][] = Array.from({ length: nRows }, () => Array(nCols).fill(false));
  const placed: TextCell[] = [];
  for (const p of texts) {
    let ok = p.r2 >= p.r1 && p.c2 >= p.c1;
    for (let j = p.r1; ok && j <= p.r2; j++) for (let i = p.c1; i <= p.c2; i++) if (taken[j][i]) { ok = false; break; }
    if (!ok) { dropped.push(p.item); continue; }
    for (let j = p.r1; j <= p.r2; j++) for (let i = p.c1; i <= p.c2; i++) taken[j][i] = true;
    placed.push(p);
  }

  return { xs, ys, cells, texts: placed, dropped };
}
