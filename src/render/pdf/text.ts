import type { Font, Glyph } from "fontkit";
import type { TextItem } from "../../engine/layout";
import { fontSizeUnits } from "../textSize";

// 文字矩形(TextItem)を字形の並びに直す。SheetView の CSS(writing-mode / flex の寄せ /
// white-space / letter-spacing)が作る見え方を、字形ごとの位置として写す。
// 座標はシート座標(unit、原点はシート内側の左上、y は下向き)。

/** 置く字形 1 つ。(x, y) は字形の原点(ベースライン上の始点)。 */
export interface PlacedGlyph {
  glyph: Glyph;
  x: number;
  y: number;
  size: number;     // 字の大きさ(unit)= 1em
  // true = 時計回りに 90 度倒す(縦書きの中の半角英数。CSS の text-orientation: mixed)。
  // 倒すと字形の送り方向が下、字形の上が右を向く。
  rotated: boolean;
}

export interface PlacedText {
  glyphs: PlacedGlyph[];
  /** はみ出しを切る矩形(シート座標)。氏名欄・自由枠の模範解答だけが持つ。 */
  clip?: { x: number; y: number; w: number; h: number };
  /** フォントに字形が無かった文字。 */
  missing: string[];
}

type WhiteSpace = "normal" | "pre" | "pre-wrap";

// 縦書きで倒して置く文字(Unicode の Vertical_Orientation=R のうち、解答用紙に出うる範囲)。
// 半角の英数字・記号とラテン文字。× ÷ § などは立てたまま(U)。
const UPRIGHT_LATIN = new Set([0xa7, 0xa9, 0xae, 0xb1, 0xb6, 0xbc, 0xbd, 0xbe, 0xd7, 0xf7]);
export const isSideways = (cp: number): boolean =>
  (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0x24f && !UPRIGHT_LATIN.has(cp));

// 全角の空白(U+3000)は CSS でも潰れない。潰れるのは ASCII の空白類だけ。
const collapseSpaces = (s: string): string => s.replace(/[ \t\n\r\f]+/g, " ").replace(/^ | $/g, "");

/** ベースラインから em 枠の上端までの比(Noto 系は 0.88)。em 枠を矩形の中央に置くのに使う。 */
export function ascentRatio(font: Font): number {
  const os2 = font["OS/2"];
  if (!os2 || os2.typoAscender - os2.typoDescender <= 0) return 0.88;
  return os2.typoAscender / (os2.typoAscender - os2.typoDescender);
}

// 縦書きの送り(vmtx の advanceHeight)。型定義に無いが fontkit の Glyph は持っている。
const advanceHeightOf = (g: Glyph, font: Font): number =>
  (g as Glyph & { advanceHeight?: number }).advanceHeight || font.unitsPerEm;

export function placeText(t: TextItem, sheetW: number, font: Font): PlacedText {
  const size = fontSizeUnits(t);
  const left = sheetW - t.x - t.w;
  const rect = { x: left, y: t.y, w: t.w, h: t.h };
  return t.vertical
    ? placeVertical(t, rect, size, font)
    : placeHorizontal(t, rect, size, font);
}

type Rect = { x: number; y: number; w: number; h: number };

// 横書き: 1 行(折り返さない)。横は align(start=左 / end=右 / 省略=中央)、
// 縦は em 枠を中央に置く。配点だけは下端に寄せる。
function placeHorizontal(t: TextItem, r: Rect, size: number, font: Font): PlacedText {
  const k = size / font.unitsPerEm;
  const run = font.layout(t.content);
  const width = run.positions.reduce((a, p) => a + p.xAdvance, 0) * k;
  const x0 = t.align === "start" ? r.x : t.align === "end" ? r.x + r.w - width : r.x + (r.w - width) / 2;
  const emTop = t.kind === "points" ? r.y + r.h - size : r.y + (r.h - size) / 2;
  const baseline = emTop + size * ascentRatio(font);
  const glyphs: PlacedGlyph[] = [];
  const missing: string[] = [];
  let pen = x0;
  run.glyphs.forEach((g, i) => {
    const p = run.positions[i];
    if (g.id === 0) missing.push(String.fromCodePoint(...g.codePoints));
    glyphs.push({ glyph: g, x: pen + p.xOffset * k, y: baseline - p.yOffset * k, size, rotated: false });
    pen += p.xAdvance * k;
  });
  return { glyphs, missing };
}

