import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";

test("case01: エンジンが出した全実線の位置にインクがある", async ({ page }) => {
  await page.goto("/?fixture=case01");
  const layout = await page.evaluate(() => (window as any).__sheetLayout);
  const scale = await page.evaluate(() => (window as any).__scale);
  const sheet = page.locator("#sheet");
  const box = (await sheet.boundingBox())!;
  // 適応: case01 は B4 を横にはみ出す(列が #sheet の左端外へ伸びる)ため、
  // element screenshot だとはみ出した列がクリップされ、実際は描画済みの
  // 線分が「消えた」と誤検出される。fullPage で撮り、#sheet の右端を
  // ページ座標の原点として右端基準座標を変換する(DPR=1)。
  const png = PNG.sync.read(await page.screenshot({ fullPage: true }));

  // #sheet の右端のページX座標(= right:0 の位置)
  const rightEdge = box.x + box.width;
  const topEdge = box.y;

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
  const missing: string[] = [];
  let sampled = 0;
  for (const s of layout.segments) {
    if (s.style !== "solid") continue;
    sampled++;
    const cx =
      s.kind === "h"
        ? rightEdge - s.x - s.len / 2
        : rightEdge - s.x - scale.line / 2;
    const cy =
      s.kind === "v" ? topEdge + s.y + s.len / 2 : topEdge + s.y + scale.line / 2;
    const pts =
      s.kind === "h"
        ? [
            [cx, cy],
            [rightEdge - s.x - 2, cy],
            [rightEdge - s.x - s.len + 2, cy],
          ]
        : [
            [cx, cy],
            [cx, topEdge + s.y + 2],
            [cx, topEdge + s.y + s.len - 2],
          ];
    const found = pts.some(([px, py]) =>
      [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => isInk(px + dx, py + dy))),
    );
    if (!found) missing.push(`${s.kind} x=${s.x} y=${s.y} len=${s.len}`);
  }
  console.log(`sampled solid segments: ${sampled}, missing: ${missing.length}`);
  expect(missing, `描画されていない線分:\n${missing.join("\n")}`).toEqual([]);
});
