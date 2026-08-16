import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";

// F10: 画面インクは SVG(単一ラスタパス)で 0.05mm 単位を px 化して描く。細罫線
// (0.4mm ≈ 1.5px @zoom1)は AA で純黒が薄まり、DPR=1 だと中央±1px サンプルが黒閾値を
// 外して誤検出する。deviceScaleFactor 2 で撮り、ページ座標を DPR 倍して raster を引けば
// 罫線が 2 device-px 幅になり AA 中心が確実に黒く出る(brief の推奨対応)。
test.use({ deviceScaleFactor: 2 });

test("case01: エンジンが出した全実線の位置にインクがある", async ({ page }) => {
  await page.goto("/app?fixture=case01");
  const layout = (await page.evaluate(() => window.__sheetLayout))!;
  const scale = (await page.evaluate(() => window.__scale))!;
  const pxPerMm = (await page.evaluate(() => window.__pxPerMm))!;
  const DPR = 2; // deviceScaleFactor(raster px = CSS px × DPR)
  // F10: レイアウトは 0.05mm 整数単位。CSS px = unit × 0.05mm × pxPerMm(zoom=1 固定)、
  // raster px = CSS px × DPR。uPx は「1 unit あたりの raster px」。
  const uPx = 0.05 * pxPerMm * DPR;
  const sheet = page.locator("#sheet");
  const box = (await sheet.boundingBox())!; // CSS px
  // 適応: case01 は B4 を横にはみ出す(列が #sheet の左端外へ伸びる)ため、
  // element screenshot だとはみ出した列がクリップされ、実際は描画済みの
  // 線分が「消えた」と誤検出される。fullPage で撮り、#sheet の右端を
  // ページ座標の原点として右端基準座標を変換する。
  const png = PNG.sync.read(await page.screenshot({ fullPage: true }));

  // #sheet の右端の raster X座標(= right:0 の位置)。box は CSS px なので DPR 倍する。
  const rightEdge = (box.x + box.width) * DPR;
  const topEdge = box.y * DPR;

  // brief の閾値(RGB<100)をそのまま黒インク判定に使う。
  // 加えて、低信頼ブロックの要確認アウトライン #c43c3c(196,60,60) は
  // 罫線と合同に重なって黒ピクセルを覆い隠す(設計原則7の意図的な描画)。
  // このバグ検出器が狙うのは「本来線があるのに白抜けする」欠損なので、
  // 赤アウトラインが乗っている=何かが描画されている証拠として合格扱いにする。
  // 白(255,255,255)は依然として欠損として検出される。
  const isBlackInk = (r: number, g: number, b: number) =>
    r < 100 && g < 100 && b < 100;
  const isConfidenceRed = (r: number, g: number, b: number) =>
    r > 150 && r < 230 && g > 30 && g < 100 && b > 30 && b < 100;
  const isInk = (px: number, py: number) => {
    const x = Math.min(Math.max(Math.round(px), 0), png.width - 1);
    const y = Math.min(Math.max(Math.round(py), 0), png.height - 1);
    const i = (png.width * y + x) * 4;
    const [r, g, b] = [png.data[i], png.data[i + 1], png.data[i + 2]];
    return isBlackInk(r, g, b) || isConfidenceRed(r, g, b);
  };
  // 線分の中点±両端(±1px)にインクがあるか。座標は右端基準 → ページ座標に変換。
  // F10: 画面インクは SVG(viewBox="0 0 sheetW sheetH")の単一パス。sheetW は紙の内側
  // (印刷可能域)幅なので、x ≥ sheetW の線分は SVG の左端外=紙の外へはみ出す設計上の
  // オーバーフロー列で、SVG が既定でクリップする(印刷 print-ink-check と同じ除外)。
  const offPaperX = layout.meta.sheetW;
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
    // 右端基準の unit 座標を px へ: pxFromRight = unit × uPx。両端寄せの ±2 は px 単位。
    const cx =
      s.kind === "h"
        ? rightEdge - (s.x + s.len / 2) * uPx
        : rightEdge - (s.x + scale.line / 2) * uPx;
    const cy =
      s.kind === "v"
        ? topEdge + (s.y + s.len / 2) * uPx
        : topEdge + (s.y + scale.line / 2) * uPx;
    const pts =
      s.kind === "h"
        ? [
            [cx, cy],
            [rightEdge - s.x * uPx - 2, cy],
            [rightEdge - (s.x + s.len) * uPx + 2, cy],
          ]
        : [
            [cx, cy],
            [cx, topEdge + s.y * uPx + 2],
            [cx, topEdge + (s.y + s.len) * uPx - 2],
          ];
    const found = pts.some(([px, py]) =>
      [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => isInk(px + dx, py + dy))),
    );
    if (!found) missing.push(`${s.kind} x=${s.x} y=${s.y} len=${s.len}`);
  }
  console.log(
    `sampled solid segments: ${sampled}, missing: ${missing.length}, off-paper(overflow) excluded: ${offPaper}`,
  );
  expect(missing, `描画されていない線分:\n${missing.join("\n")}`).toEqual([]);
});
