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

// 印刷版インク照合(再発防止の本命)。screen 版 ink-check と同じく「エンジンが出した
// 全実線の位置に紙面上インクがあるか」を検査するが、こちらは実際に page.pdf() で
// 生成した印刷 PDF をラスタライズし、PDF 実寸(mm)座標でサンプルする。
// これにより「印刷パイプラインで紙が押し下がり最下段がクリップされる」不具合(Item A)を
// 常設で捕捉する。レイアウトは DOM に依存しない純関数なので Node 側で直接計算する。
test("case01 印刷PDF: エンジンの全実線が紙面に描画され、最下段もクリップされない", async ({
  page,
}) => {
  // 固定ルート(?fixture=case01&print=1)で PrintSheet を直接マウントし、
  // page.pdf({preferCSSPageSize}) で @page size(=用紙実寸)通りに1枚出す。
  await page.goto("/app?fixture=case01&print=1");
  await page.emulateMedia({ media: "print" });
  await page.locator(".print-sheet #sheet").waitFor();

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tsukurukun-print-"));
  const pdfPath = path.join(tmp, "sheet.pdf");
  const pngPath = path.join(tmp, "sheet.png");
  await page.pdf({
    path: pdfPath,
    preferCSSPageSize: true,
    printBackground: false,
  });

  // ページ数 == 1(F4 と同じ方法: PDF の /Count で数える)。
  const pdfBytes = fs.readFileSync(pdfPath);
  const countMatch = pdfBytes.toString("latin1").match(/\/Count\s+(\d+)/);
  expect(countMatch, "PDF に /Count が見つからない").not.toBeNull();
  expect(Number(countMatch![1]), "印刷は1ページに収まること").toBe(1);

  // sips でラスタライズ(mac 標準)。DPI ではなく格納解像度そのままの png を得る。
  execFileSync("sips", ["-s", "format", "png", pdfPath, "--out", pngPath]);
  const raster = PNG.sync.read(fs.readFileSync(pngPath));

  // レイアウトを Node 側で再現(fixture と同じ config・ただし印刷は printScale)。
  const doc = importExtraction(case01 as never);
  const config: LayoutConfig = {
    paperSize: "B4",
    cellSizeMm: 10,
    showRubricBoxes: true,
    rubricCategories: ["知・技", "思・判・表"],
  };
  const scale = printScale(config.cellSizeMm);
  const layout = layoutSheet(doc, config, scale);

  // 座標マッピング。PDF ページ = 用紙実寸(mm)。@page margin 8mm。
  // シート内容域の原点はページ右上の (marginMm, marginMm)。x は右端からの距離。
  const paper = PAPERS[config.paperSize]; // w>h の横向き
  const marginMm = 8;
  const pxPerMm = raster.width / paper.w; // ラスタは横向き幅=用紙幅mm
  const unitMm = 0.05; // printScale: 1unit=0.05mm
  const toPxX = (xUnitsFromRight: number) =>
    raster.width - (marginMm + xUnitsFromRight * unitMm) * pxPerMm;
  const toPxY = (yUnitsFromTop: number) =>
    (marginMm + yUnitsFromTop * unitMm) * pxPerMm;

  // sips は PDF を 72dpi でラスタライズする。この解像度だと 0.4mm(=8unit)の細罫線は
  // 1px 前後にアンチエイリアスされ、純黒(RGB<100)ではなく中間グレー(おおむね 100〜180)で
  // 出る。一方クリップされた線は画素そのものが無く純白(255)になる。よってこの検査の
  // 目的(「線があるべき所に描画があるか / 最下段がクリップされていないか」)には
  // 「白でない=何か描かれている」を採る。閾値 200 未満をインク扱いにすれば、
  // アンチエイリアスされた実線は拾い、クリップ跡の純白は欠損として検出できる。
  const isDark = (px: number, py: number) => {
    const x = Math.min(Math.max(Math.round(px), 0), raster.width - 1);
    const y = Math.min(Math.max(Math.round(py), 0), raster.height - 1);
    const i = (raster.width * y + x) * 4;
    const r = raster.data[i];
    const g = raster.data[i + 1];
    const b = raster.data[i + 2];
    return r < 200 && g < 200 && b < 200;
  };
  const TOL = 2; // ±2px の探索窓
  const foundAt = (px: number, py: number) =>
    [-TOL, 0, TOL].some((dx) =>
      [-TOL, 0, TOL].some((dy) => isDark(px + dx, py + dy)),
    );

  // --- 本命アサーション: 最下段のインクがページ下端から安全余白ぶん離れているか ---
  // Item A のクリップ不具合は「@page margin だと Chromium が印刷ボックスを紙全面まで
  // 引き伸ばし、内容が上下左右の紙端(0mm/paper端)まで塗られて最下段が境界で切れる」。
  // 引き伸ばし時はインクの外接矩形が紙のほぼ全面(下端が paper.h-ε mm)になるため、
  // 「一番下のインク行が paper.h - marginMm より十分内側にある」ことを直接検査すれば、
  // 座標一致検査より確実にこの不具合を捕捉できる(per-segment 検査は引き伸ばし時も
  // 位置がスケールして偶然当たり見逃すため、bbox 検査を主とする)。
  let inkBottomPy = -1;
  for (let py = raster.height - 1; py >= 0; py--) {
    let any = false;
    for (let px = 0; px < raster.width; px++) {
      if (isDark(px, py)) {
        any = true;
        break;
      }
    }
    if (any) {
      inkBottomPy = py;
      break;
    }
  }
  const inkBottomMm = (inkBottomPy / (raster.height / paper.h));
  // エンジンが置く最下段実線(観点表の下辺) + 上余白 marginMm が理論下端。
  // ここに 3mm 以上の安全余白(paper.h との差)を要求する。
  const engineBottomMm =
    marginMm +
    layout.segments
      .filter((s) => s.style === "solid" && s.x < (paper.w - marginMm) / unitMm)
      .reduce((m, s) => Math.max(m, s.kind === "h" ? s.y + scale.line : s.y + s.len), 0) *
      unitMm;
  const SAFETY_MM = 3;
  console.log(
    `ink bottom = ${inkBottomMm.toFixed(1)}mm / paper.h ${paper.h}mm (engine bottom ${engineBottomMm.toFixed(1)}mm)`,
  );
  // クリップ時: inkBottom ≈ paper.h(256mm)。正常時: inkBottom ≈ engineBottom(≈242mm)。
  expect(
    inkBottomMm,
    `最下段のインクがページ下端に達している(クリップ/引き伸ばし)。ink=${inkBottomMm.toFixed(1)}mm paper=${paper.h}mm`,
  ).toBeLessThanOrEqual(paper.h - SAFETY_MM);
  // かつ理論下端の近傍(±3mm)にあること(引き伸ばしで下へ流れていない証明)。
  expect(
    Math.abs(inkBottomMm - engineBottomMm),
    `最下段インク位置がエンジン予測とずれている。ink=${inkBottomMm.toFixed(1)}mm engine=${engineBottomMm.toFixed(1)}mm`,
  ).toBeLessThanOrEqual(3);

  // case01 は B4 幅を横にはみ出す(縦書き右→左詰めで左端の列が紙左端の外へ伸びる)。
  // これは設計上のオーバーフロー(print.css の overflow:hidden で紙端クリップし2ページ化を防ぐ)で
  // あって Item A の下端クリップ不具合ではない。紙の外(右端から paper.w mm を超える位置)に
  // 出る線分は物理的に印刷対象外なので、この検査からは除外する(x は右端からの距離 unit)。
  const offPaperX = (paper.w - marginMm) / unitMm; // これを超える x は紙左端の外
  const missing: string[] = [];
  let sampled = 0;
  let offPaper = 0;
  for (const s of layout.segments) {
    if (s.style !== "solid") continue;
    if (s.x >= offPaperX) {
      offPaper++;
      continue;
    }
    sampled++;
    // 中点・両端に加え、線分に沿って ~1px 間隔で歩いてサンプルする。
    // 72dpi では 1unit=0.05mm≈0.14px と細かく、3点だけだと画素の谷間に落ちて
    // 描画済みの線を取りこぼす。線分長ぶん密に歩けば少なくとも1点はインク帯に当たる。
    // 判定は「線分上のいずれかの点にインクあり=描画されている」。クリップされた
    // 最下段は帯ごと純白になるため、全サンプルが白 → 欠損として確実に検出される。
    const pts: [number, number][] = [];
    const stepUnits = 8; // ~0.4mm ≈ 1.1px 刻み
    if (s.kind === "h") {
      const y = toPxY(s.y + scale.line / 2);
      for (let d = 2; d <= s.len - 2; d += stepUnits) pts.push([toPxX(s.x + d), y]);
      pts.push([toPxX(s.x + s.len - 2), y]);
    } else {
      const x = toPxX(s.x + scale.line / 2);
      for (let d = 2; d <= s.len - 2; d += stepUnits) pts.push([x, toPxY(s.y + d)]);
      pts.push([x, toPxY(s.y + s.len - 2)]);
    }
    if (!pts.some(([px, py]) => foundAt(px, py))) {
      missing.push(`${s.kind} x=${s.x} y=${s.y} len=${s.len}`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(
    `print sampled solid segments: ${sampled}, missing: ${missing.length}, off-paper(overflow) excluded: ${offPaper}`,
  );
  expect(
    missing,
    `印刷PDFで描画されていない線分:\n${missing.join("\n")}`,
  ).toEqual([]);
});
