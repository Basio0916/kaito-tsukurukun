import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PNG } from "pngjs";
import { importExtraction } from "../src/model/importExtraction";
import { layoutSheet } from "../src/engine/layout";
import { printScale } from "../src/engine/scale";
import { PAPERS } from "../src/model/types";
import type { LayoutConfig } from "../src/model/types";
import case01 from "../eval/case01/extraction.json" with { type: "json" };

// 逆方向インク照合(F9 Item B)。既存 print-ink-check は「線があるべき所にインクがあるか」
// = 順方向(欠損検出)。こちらは逆に「線が無い所にインクが無いか」= はみ出し検出。
// エンジンの segments(solid+dashed)・shades・texts の各矩形を許容ぶん膨張させた被覆マップを
// 作り、実印刷 PDF ラスタの dark 画素のうち被覆外に落ちるものを違反として集計する。0 を要求。
//
// DOM border 印刷では、fractional-mm 座標のジャンクションで h 罫線 cap が閉じる v を 1 device px
// 越える(F8 調査)。この検査はその突き出しを被覆外 dark 画素として検出する(SVG 化前=RED、
// SVG 化後=0=GREEN)。
test("case01 印刷PDF: 被覆マップ外に dark 画素が無い(罫線はみ出し検出)", async ({
  page,
}) => {
  test.skip(
    process.platform !== "darwin",
    "qlmanage(macOS Quick Look)依存のため。他OSでは pdftoppm/mutool 等 ≥9px/mm のラスタライザで代替可",
  );
  await page.goto("/app?fixture=case01&print=1");
  await page.emulateMedia({ media: "print" });
  await page.locator(".print-sheet #sheet").waitFor();

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tsukurukun-overshoot-"));
  const pdfPath = path.join(tmp, "sheet.pdf");
  await page.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: false });
  // 1 device-px の突き出しは低解像度(sips 72dpi ≈ 2.8px/mm)では潰れて見えない
  // (F8 調査)。qlmanage の高解像度サムネイル(横 4000px ≈ 9.5px/mm)でラスタライズし、
  // ジャンクションの突き出しフリンジを可視化する。出力名は "<basename>.png" 固定。
  execFileSync("qlmanage", ["-t", "-s", "4000", "-o", tmp, pdfPath]);
  const pngPath = path.join(tmp, path.basename(pdfPath) + ".png");
  const raster = PNG.sync.read(fs.readFileSync(pngPath));

  const doc = importExtraction(case01 as never);
  const config: LayoutConfig = {
    paperSize: "B4",
    cellSizeMm: 10,
    showRubricBoxes: true,
    rubricCategories: ["知・技", "思・判・表"],
  };
  const scale = printScale(config.cellSizeMm);
  const layout = layoutSheet(doc, config, scale);

  const paper = PAPERS[config.paperSize];
  const marginMm = 8;
  const pxPerMm = raster.width / paper.w;
  const unitMm = 0.05;
  const uToPx = (u: number) => u * unitMm * pxPerMm; // engine unit → raster px(長さ)
  // x は右端からの距離。矩形の「左右」を raster 列(左原点)へ。
  const rightPx = raster.width - marginMm * pxPerMm; // シート内容域の右端(x=0 の位置)
  const topPx = marginMm * pxPerMm;

  // 被覆マップ(1bit/px)。線分は線幅 + 許容 PAD、テキストは矩形全体を許容ぶん膨張。
  // sips は 72dpi でラスタライズ(pxPerMm ≈ 2.83)。1 device-px 突き出しは実ラスタで
  // ~0.35px 相当だが AA で数画素に散る。PAD はこの AA 裾を被覆に含めず、かつ本来のインク
  // (線・字形)は被覆内へ収める幅に取る。線分は法線方向 ±LINE_PAD、テキストは全周 TEXT_PAD。
  const cover = new Uint8Array(raster.width * raster.height);
  const mark = (x0: number, y0: number, x1: number, y1: number) => {
    const xa = Math.max(0, Math.floor(Math.min(x0, x1)));
    const xb = Math.min(raster.width - 1, Math.ceil(Math.max(x0, x1)));
    const ya = Math.max(0, Math.floor(Math.min(y0, y1)));
    const yb = Math.min(raster.height - 1, Math.ceil(Math.max(y0, y1)));
    for (let y = ya; y <= yb; y++)
      for (let x = xa; x <= xb; x++) cover[raster.width * y + x] = 1;
  };

  const LINE_PAD = 1.5; // 線分の法線方向膨張(px)。AA 裾を含める最小限
  // 線分。h: [x, x+len] × 線幅 line、v: 線幅 line × [y, y+len]。x は右端基準。
  for (const s of layout.segments) {
    if (s.kind === "h") {
      const xL = rightPx - uToPx(s.x + s.len);
      const xR = rightPx - uToPx(s.x);
      const yT = topPx + uToPx(s.y) - LINE_PAD;
      const yB = topPx + uToPx(s.y + scale.line) + LINE_PAD;
      mark(xL - LINE_PAD, yT, xR + LINE_PAD, yB);
    } else {
      const xL = rightPx - uToPx(s.x + scale.line) - LINE_PAD;
      const xR = rightPx - uToPx(s.x) + LINE_PAD;
      const yT = topPx + uToPx(s.y) - LINE_PAD;
      const yB = topPx + uToPx(s.y + s.len) + LINE_PAD;
      mark(xL, yT, xR, yB);
    }
  }
  // 網掛け(shades)。矩形全体。
  for (const r of layout.shades) {
    const xL = rightPx - uToPx(r.x + r.w);
    const xR = rightPx - uToPx(r.x);
    mark(xL, topPx + uToPx(r.y), xR, topPx + uToPx(r.y + r.h));
  }
  // テキスト。字形は矩形内に収まるが、縦書きタイトル等はグリフが矩形を僅かに超えることが
  // あるため全周を広めに膨張させる。誤検出(AA 滲み)防止のためテキストは寛容に取る。
  const TEXT_PAD = 4;
  for (const t of layout.texts) {
    const xL = rightPx - uToPx(t.x + t.w) - TEXT_PAD;
    const xR = rightPx - uToPx(t.x) + TEXT_PAD;
    const yT = topPx + uToPx(t.y) - TEXT_PAD;
    const yB = topPx + uToPx(t.y + t.h) + TEXT_PAD;
    mark(xL, yT, xR, yB);
  }

  // 被覆外の dark 画素(RGB<100)を集計。紙内容域(margin 内)だけを走査対象にする。
  const isDark = (i: number) =>
    raster.data[i] < 100 && raster.data[i + 1] < 100 && raster.data[i + 2] < 100;
  const scanY0 = Math.max(0, Math.floor(topPx)); // 上下余白帯(margin)を走査から除外する Y クリップ
  const violations: { x: number; y: number }[] = [];
  for (let y = scanY0; y < raster.height - scanY0; y++) {
    for (let x = 0; x < raster.width; x++) {
      const idx = raster.width * y + x;
      if (cover[idx]) continue;
      if (isDark(idx * 4)) violations.push({ x, y });
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });

  // 副次確認(F9): SVG の網掛け(<rect fill>)は「背景グラフィック」ではなく前景の
  // ベクタ塗りなので、printBackground:false のままでも印刷される。紙内に収まる網掛けを
  // 1つ選び、その中心画素が白(未印刷)ではなくグレーで出ていることを確かめる。
  const offPaperX = (paper.w - marginMm) / unitMm;
  const shade = layout.shades
    .filter((r) => r.x < offPaperX)
    .sort((a, b) => a.x - b.x)[0];
  if (shade) {
    const cx = Math.round(rightPx - uToPx(shade.x + shade.w / 2));
    const cy = Math.round(topPx + uToPx(shade.y + shade.h / 2));
    const si = (raster.width * cy + cx) * 4;
    const sr = raster.data[si];
    console.log(
      `shade@(${cx},${cy}) RGB=${sr},${raster.data[si + 1]},${raster.data[si + 2]} (printBackground:false)`,
    );
    expect(
      sr,
      `SVG網掛けが printBackground:false で印刷されていない(白抜け)。RGB=${sr}`,
    ).toBeLessThan(245);
  }

  const sample = violations.slice(0, 12).map((v) => `(${v.x},${v.y})`).join(" ");
  console.log(
    `overshoot check: dark-outside-cover = ${violations.length} px${violations.length ? " e.g. " + sample : ""}`,
  );
  expect(
    violations.length,
    `被覆マップ外の dark 画素(罫線はみ出し)が ${violations.length}px 検出された。代表: ${sample}`,
  ).toBe(0);
});
