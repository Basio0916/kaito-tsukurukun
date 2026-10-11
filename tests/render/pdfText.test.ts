import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import * as fontkit from "fontkit";
import type { Font } from "fontkit";
import type { TextItem } from "../../src/engine/layout";
import { layoutSheet } from "../../src/engine/layout";
import { printScale } from "../../src/engine/scale";
import { defaultBlock } from "../../src/model/types";
import type { EditorDoc, LayoutConfig } from "../../src/model/types";
import { ascentRatio, placeText } from "../../src/render/pdf/text";

// 文字矩形 → 字形の並び。SheetView の CSS が作る見え方(寄せ・縦書き・折り返し・字間)を
// 同梱フォントで写せているかを、位置の性質で確かめる。座標はシート座標(左上原点・y 下向き)。

let font: Font;
let asc: number;
beforeAll(() => {
  font = fontkit.create(fs.readFileSync("public/fonts/NotoSerifJP-Regular.subset.woff2")) as Font;
  asc = ascentRatio(font);
});

const SHEET_W = 1000;
// x=0(シート右端に接する)の矩形。左端 = SHEET_W − w。
const item = (p: Partial<TextItem> & Pick<TextItem, "w" | "h" | "content" | "kind">): TextItem =>
  ({ x: 0, y: 100, vertical: false, ...p });
const left = (t: TextItem) => SHEET_W - t.x - t.w;

describe("横書き", () => {
  it("align で左・右・中央に寄せる", () => {
    const base = { w: 400, h: 100, content: "問一", kind: "label" as const };
    const start = placeText(item({ ...base, align: "start" }), SHEET_W, font);
    expect(start.glyphs[0].x).toBeCloseTo(left(item(base)), 6);

    const end = placeText(item({ ...base, align: "end" }), SHEET_W, font);
    const last = end.glyphs[end.glyphs.length - 1];
    const k = last.size / font.unitsPerEm;
    expect(last.x + last.glyph.advanceWidth * k).toBeCloseTo(SHEET_W, 6);

    const center = placeText(item(base), SHEET_W, font);
    const g0 = center.glyphs[0], g1 = center.glyphs[1];
    const right = g1.x + g1.glyph.advanceWidth * (g1.size / font.unitsPerEm);
    expect((g0.x - left(item(base))) - (SHEET_W - right)).toBeCloseTo(0, 6);
  });

  it("縦は em 枠を中央に置き、配点だけ下端に寄せる", () => {
    const label = placeText(item({ w: 400, h: 100, content: "問", kind: "label" }), SHEET_W, font).glyphs[0];
    expect(label.y).toBeCloseTo(100 + (100 - label.size) / 2 + label.size * asc, 6);
    const pts = placeText(item({ w: 400, h: 100, content: "5", kind: "points", align: "end" }), SHEET_W, font).glyphs[0];
    expect(pts.y).toBeCloseTo(100 + 100 - pts.size + pts.size * asc, 6);
  });
});

