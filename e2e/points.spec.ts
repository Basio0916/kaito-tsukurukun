import { test, expect } from "@playwright/test";
import { E2E_TEST_ID, seedEditorTest } from "./fixtures";

// 配点: 入力すると大問の小計とペイン末尾の合計・未入力数が動き、保存されて再読み込み後も残る。

// 再読み込みで残ることを見たいので、こちらは fixture(addInitScript で毎回 seed し直す)
// ではなく管理画面から新規作成して、保存の実経路をそのまま観測する。
test("配点を入力すると小計・合計・未入力数が動き、再読み込みでも残る", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "新規作成" }).click();
  await expect(page).toHaveURL(/\/tests\/[^/]+$/);

  // 空のテストなので最初は 0 点・未入力 0
  await expect(page.getByText("合計 0")).toBeVisible();
  await expect(page.getByText("未入力 0")).toBeVisible();

  // ブロックを 1 つ追加すると配点未入力が 1 件になる(追加したブロックは自動選択される)
  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();
  await expect(page.getByText("未入力 1")).toBeVisible();
  await expect(page.getByText("小計 0")).toBeVisible();

  // 配点を入れる → 小計・合計が動き、未入力が減る
  await page.getByLabel("配点(このブロック全体)").fill("5");
  await expect(page.getByText("小計 5")).toBeVisible();
  await expect(page.getByText("合計 5")).toBeVisible();
  await expect(page.getByText("未入力 0")).toBeVisible();

  // 自動保存(500ms デバウンス)を待って再読み込み
  await page.waitForTimeout(900);
  await page.reload();

  await expect(page.getByText("小計 5")).toBeVisible();
  await expect(page.getByText("合計 5")).toBeVisible();
  await expect(page.getByText("未入力 0")).toBeVisible();

  // ブロックを選び直すと入力欄にも残っている
  await page.getByText("マス目 10").first().click();
  await expect(page.getByLabel("配点(このブロック全体)")).toHaveValue("5");
});

test("配点を空欄にすると未設定に戻る", async ({ page }) => {
  await seedEditorTest(page);
  await page.goto(`/tests/${E2E_TEST_ID}`);

  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();
  const points = page.getByLabel("配点(このブロック全体)");
  await points.fill("3");
  await expect(page.getByText("合計 3")).toBeVisible();

  await points.fill("");
  await expect(page.getByText("合計 0")).toBeVisible();
  await expect(page.getByText("未入力 1")).toBeVisible();
});
