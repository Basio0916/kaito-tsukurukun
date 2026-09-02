import { describe, it, expect } from "vitest";
import { layoutSheet } from "../../src/engine/layout";
import type { SheetLayout, Seg } from "../../src/engine/layout";
import { xlsxScale } from "../../src/engine/scale";
import { importExtraction } from "../../src/model/importExtraction";
import { defaultBlock } from "../../src/model/types";
import type { EditorDoc, LayoutConfig, QNode } from "../../src/model/types";
import type { ExtractionResult } from "../../src/model/schema";
import case01 from "../../eval/case01/extraction.json";
import { buildGrid, type XlsxGrid } from "../../src/render/xlsx/grid";

// Excel 出力のグリッド写像。線幅 0 の Scale で組んだ SheetLayout を、境界(xs/ys)と
// セルごとの罫線・塗り、結合セルと文字に落とす純関数の性質を固定する。

const config: LayoutConfig = {
  paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true,
  rubricCategories: ["知・技", "思・表"],
};
// 手計算しやすい素朴なスケール(線幅 0)
const S = { cell: 10, furniture: 10, line: 0, label: 5, sectionGap: 10, rubricH: 7, titleW: 12, nameW: 16 };

const miniDoc = (points?: number): EditorDoc => ({
  version: 1, title: "T",
  sections: [{ id: "s1", label: "一", questions: [
    { id: "q1", label: "問一", children: [],
      block: { ...defaultBlock(), type: "choice", count: 2, kanten: "knowledge", points } },
  ]}],
});

// 左端基準の x(グリッドは左→右)。エンジンの x は右端からの距離。
const XL = (L: SheetLayout, xr: number) => L.meta.sheetW - xr;
// v に最も近い境界の index。丸めのノイズ(0.2mm 以内)は同じ境界に畳まれるので許す。
const idx = (arr: number[], v: number) => {
  let best = -1;
  for (let i = 0; i < arr.length; i++) {
    if (Math.abs(arr[i] - v) <= 4 && (best < 0 || Math.abs(arr[i] - v) < Math.abs(arr[best] - v))) best = i;
  }
  if (best < 0) throw new Error(`境界 ${v} が無い: ${arr.join(",")}`);
  return best;
};

// 線分がグリッド上で途切れなく罫線になっているか。横線は上のセルの bottom(先頭行は top)、
// 縦線は左のセルの right(先頭列は left)に所有される。
function segmentCovered(L: SheetLayout, g: XlsxGrid, s: Seg): boolean {
  const style = s.style;
  if (s.kind === "h") {
    const j = idx(g.ys, s.y), ia = idx(g.xs, XL(L, s.x + s.len)), ib = idx(g.xs, XL(L, s.x));
    for (let i = ia; i < ib; i++) {
      const ok = j > 0 ? g.cells[j - 1][i].bottom === style : g.cells[0][i].top === style;
      if (!ok) return false;
    }
    return ib > ia;
  }
  const i = idx(g.xs, XL(L, s.x)), ja = idx(g.ys, s.y), jb = idx(g.ys, s.y + s.len);
  for (let j = ja; j < jb; j++) {
    const ok = i > 0 ? g.cells[j][i - 1].right === style : g.cells[j][0].left === style;
    if (!ok) return false;
  }
  return jb > ja;
}

describe("buildGrid 最小ケース(choice 2マス)", () => {
  const L = layoutSheet(miniDoc(), config, S);
  const g = buildGrid(L, S.cell);
  const reg = L.regions.find((r) => r.blockId === "q1")!.rects[0];

  it("ブロックの外形と、ラベル帯(5)・マス(10)の区切りが行境界になる", () => {
    for (const y of [reg.y, reg.y + 5, reg.y + 15, reg.y + 25]) expect(g.ys).toContain(y);
    expect(g.xs).toContain(XL(L, reg.x));
    expect(g.xs).toContain(XL(L, reg.x + reg.w));
  });

  it("境界は昇順で、先頭は 0・末尾は紙幅/紙高(はみ出しなし)", () => {
    expect(g.xs[0]).toBe(0);
    expect(g.xs[g.xs.length - 1]).toBe(L.meta.sheetW);
    expect(g.ys[0]).toBe(0);
    expect(g.ys[g.ys.length - 1]).toBe(L.meta.sheetH);
    for (let i = 1; i < g.xs.length; i++) expect(g.xs[i]).toBeGreaterThan(g.xs[i - 1]);
    for (let j = 1; j < g.ys.length; j++) expect(g.ys[j]).toBeGreaterThan(g.ys[j - 1]);
  });

  it("cells は (行数) × (列数) で、すべての線分が罫線として途切れなく載る", () => {
    expect(g.cells.length).toBe(g.ys.length - 1);
    for (const row of g.cells) expect(row.length).toBe(g.xs.length - 1);
    for (const s of L.segments) expect(segmentCovered(L, g, s), JSON.stringify(s)).toBe(true);
  });

  it("ラベルはラベル帯の矩形を結合した 1 セルで、網掛け(知・技)が塗りになる", () => {
    const label = g.texts.find((t) => t.item.kind === "label" && t.item.content === "問一")!;
    expect(label.r1).toBe(idx(g.ys, reg.y));
    expect(label.r2).toBe(idx(g.ys, reg.y + 5) - 1);
    expect(label.c1).toBe(idx(g.xs, XL(L, reg.x + reg.w)));
    expect(label.c2).toBe(idx(g.xs, XL(L, reg.x)) - 1);
    expect(g.cells[label.r1][label.c1].fill).toBe(true);
    // 解答マスは塗られない
    expect(g.cells[idx(g.ys, reg.y + 5)][label.c1].fill).toBeFalsy();
  });

  it("文字矩形の重なりは無い(落とした文字が 0)", () => {
    expect(g.dropped).toEqual([]);
  });
});