// 縦書きの 1 単位。立てる字は 1 字ずつ、倒す半角英数は連続ぶんを 1 単位にする
// (CSS でも単語の途中では折り返さない)。
interface VUnit { glyphs: Glyph[]; xAdv: number[]; rotated: boolean; advance: number; newline: boolean; }

function verticalUnits(text: string, font: Font, k: number, letterSpacing: number): VUnit[] {
  const units: VUnit[] = [];
  const chars = [...text];
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (ch === "\n") { units.push({ glyphs: [], xAdv: [], rotated: false, advance: 0, newline: true }); i++; continue; }
    if (isSideways(ch.codePointAt(0)!)) {
      let j = i;
      while (j < chars.length && chars[j] !== "\n" && isSideways(chars[j].codePointAt(0)!)) j++;
      const run = font.layout(chars.slice(i, j).join(""));
      const xAdv = run.positions.map((p) => p.xAdvance * k);
      const advance = xAdv.reduce((a, v) => a + v, 0) + letterSpacing * (j - i);
      units.push({ glyphs: run.glyphs, xAdv, rotated: true, advance, newline: false });
      i = j;
      continue;
    }
    // 縦書き字形(句読点・括弧・長音など)はフォントの vert 機能が出す。
    const run = font.layout(ch, ["vert"]);
    const g = run.glyphs[0];
    const advance = advanceHeightOf(g, font) * k + letterSpacing;
    units.push({ glyphs: run.glyphs, xAdv: [], rotated: false, advance, newline: false });
    i++;
  }
  return units;
}

// 縦書き: 右の行から左へ、行の中は上から。行の幅は 1em(line-height: 1)。
// 行の束は矩形の横中央に置く(flex の align-items: center)。縦は上寄せで、
// 1 マス 1 字の印字・模範解答だけ中央。
function placeVertical(t: TextItem, r: Rect, size: number, font: Font): PlacedText {
  const k = size / font.unitsPerEm;
  const ws: WhiteSpace = t.kind === "nameBox" ? "pre" : t.kind === "answerFree" ? "pre-wrap" : "normal";
  const text = ws === "normal" ? collapseSpaces(t.content) : t.content;
  const letterSpacing = t.kind === "nameBox" ? size * 0.4 : 0;
  const wrap = ws !== "pre";
  const units = verticalUnits(text, font, k, letterSpacing);

  // 行に割る。改行文字は pre / pre-wrap でだけ効く(normal では空白に潰してある)。
  const lines: VUnit[][] = [[]];
  let used = 0;
  for (const u of units) {
    if (u.newline) { lines.push([]); used = 0; continue; }
    const line = lines[lines.length - 1];
    if (wrap && line.length > 0 && used + u.advance > r.h + 1e-6) { lines.push([u]); used = u.advance; continue; }
    line.push(u);
    used += u.advance;
  }

  const center = t.kind === "printed" || t.kind === "answer";
  const asc = ascentRatio(font);
  const blockW = lines.length * size;
  const blockRight = r.x + (r.w + blockW) / 2;
  const glyphs: PlacedGlyph[] = [];
  const missing: string[] = [];
  lines.forEach((line, li) => {
    const colLeft = blockRight - (li + 1) * size;
    const colCenter = colLeft + size / 2;
    const lineLen = line.reduce((a, u) => a + u.advance, 0);
    let pen = center ? r.y + (r.h - lineLen) / 2 : r.y;
    for (const u of line) {
      if (u.rotated) {
        // 倒した字形の em 枠の中心(ベースラインから (2·asc−1)/2 em 上)を行の中心線に合わせる。
        const baselineX = colCenter - size * (asc - 0.5);
        let p = pen;
        u.glyphs.forEach((g, gi) => {
          if (g.id === 0) missing.push(String.fromCodePoint(...g.codePoints));
          glyphs.push({ glyph: g, x: baselineX, y: p, size, rotated: true });
          p += u.xAdv[gi] + letterSpacing;
        });
      } else {
        const g = u.glyphs[0];
        if (g.id === 0) missing.push(String.fromCodePoint(...g.codePoints));
        // 立てる字形は em 枠(幅 1em・高さ 1em)を行の中に置き、ベースラインは枠の上端 + asc。
        glyphs.push({ glyph: g, x: colLeft, y: pen + size * asc, size, rotated: false });
      }
      pen += u.advance;
    }
  });
  const clip = t.kind === "nameBox" || t.kind === "answerFree" ? r : undefined;
  return { glyphs, clip, missing };
}