describe("縦書き", () => {
  it("1 マス 1 字の印字はマスの中央に置き、句読点は縦書き字形になる", () => {
    const t = item({ w: 200, h: 200, content: "。", kind: "printed", vertical: true, em: 110 });
    const g = placeText(t, SHEET_W, font).glyphs[0];
    expect(g.size).toBe(110);
    expect(g.x).toBeCloseTo(left(t) + (200 - 110) / 2, 6); // em 枠の左端
    expect(g.y).toBeCloseTo(100 + (200 - 110) / 2 + 110 * asc, 6); // ベースライン
    expect(g.rotated).toBe(false);
    expect(g.glyph.id).not.toBe(font.layout("。").glyphs[0].id); // vert で置き換わる
  });

  it("タイトルの半角英数は倒し、漢字は立てる。上から詰める", () => {
    const t = item({ w: 240, h: 4000, content: "2026年度", kind: "title", vertical: true });
    const { glyphs } = placeText(t, SHEET_W, font);
    expect(glyphs.map((g) => g.rotated)).toEqual([true, true, true, true, false, false]);
    // 先頭(倒した「2」)の送りは上端から始まる。
    expect(glyphs[0].y).toBeCloseTo(100, 6);
    // 「年」は倒した 4 字の送り幅の合計だけ下にある。
    const size = glyphs[0].size;
    const run = font.layout("2026").positions.reduce((a, p) => a + p.xAdvance, 0) * (size / font.unitsPerEm);
    expect(glyphs[4].y).toBeCloseTo(100 + run + size * asc, 6);
  });

  it("氏名欄は字間 0.4em を足し、全角スペースも 1 字として送る。枠で切る", () => {
    const t = item({ w: 300, h: 3000, content: "年　組", kind: "nameBox", vertical: true });
    const placed = placeText(t, SHEET_W, font);
    const [nen, , kumi] = placed.glyphs;
    expect(kumi.y - nen.y).toBeCloseTo(2 * 1.4 * nen.size, 6);
    expect(placed.clip).toEqual({ x: left(t), y: 100, w: 300, h: 3000 });
  });

  it("自由枠の模範解答は右の行から流し、枠の高さか改行で左隣の行へ移る", () => {
    // em=100 で高さ 350 → 1 行 3 字。「あいうえお」は 3 + 2 字、改行のあと「か」で 3 行。
    const t = item({ w: 600, h: 350, content: "あいうえお\nか", kind: "answerFree", vertical: true, em: 100 });
    const g = placeText(t, SHEET_W, font).glyphs;
    const col = (i: number) => g[i].x;
    expect([col(0), col(1), col(2)].every((x) => x === col(0))).toBe(true);
    expect(col(3)).toBeCloseTo(col(0) - 100, 6); // え: 2 行目
    expect(col(5)).toBeCloseTo(col(0) - 200, 6); // か: 改行で 3 行目
    expect(g[3].y).toBeCloseTo(100 + 100 * asc, 6); // 行の先頭は上端から
    // 3 行の束は枠の横中央。
    expect(col(0) + 100 - (SHEET_W - (600 - 300) / 2)).toBeCloseTo(0, 6);
  });

  // 改行を含む文は fitBoxEm が改行ぶんの行を数えないため、画面・印刷と同じく枠からはみ出す
  // (既存のエンジンの挙動。PDF は枠で切る)。ここでは fitBoxEm が収まりを保証する改行なしの文で見る。
  it("エンジンが組んだ自由枠の模範解答(改行なし)は、すべて枠の中に収まる", () => {
    const doc: EditorDoc = {
      version: 1, title: "T",
      sections: [{ id: "s", label: "一", questions: [{
        id: "q", label: "問一", children: [],
        block: { ...defaultBlock(), type: "box", n: 6, answer: { text: "主人公は、「自分の言葉」で語ることの大切さに気づいた。（三十字）", start: "", end: "", marks: [] } },
      }] }],
    };
    const config: LayoutConfig = { paperSize: "B4", cellSizeMm: 10, showRubricBoxes: false, rubricCategories: [] };
    const layout = layoutSheet(doc, config, printScale(10), { showAnswers: true });
    const t = layout.texts.find((x) => x.kind === "answerFree")!;
    const placed = placeText(t, layout.meta.sheetW, font);
    const r = placed.clip!;
    for (const g of placed.glyphs) {
      expect(g.x).toBeGreaterThanOrEqual(r.x - 1e-6);
      expect(g.x + g.size).toBeLessThanOrEqual(r.x + r.w + 1e-6);
      expect(g.y - g.size * asc).toBeGreaterThanOrEqual(r.y - 1e-6);
      expect(g.y + g.size * (1 - asc)).toBeLessThanOrEqual(r.y + r.h + 1e-6);
    }
    expect(placed.missing).toEqual([]);
  });
});