describe("buildGrid 配点セル", () => {
  const L = layoutSheet(miniDoc(5), { ...config, showPoints: true }, S);
  const g = buildGrid(L, S.cell);

  it("配点はラベルの右端 0.35 マスを切り出した別セルに入り、ラベルの結合はその左までに縮む", () => {
    const label = g.texts.find((t) => t.item.kind === "label")!;
    const pts = g.texts.find((t) => t.item.kind === "points")!;
    expect(pts.item.content).toBe("5");
    expect(pts.r1).toBe(label.r1);
    expect(pts.r2).toBe(label.r2);
    expect(pts.c1).toBe(label.c2 + 1);
    expect(g.xs[pts.c2 + 1] - g.xs[pts.c1]).toBe(Math.round(S.cell * 0.35));
    expect(g.dropped).toEqual([]);
  });
});

// case01 の最初のマス目ブロックに模範解答を入れる(抽出データは模範解答を持たない)。
function withAnswer(doc: EditorDoc, text: string): EditorDoc {
  const walk = (nodes: QNode[]): boolean => {
    for (const n of nodes) {
      if (n.block?.type === "cells") { n.block.answer = { text, start: "", end: "", marks: [] }; return true; }
      if (walk(n.children)) return true;
    }
    return false;
  };
  const copy = structuredClone(doc);
  if (!copy.sections.some((sec) => walk(sec.questions))) throw new Error("マス目ブロックが無い");
  return copy;
}

describe("buildGrid case01(実データ)", () => {
  const doc = withAnswer(importExtraction(case01 as unknown as ExtractionResult), "春はあけぼの");
  const s = xlsxScale(10);
  const L = layoutSheet(doc, { ...config, rubricCategories: ["知・技", "思・判・表"], showPoints: true }, s, { showAnswers: true });
  const g = buildGrid(L, s.cell);
  const diffs = (arr: number[]) => arr.slice(1).map((v, i) => v - arr[i]);
  const mode = (arr: number[]) => {
    const m = new Map<number, number>();
    for (const v of arr) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
  };

  it("線幅 0 で組むと、列幅の最頻値はマス寸、行高の最頻値はラベル帯(0.5 マス)になる", () => {
    expect(mode(diffs(g.xs))).toBe(s.cell);
    expect(mode(diffs(g.ys))).toBe(s.label);
    // 線幅由来の細い行(0.4mm=8unit)は生まれない
    expect(Math.min(...diffs(g.ys))).toBeGreaterThan(8);
  });

  it("すべての線分が罫線として途切れなく載り、文字矩形の重なりは無い", () => {
    for (const seg of L.segments) expect(segmentCovered(L, g, seg), JSON.stringify(seg)).toBe(true);
    expect(g.dropped).toEqual([]);
    expect(g.texts.length).toBe(L.texts.length);
  });

  it("模範解答の文字はマス 1 つぶん(高さ=マス寸)の結合セルに入る", () => {
    // 他の列のラベル帯(0.5 マス)が行境界を作るので、1 マスが 2 行にまたがることはある。
    const ans = g.texts.filter((t) => t.item.kind === "answer");
    expect(ans.length).toBeGreaterThan(0);
    for (const t of ans) expect(g.ys[t.r2 + 1] - g.ys[t.r1]).toBe(s.cell);
  });

  it("結合セルの内部に罫線は無い(内部に落ちた線は Excel で描かれないため、線で切る)", () => {
    for (const t of g.texts) {
      for (let r = t.r1; r < t.r2; r++) for (let c = t.c1; c <= t.c2; c++)
        expect(g.cells[r][c].bottom, `${t.item.kind} ${t.item.content} 行${r}`).toBeUndefined();
      for (let c = t.c1; c < t.c2; c++) for (let r = t.r1; r <= t.r2; r++)
        expect(g.cells[r][c].right, `${t.item.kind} ${t.item.content} 列${c}`).toBeUndefined();
    }
  });

  it("タイトルの結合は「計」ボックスの上辺で止まる(エンジンのタイトル矩形はボックスに重なる)", () => {
    const title = g.texts.find((t) => t.item.kind === "title")!;
    const total = g.texts.find((t) => t.item.kind === "total")!;
    expect(title.r2).toBeLessThan(total.r1);
    // ボックスの上辺(タイトルの結合の直下)は罫線として残る
    expect(g.cells[title.r2][title.c1].bottom).toBe("solid");
  });

  it("紙面からはみ出した内容(overflow)も境界に含める", () => {
    expect(L.meta.overflow.exceeded).toBe(true); // case01 は B4 + 観点欄で 2 列分あふれる
    expect(g.xs[0]).toBeLessThan(0);
    expect(g.xs).toContain(0);
  });
});
