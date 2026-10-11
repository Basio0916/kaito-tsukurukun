import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PNG } from "pngjs";
import { PDFDocument } from "pdf-lib";
import { importExtraction } from "../src/model/importExtraction";
import { layoutSheet } from "../src/engine/layout";
import { printScale } from "../src/engine/scale";
import { PAPERS } from "../src/model/types";
import type { LayoutConfig } from "../src/model/types";
import case01 from "../eval/case01/extraction.json" with { type: "json" };
import { BOOTSTRAP_KEY, seedEditorTest } from "./fixtures";
import { findUndrawnSegments } from "./inkSampler";

// PDF 出力: ツールバーの「PDF」で、印刷ダイアログを開かずに .pdf がダウンロードされ、
// 用紙の実寸の 1 ページで、エンジンの全実線が描かれていること。模範解答側はファイル名で見分けられること。

const TEST_ID = "e2e-pdf-export";
const config: LayoutConfig = {
  paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true, rubricCategories: ["知・技", "思・判・表"],
};

test("PDF ボタンで実寸 1 ページの PDF がダウンロードされ、全実線が描かれ、模範解答側はファイル名に印が付く", async ({ page }) => {
  const doc = importExtraction(case01 as never);
  await page.addInitScript(({ id, doc, config, bootstrapKey }) => {
    const now = new Date().toISOString();
    localStorage.setItem(`kaito-tsukurukun:test:${id}`, JSON.stringify({ id, doc, config, createdAt: now, updatedAt: now }));
    localStorage.setItem(bootstrapKey, "1");
  }, { id: TEST_ID, doc, config, bootstrapKey: BOOTSTRAP_KEY });
  await page.goto(`/tests/${TEST_ID}`);
  // 印刷ダイアログを開かないこと(印刷のイベントは beforeprint で拾っている)。
  await page.evaluate(() => window.addEventListener("beforeprint", () => ((window as unknown as { __printed: boolean }).__printed = true)));

  const started = Date.now();
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  const download = await waiting;
  console.log(`PDF 生成(フォントの初回取得込み): ${Date.now() - started}ms`);
  expect(download.suggestedFilename()).toBe(`${doc.title}.pdf`);
  expect(await page.evaluate(() => (window as unknown as { __printed?: boolean }).__printed ?? false)).toBe(false);
  await expect(page.getByTestId("pdf-error")).toHaveCount(0);

  const pdfPath = (await download.path())!;
  const pdf = await PDFDocument.load(fs.readFileSync(pdfPath));
  expect(pdf.getPageCount()).toBe(1);
  const paper = PAPERS[config.paperSize];
  const size = pdf.getPage(0).getSize();
  expect(size.width).toBeCloseTo((paper.w * 72) / 25.4, 2);
  expect(size.height).toBeCloseTo((paper.h * 72) / 25.4, 2);

  // 全実線のインク照合(print-ink-check と同じ照合)。
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tsukurukun-pdf-"));
  const pngPath = path.join(tmp, "sheet.png");
  execFileSync("sips", ["-s", "format", "png", pdfPath, "--out", pngPath]);
  const raster = PNG.sync.read(fs.readFileSync(pngPath));
  const scale = printScale(config.cellSizeMm);
  const { sampled, missing } = findUndrawnSegments(raster, layoutSheet(doc, config, scale), scale, paper);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`PDF sampled solid segments: ${sampled}, missing: ${missing.length}`);
  expect(sampled).toBeGreaterThan(100);
  expect(missing, `PDF で描画されていない線分:\n${missing.join("\n")}`).toEqual([]);

  // 模範解答側(2 回目はフォントを取り直さない)
  await page.getByRole("button", { name: "模範解答", exact: true }).click();
  const started2 = Date.now();
  const waiting2 = page.waitForEvent("download");
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  expect((await waiting2).suggestedFilename()).toBe(`${doc.title}(模範解答).pdf`);
  console.log(`PDF 生成(2 回目): ${Date.now() - started2}ms`);
});

test("フォントを取得できないときは失敗を表示し、他の操作は使え、次に押せばやり直せる", async ({ page }) => {
  await seedEditorTest(page);
  await page.goto("/tests/e2e-fixed-id");
  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();

  // 学校のネットワークで大きいファイルが遮断された状況を再現する。
  await page.route("**/fonts/**", (route) => route.abort());
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  await expect(page.getByTestId("pdf-error")).toBeVisible();
  await expect(page.getByRole("button", { name: "PDF", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Excel", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "印刷", exact: true })).toBeEnabled();

  // 遮断が解ければ、同じ画面のまま押し直して保存できる(失敗した取得は覚えない)。
  await page.unroute("**/fonts/**");
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  expect((await waiting).suggestedFilename()).toBe("e2eテスト.pdf");
  await expect(page.getByTestId("pdf-error")).toHaveCount(0);
});
