import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { BOOTSTRAP_KEY } from "./fixtures";

// 大問の削除: 構成ペインの大問見出しの「×」で大問を中身ごと消せること。中身があれば件数入りの
// 確認を出し(取り消せば残る)、空の大問は確認なしで消え、選択中のブロックが消えれば選択が外れること。

const TEST_ID = "e2e-section-delete";
const block = { type: "cells", n: 5, prefix: "", suffix: "", count: 1, kanten: "thinking", low: false, reviewed: false, points: null };

async function seed(page: Page) {
  await page.addInitScript(({ id, block, bootstrapKey }) => {
    const now = new Date().toISOString();
    const doc = {
      version: 1,
      title: "大問削除のテスト",
      nameText: "三年　　組　　　号　氏名　　　　　　　　",
      sections: [
        { id: "s1", label: "一", questions: [
          { id: "a", label: "問一", children: [], block },
          { id: "b", label: "問二", children: [], block },
        ] },
        { id: "s2", label: "二", questions: [{ id: "c", label: "問三", children: [], block }] },
        { id: "s3", label: "三", questions: [] },
      ],
    };
    const config = { paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true, rubricCategories: ["知・技", "思・判・表"] };
    localStorage.setItem(`kaito-tsukurukun:test:${id}`, JSON.stringify({ id, doc, config, createdAt: now, updatedAt: now }));
    localStorage.setItem(bootstrapKey, "1");
  }, { id: TEST_ID, block, bootstrapKey: BOOTSTRAP_KEY });
}

const sectionLabels = (page: Page) => page.getByTitle("クリックで大問名を編集").allTextContents();
const removeButton = (page: Page, i: number) => page.getByTitle("大問を削除").nth(i);

test("中身のある大問は件数を確かめてから消え、取り消せば残る。空の大問は確認なしで消える", async ({ page }) => {
  await seed(page);
  await page.goto(`/tests/${TEST_ID}`);
  await expect.poll(() => sectionLabels(page)).toEqual(["一", "二", "三"]);

  // 取り消し → 残る
  let message = "";
  page.once("dialog", (d) => { message = d.message(); void d.dismiss(); });
  await removeButton(page, 0).click();
  expect(message).toBe("大問一を削除します。中のブロック 2 個も一緒に消えます。");
  await expect.poll(() => sectionLabels(page)).toEqual(["一", "二", "三"]);

  // 承認 → 中身ごと消え、紙面からも消える(残りのラベルは振り直さない)
  page.once("dialog", (d) => void d.accept());
  await removeButton(page, 0).click();
  await expect.poll(() => sectionLabels(page)).toEqual(["二", "三"]);
  await expect(page.locator("#sheet").getByText("問一", { exact: true })).toHaveCount(0);

  // 空の大問は確認を出さない
  let asked = false;
  page.on("dialog", (d) => { asked = true; void d.dismiss(); });
  await removeButton(page, 1).click();
  await expect.poll(() => sectionLabels(page)).toEqual(["二"]);
  expect(asked).toBe(false);
});

test("選択中のブロックを含む大問を消すと、詳細ペインは未選択に戻る", async ({ page }) => {
  await seed(page);
  await page.goto(`/tests/${TEST_ID}`);
  await page.getByText("問三", { exact: true }).first().click();
  await expect(page.getByText("紙面または左の一覧からブロックを選ぶと、ここで編集できます。")).toHaveCount(0);

  page.once("dialog", (d) => void d.accept());
  await removeButton(page, 1).click();
  await expect.poll(() => sectionLabels(page)).toEqual(["一", "三"]);
  await expect(page.getByText("紙面または左の一覧からブロックを選ぶと、ここで編集できます。")).toBeVisible();
});
