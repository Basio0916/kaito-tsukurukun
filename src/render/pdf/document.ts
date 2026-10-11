import * as fontkit from "fontkit";
import type { Font, Glyph } from "fontkit";
import {
  PDFDocument,
  PrintScaling,
  appendBezierCurve,
  clip,
  closePath,
  concatTransformationMatrix,
  endPath,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setDashPattern,
  setFillingColor,
  setLineWidth,
  setStrokingColor,
  stroke,
} from "pdf-lib";
import type { PDFOperator, RGB } from "pdf-lib";
import type { EditorDoc, LayoutConfig } from "../../model/types";
import { layoutSheet } from "../../engine/layout";
import { printScale } from "../../engine/scale";
import { DASH_INK, INK, SHADE, dashLength } from "../ink";
import { engineRectToPdf, makeSheetToPdf, pageSizePt } from "./coords";
import type { PdfRect } from "./coords";
import { placeText } from "./text";
import type { PlacedGlyph } from "./text";

export interface PdfOptions {
  showAnswers: boolean;
  /** 同梱フォント(woff2 / otf)の中身。 */
  fontBytes: Uint8Array;
}

export interface PdfResult {
  bytes: Uint8Array;
  /** フォントに字形が無く、欠け字になった文字(重複なし)。 */
  missing: string[];
}

const color = (hex: string): RGB => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

// 字形の輪郭を PDF のパス命令にする(字形の座標 = フォント単位、y は上向き)。
// TrueType の 2 次曲線は PDF に無いので 3 次に直す。
function glyphPath(g: Glyph): PDFOperator[] {
  const ops: PDFOperator[] = [];
  let cx = 0, cy = 0;
  for (const c of g.path.commands) {
    const a = c.args;
    switch (c.command) {
      case "moveTo": ops.push(moveTo(a[0], a[1])); cx = a[0]; cy = a[1]; break;
      case "lineTo": ops.push(lineTo(a[0], a[1])); cx = a[0]; cy = a[1]; break;
      case "bezierCurveTo": ops.push(appendBezierCurve(a[0], a[1], a[2], a[3], a[4], a[5])); cx = a[4]; cy = a[5]; break;
      case "quadraticCurveTo": {
        const [qx, qy, x, y] = a;
        ops.push(appendBezierCurve(
          cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy),
          x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y),
          x, y,
        ));
        cx = x; cy = y;
        break;
      }
      case "closePath": ops.push(closePath()); break;
    }
  }
  return ops;
}

/**
 * 解答用紙を 1 ページの PDF にする。印刷と同じ printScale で紙面を組み、
 * 網掛け → 実線 → 点線 → 文字の順に置く。文字は同梱フォントの字形の輪郭として描く
 * (フォントは埋め込まない)。
 */
