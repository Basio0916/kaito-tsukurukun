import { test, expect } from "@playwright/test";
import { E2E_TEST_ID, seedEditorTest } from "./fixtures";

// 模範解答モード: 生徒用 / 模範解答の切替、種類ごとの入力欄、プレビューへの印字、
// 超過・未入力の集計、保存、印刷時の文書名。

const sheet = (page: import("@playwright/test").Page) => page.locator(".editor-chrome #sheet");

test("模範解答を入力するとプレビューに乗り、集計が動き、生徒用に戻すと消え、再読み込みで残る", async ({ page }) => {
  // 再読み込みで残ることを見るので fixture(遷移のたびに seed し直す)ではなく、
  // 管理画面から新規作成して保存の実経路をそのまま観測する。
  await page.goto("/app");
  await page.getByRole("button", { name: "新規作成" }).click();
  await expect(page).toHaveURL(/\/tests\/[^/]+$/);

  // 生徒用では入力欄も帯も出ない
  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();
  await expect(page.getByTestId("answer-fields")).toHaveCount(0);
  await expect(page.getByTestId("answers-banner")).toHaveCount(0);

  // 模範解答側へ
  await page.getByRole("button", { name: "模範解答", exact: true }).click();
  await expect(page.getByTestId("answers-banner")).toBeVisible();
  await expect(page.getByTestId("answer-status")).toHaveText(/未入力 1.*超過 0/);
  await expect(page.getByTitle("模範解答が未入力")).toHaveCount(1);

  // マス目(字数 10)に入力 → 1 マス 1 文字でプレビューに出る
  await page.getByLabel("模範解答", { exact: true }).fill("春はあけぼの");
  await expect(sheet(page).getByText("春", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("の", { exact: true })).toBeVisible();
  await expect(page.getByTestId("answer-status")).toHaveText(/未入力 0.*超過 0/);
  await expect(page.getByTitle("模範解答が未入力")).toHaveCount(0);

  // 字数を 3 に縮めると超過(赤字)になり、紙面には 3 文字までしか出ない
  await page.getByLabel("字数", { exact: true }).fill("3");
  await expect(page.getByTestId("answer-status")).toHaveText(/超過 1/);
  await expect(page.locator("[data-over]")).toHaveText(/6 \/ 3字\(超過\)/);
  await expect(sheet(page).getByText("あ", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("の", { exact: true })).toHaveCount(0);

  // 記号: 解答数ぶんの 1 文字欄
  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();
  await page.getByLabel("解答欄の種類").selectOption("choice");
  await page.getByLabel("解答数").fill("2");
  await expect(page.getByLabel("模範解答 1つ目")).toBeVisible();
  await page.getByLabel("模範解答 2つ目").fill("ウ");
  await expect(sheet(page).getByText("ウ", { exact: true })).toBeVisible();

  // 端点: 始め / 終わりの 2 欄
  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();
  await page.getByLabel("解答欄の種類").selectOption("endpoints");
  await page.getByLabel("模範解答(始め)").fill("いづれ");
  await page.getByLabel("模範解答(終わり)").fill("けれ。");
  await expect(sheet(page).getByText("づ", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("。", { exact: true })).toBeVisible();

  // 自由枠: 1 つの折り返しテキスト(40 字)が枠に収まる(クリップされない)
  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();
  await page.getByLabel("解答欄の種類").selectOption("box");
  const long = "い".repeat(40);
  await page.getByLabel("模範解答", { exact: true }).fill(long);
  const free = sheet(page).getByText(long, { exact: true });
  await expect(free).toBeVisible();
  const fits = await free.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1);
  expect(fits, "自由枠の模範解答が枠の内側に収まる").toBe(true);

  // 生徒用に戻すと消える(入力は保持)
  await page.getByRole("button", { name: "生徒用", exact: true }).click();
  await expect(page.getByTestId("answers-banner")).toHaveCount(0);
  await expect(page.getByTestId("answer-fields")).toHaveCount(0);
  await expect(sheet(page).getByText("春", { exact: true })).toHaveCount(0);

  // 自動保存(500ms デバウンス)を待って再読み込み → 生徒用で開き、切り替えると残っている
  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.getByTestId("answers-banner")).toHaveCount(0);
  await page.getByRole("button", { name: "模範解答", exact: true }).click();
  await expect(sheet(page).getByText("春", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("ウ", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText(long, { exact: true })).toBeVisible();
});

test("印刷は表示中の側を出し、模範解答側では文書名に(模範解答)が付く", async ({ page }) => {
  await seedEditorTest(page);
  await page.goto(`/tests/${E2E_TEST_ID}`);
  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();
  await page.getByRole("button", { name: "模範解答", exact: true }).click();
  await page.getByLabel("模範解答", { exact: true }).fill("花");

  // 印刷ビュー(print media)に模範解答が乗り、色は黒
  await page.emulateMedia({ media: "print" });
  const printed = page.locator(".print-sheet #sheet").getByText("花", { exact: true });
  await expect(printed).toBeVisible();
  expect(await printed.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(31, 29, 26)");

  // beforeprint で文書名が「テスト名(模範解答)」になり、afterprint で戻る
  const titles = await page.evaluate(() => {
    const before = document.title;
    window.dispatchEvent(new Event("beforeprint"));
    const during = document.title;
    window.dispatchEvent(new Event("afterprint"));
    return { before, during, after: document.title };
  });
  expect(titles.during).toBe("e2eテスト(模範解答)");
  expect(titles.after).toBe(titles.before);

  // 生徒用に戻すと印刷ビューからも消え、文書名はテスト名のまま
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "生徒用", exact: true }).click();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-sheet #sheet").getByText("花", { exact: true })).toHaveCount(0);
  const during = await page.evaluate(() => {
    window.dispatchEvent(new Event("beforeprint"));
    const t = document.title;
    window.dispatchEvent(new Event("afterprint"));
    return t;
  });
  expect(during).toBe("e2eテスト");
});
