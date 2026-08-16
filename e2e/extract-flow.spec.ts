import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { E2E_TEST_ID, seedEditorTest } from "./fixtures";

// 決定的・キー不要のエディタ統合検証。/api/extract を page.route でインターセプトし
// eval/case01/extraction.json を { extraction: ... } に包んで返す。ルート登録は goto より
// 先に行うため、Vite dev ミドルウェアより先にヒットする(実APIキーは不要)。
const extractionUrl = new URL("../eval/case01/extraction.json", import.meta.url);
const extraction = JSON.parse(readFileSync(fileURLToPath(extractionUrl), "utf-8"));

// 最小バイトのPDFヘッダ(file chooser にセットするダミー)。中身は route が無視する。
const dummyPdf = { name: "dummy.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n") };

test("PDFアップロード→自動入力: confirm承認で抽出結果がエディタに反映される", async ({ page }) => {
  let hits = 0;
  await page.route("**/api/extract", async (route) => {
    hits++;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ extraction }),
    });
  });
  // confirm を承認する
  page.on("dialog", (d) => d.accept());

  await seedEditorTest(page);
  await page.goto(`/tests/${E2E_TEST_ID}`);

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "PDFから自動作成" }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(dummyPdf);

  // ツリーに大問一〜六が現れる(importExtraction 反映)
  await expect(page.getByText("大問一", { exact: false })).toBeVisible();
  await expect(page.getByText("大問六", { exact: false })).toBeVisible();

  // 低confidence(⑨, conf=0.7)の要確認赤枠が紙面に描画されている(SheetView の低信頼アウトライン)。
  // ⑨ は問ラベルと観点欄射影で複数出るため、赤アウトライン(#c43c3c=rgb(196,60,60))を
  // 持つ ⑨ 要素が1つ以上あることを検証する。
  const redCount = await page
    .locator("#sheet div", { hasText: /^⑨$/ })
    .evaluateAll((els) =>
      els.filter((el) => getComputedStyle(el).outlineColor === "rgb(196, 60, 60)").length,
    );
  expect(redCount).toBeGreaterThan(0);

  expect(hits).toBe(1);
});

test("キャンセル経路: confirm拒否ではリクエストが飛ばない", async ({ page }) => {
  let hits = 0;
  await page.route("**/api/extract", async (route) => {
    hits++;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ extraction }),
    });
  });
  // confirm を拒否する
  page.on("dialog", (d) => d.dismiss());

  await seedEditorTest(page);
  await page.goto(`/tests/${E2E_TEST_ID}`);

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "PDFから自動作成" }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(dummyPdf);

  // confirm 拒否のため送信されず、抽出結果は反映されない(投入した空テストのまま)
  await expect(page.getByText("大問六", { exact: false })).toHaveCount(0);
  // 少し待ってもリクエストは飛ばない
  await page.waitForTimeout(300);
  expect(hits).toBe(0);
});