export async function buildPdf(doc: EditorDoc, config: LayoutConfig, opts: PdfOptions): Promise<PdfResult> {
  const scale = printScale(config.cellSizeMm);
  const layout = layoutSheet(doc, config, scale, { showAnswers: opts.showAnswers });
  const W = layout.meta.sheetW;
  const line = scale.line;
  const t = makeSheetToPdf(config.paperSize);
  const font = fontkit.create(opts.fontBytes as unknown as Buffer) as Font;

  const pdf = await PDFDocument.create();
  pdf.setTitle(doc.title || "解答用紙");
  pdf.setCreator("解答用紙つくるくん");
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  const size = pageSizePt(config.paperSize);
  const page = pdf.addPage([size.w, size.h]);
  const ops: PDFOperator[] = [];

  const re = (r: PdfRect) => rectangle(r.x, r.y, r.w, r.h);
  // エンジンの矩形(x は右端から)→ `re`。
  const eng = (x: number, y: number, w: number, h: number) => re(engineRectToPdf({ x, y, w, h }, W, config.paperSize));

  // 罫線と網掛けはシート内側で切る。印刷の SVG(幅 = シート内側)も外側を描かないので、
  // 紙面に収まらない列は余白の手前で切れる(文字は印刷の DOM と同じく切らない)。
  ops.push(pushGraphicsState(), eng(0, 0, W, layout.meta.sheetH), clip(), endPath());

  // 網掛け: 全矩形を 1 つのパスにして 1 回で塗る(罫線の下に敷く)。
  if (layout.shades.length) {
    ops.push(pushGraphicsState(), setFillingColor(color(SHADE)));
    for (const r of layout.shades) ops.push(eng(r.x, r.y, r.w, r.h));
    ops.push(fill(), popGraphicsState());
  }

  // 実線: 太さ line の塗り矩形を全部 1 つのパスにして 1 回で塗る(原則6の接合。
  // 画面の単一 SVG と同じく、ビューアが 1 回のラスタ化で全線を描くので継ぎ目に隙間が出ない)。
  // 矩形はすべて同じ向きで回るので、非ゼロ規則で重なりも塗られる。
  const solids = layout.segments.filter((s) => s.style === "solid");
  ops.push(pushGraphicsState(), setFillingColor(color(INK)));
  for (const s of solids) {
    ops.push(s.kind === "h" ? eng(s.x, s.y, s.len, line) : eng(s.x, s.y, line, s.len));
  }
  ops.push(fill(), popGraphicsState());

  // 点線: 灰・太さ line の破線。左端から右へ引く(SVG の <line x1=左> と同じ位相)。
  const dashes = layout.segments.filter((s) => s.style !== "solid");
  if (dashes.length) {
    const d = t.len(dashLength(line));
    ops.push(pushGraphicsState(), setStrokingColor(color(DASH_INK)), setLineWidth(t.len(line)), setDashPattern([d, d], 0));
    for (const s of dashes) {
      const y = t.y(s.y + line / 2);
      ops.push(moveTo(t.x(W - s.x - s.len), y), lineTo(t.x(W - s.x), y));
    }
    ops.push(stroke(), popGraphicsState());
  }
  ops.push(popGraphicsState());

  // 文字: 字形ごとに変換行列を掛けて輪郭を塗る。同じ字形の輪郭は 1 回だけ作る。
  const pathCache = new Map<number, PDFOperator[]>();
  const pathOf = (g: Glyph) => {
    let p = pathCache.get(g.id);
    if (!p) { p = glyphPath(g); pathCache.set(g.id, p); }
    return p;
  };
  const glyphOps = (pg: PlacedGlyph): PDFOperator[] => {
    const s = t.len(pg.size / font.unitsPerEm);
    // 立てる: 字形の x→右・y→上。倒す(時計回り 90 度): 字形の x→下・y→右。
    const m: [number, number, number, number] = pg.rotated ? [0, -s, s, 0] : [s, 0, 0, s];
    return [pushGraphicsState(), concatTransformationMatrix(...m, t.x(pg.x), t.y(pg.y)), ...pathOf(pg.glyph), fill(), popGraphicsState()];
  };
  const missing = new Set<string>();
  ops.push(pushGraphicsState(), setFillingColor(color(INK)));
  for (const item of layout.texts) {
    const placed = placeText(item, W, font);
    placed.missing.forEach((c) => missing.add(c));
    if (!placed.glyphs.length) continue;
    if (placed.clip) {
      const c = placed.clip;
      // 文字の切り取り矩形はシート座標(左基準)。
      ops.push(pushGraphicsState(), re({ x: t.x(c.x), y: t.y(c.y + c.h), w: t.len(c.w), h: t.len(c.h) }), clip(), endPath());
    }
    for (const pg of placed.glyphs) ops.push(...glyphOps(pg));
    if (placed.clip) ops.push(popGraphicsState());
  }
  ops.push(popGraphicsState());

  page.pushOperators(...ops);
  const bytes = await pdf.save();
  return { bytes, missing: [...missing] };
}
