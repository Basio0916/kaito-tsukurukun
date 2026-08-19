import { test, expect } from "@playwright/test";
import { BOOTSTRAP_KEY, LEGACY_SAMPLE_TITLE, seedLegacySample } from "./fixtures";

// Playwright は各テストで新しいコンテキストを使うため localStorage は空から始まる。
// 初回起動の挙動(0 件スタート / 旧データ移行)はそのまま観測できる。

test("初回起動はテスト 0 件で始まる", async ({ page }) => {
  await page.goto("/app");

  await expect(page.getByRole("heading", { name: "テスト一覧" })).toBeVisible();
  await expect(page.getByText("テストがありません", { exact: false })).toBeVisible();
  // 保存先の案内が常時見える
  await expect(page.getByText("このブラウザに保存されています", { exact: false })).toBeVisible();
});

test("旧バージョンの保存データがあればそれを引き継ぐ", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "kaito-tsukurukun:doc",
      JSON.stringify({
        version: 1,
        title: "旧データのテスト",
        gradeLabel: "二年",
        sections: [{ id: "s1", label: "一", questions: [] }],
      }),
    );
  });

  await page.goto("/app");

  await expect(page.getByText("旧データのテスト")).toBeVisible();
  await expect(page.getByText("二年")).toBeVisible();
  await expect(page.locator("li")).toHaveCount(1);
});

test("新規作成でエディタが開き、一覧に戻ると先頭に出る", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "新規作成" }).click();

  // エディタ(/tests/:id)へ遷移する
  await expect(page).toHaveURL(/\/tests\/[^/]+$/);
  await expect(page.getByRole("button", { name: "PDFから自動作成" })).toBeVisible();

  await page.getByRole("button", { name: "テスト一覧へ戻る" }).click();

  const titles = page.locator("li >> css=div").first();
  await expect(titles).toContainText("無題のテスト");
});

test("未ログインで自分で作れるのは1件まで", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "新規作成" }).click();
  await expect(page).toHaveURL(/\/tests\/[^/]+$/);

  await page.getByRole("button", { name: "テスト一覧へ戻る" }).click();
  // 2 件目はアカウント作成の案内になる
  await page.getByRole("button", { name: "新規作成" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText("保存できるテストは1件まで", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "アカウントを作る" }).first()).toBeVisible();

  // 複製も同じ扱い
  await page.getByRole("button", { name: "複製" }).first().click();
  await expect(page.getByText("無題のテスト(コピー)")).toHaveCount(0);
});

test("以前シードされたサンプルは上限の数に入らない", async ({ page }) => {
  await seedLegacySample(page);
  await page.goto("/app");
  await expect(page.getByText(LEGACY_SAMPLE_TITLE)).toHaveCount(1);

  // サンプルがある状態でも 1 件目は作れる
  await page.getByRole("button", { name: "新規作成" }).click();
  await expect(page).toHaveURL(/\/tests\/[^/]+$/);
});

test("複製すると(コピー)が増え、元は残る", async ({ page }) => {
  // 未ログインで複製できるのは、上限の対象外であるサンプルを持つ場合だけ。
  await seedLegacySample(page);
  await page.goto("/app");

  await page.getByRole("button", { name: "複製" }).first().click();

  await expect(page.getByText(`${LEGACY_SAMPLE_TITLE}(コピー)`)).toHaveCount(1);
  await expect(page.getByText(LEGACY_SAMPLE_TITLE, { exact: true })).toHaveCount(1);
});

test("削除は確認を求め、承認すると消えて再読み込みでも復活しない", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "新規作成" }).click();
  await page.getByRole("button", { name: "テスト一覧へ戻る" }).click();

  // まず取り消す(残る)
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("button", { name: "削除" }).first().click();
  await expect(page.getByText("無題のテスト")).toHaveCount(1);

  // 次は承認する(消える)
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "削除" }).first().click();
  await expect(page.getByText("無題のテスト")).toHaveCount(0);

  await page.reload();
  await expect(page.getByText("無題のテスト")).toHaveCount(0);
  await expect(page.getByText("テストがありません", { exact: false })).toBeVisible();
});

test("紙面設定はテストごとに保存され、再読み込みで復元される", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "新規作成" }).click();
  await expect(page).toHaveURL(/\/tests\/[^/]+$/);

  await page.getByLabel("用紙").selectOption("A3");
  await page.getByLabel("マス").selectOption("8");
  // 自動保存(500ms デバウンス)を待つ
  await page.waitForTimeout(900);

  await page.reload();

  await expect(page.getByLabel("用紙")).toHaveValue("A3");
  await expect(page.getByLabel("マス")).toHaveValue("8");
});

test("存在しないテストの URL は管理画面へ戻され、その旨が出る", async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, "1"), BOOTSTRAP_KEY);

  await page.goto("/tests/does-not-exist");

  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText("見つかりませんでした", { exact: false })).toBeVisible();
});
