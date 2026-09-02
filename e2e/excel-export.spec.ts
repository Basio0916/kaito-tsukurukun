import { test, expect } from "@playwright/test";
import ExcelJS from "exceljs";
import { seedEditorTest } from "./fixtures";

// Excel 出力: ツールバーの「Excel」で .xlsx がダウンロードされ、中身が Excel で読める
// 形(結合セル・罫線・印刷設定)になっていること。模範解答側はファイル名で見分けられること。

test("Excel ボタンで xlsx がダウンロードされ、模範解答側はファイル名に印が付く", async ({ page }) => {
  await seedEditorTest(page);
  await page.goto("/tests/e2e-fixed-id");
  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();

  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Excel", exact: true }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe("e2eテスト.xlsx");

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile((await download.path())!);
  const ws = wb.worksheets[0];
  expect(ws.model.merges.length).toBeGreaterThan(0);
  expect(ws.pageSetup.paperSize).toBe(12); // B4
  expect(ws.pageSetup.orientation).toBe("landscape");
  let borders = 0;
  ws.eachRow((row) => row.eachCell({ includeEmpty: true }, (cell) => {
    if (cell.border?.bottom?.style || cell.border?.right?.style) borders++;
  }));
  expect(borders).toBeGreaterThan(10);
  await expect(page.getByTestId("xlsx-error")).toHaveCount(0);

  // 模範解答側
  await page.getByRole("button", { name: "模範解答", exact: true }).click();
  const waiting2 = page.waitForEvent("download");
  await page.getByRole("button", { name: "Excel", exact: true }).click();
  expect((await waiting2).suggestedFilename()).toBe("e2eテスト(模範解答).xlsx");
});
