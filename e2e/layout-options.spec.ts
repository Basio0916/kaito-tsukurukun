import { test, expect, type Page } from "@playwright/test";
import { E2E_TEST_ID, seedEditorTest } from "./fixtures";

// 紙面の体裁の設定(配点の印字・下帯の種類・観点別合計・氏名欄・文字サイズ)が
// ツールバーから切り替えられ、紙面に効き、保存されて再読み込み後も残る。

// 紙面のテキストは #sheet 内に絶対配置された div として出る。印刷用の PrintSheet も
// 同じ id を持つので、画面側(.editor-chrome の中)に絞る。
const sheetTexts = (page: Page) => page.locator(".editor-chrome #sheet > div").allInnerTexts();
const countOf = (page: Page, text: string) =>
  sheetTexts(page).then((ts) => ts.filter((t) => t === text).length);

test("配点を印字するとラベルセルに点数が出る", async ({ page }) => {
  await seedEditorTest(page);
  await page.goto(`/tests/${E2E_TEST_ID}`);

  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();
  await page.getByLabel("配点(このブロック全体)").fill("7");

  // オフのうちは紙面に「7」は出ない
  expect(await sheetTexts(page)).not.toContain("7");

  await page.getByLabel("配点を印字").check();
  await expect.poll(() => sheetTexts(page)).toContain("7");
});

test("下帯を大問ごとにすると配点の分母が出る(観点ラベルは残る)", async ({ page }) => {
  await seedEditorTest(page);
  await page.goto(`/tests/${E2E_TEST_ID}`);

  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();
  await page.getByLabel("配点(このブロック全体)").fill("12");

  // 既定(列ごと)で「/12」が出るのは「計」の 1 か所だけ
  await expect.poll(() => countOf(page, "/12")).toBe(1);

  await page.getByLabel("観点欄").selectOption("sections");
  // 下帯にも分母が出て 2 か所になる
  await expect.poll(() => countOf(page, "/12")).toBe(2);
  // どの行がどの観点かが分かるよう、行ラベルはどちらのモードでも出す
  expect(await sheetTexts(page)).toContain("知・技");
  expect(await sheetTexts(page)).toContain("思・判・表");
});

test("観点別合計をオンにすると「計」の上に観点ごとの欄が積まれる", async ({ page }) => {
  await seedEditorTest(page);
  await page.goto(`/tests/${E2E_TEST_ID}`);

  await page.getByRole("button", { name: "＋ ブロックを追加" }).click();
  await page.getByLabel("配点(このブロック全体)").fill("30");
  // 「計」には全体の合計が分母として自動で出る
  await expect.poll(() => sheetTexts(page)).toContain("/30");
  await expect.poll(() => countOf(page, "知・技")).toBe(1);

  await page.getByLabel("観点別合計").check();
  // 氏名欄の下の観点ラベルに加えて、合計欄の観点名が増える
  await expect.poll(() => countOf(page, "知・技")).toBe(2);
});

test("氏名欄はフリー入力で、スペースぶんの空きが紙面に出る", async ({ page }) => {
  await seedEditorTest(page);
  await page.goto(`/tests/${E2E_TEST_ID}`);

  const boxOf = (text: string) =>
    page.locator(".editor-chrome #sheet > div", { hasText: text }).first().boundingBox();
  const before = await boxOf("三年　　組　　　号　氏名　　　　　　　　");

  // 記入スペース(全角スペース)を含む塾向けの文字列に書き換える
  await page.getByLabel("氏名欄", { exact: true }).fill("教室名　　コース　　氏名　　");
  await expect.poll(() => sheetTexts(page)).toContain("教室名　　コース　　氏名　　");

  // 文字数(スペース込み)で枠の高さが決まる = スペースが記入スペースとして効いている
  const after = await boxOf("教室名　　コース　　氏名　　");
  expect(after!.height).toBeLessThan(before!.height);
});

test("タイトル文字を大にすると帯が広がる", async ({ page }) => {
  await seedEditorTest(page);
  await page.goto(`/tests/${E2E_TEST_ID}`);

  const title = page.locator(".editor-chrome #sheet > div", { hasText: "e2eテスト" }).first();
  const before = (await title.boundingBox())!.width;

  await page.getByLabel("タイトルの文字サイズ").selectOption("l");
  await expect.poll(async () => (await title.boundingBox())!.width).toBeGreaterThan(before);
});

// 保存の実経路を見たいので、fixture(遷移のたびに localStorage を入れ直す)ではなく
// 管理画面から新規作成して、そのまま再読み込みする。
test("設定は保存され、再読み込みしても残る", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "新規作成" }).click();
  await expect(page).toHaveURL(/\/tests\/[^/]+$/);

  await page.getByLabel("配点を印字").check();
  await page.getByLabel("観点欄").selectOption("sections");
  await page.getByLabel("観点別合計").check();
  await page.getByLabel("タイトルの文字サイズ").selectOption("l");
  await page.getByLabel("氏名欄の文字サイズ").selectOption("s");
  await page.getByLabel("氏名欄", { exact: true }).fill("教室名　　コース　　氏名　　");

  // 自動保存(500ms デバウンス)を待って再読み込み
  await page.waitForTimeout(900);
  await page.reload();

  await expect(page.getByLabel("配点を印字")).toBeChecked();
  await expect(page.getByLabel("観点欄")).toHaveValue("sections");
  await expect(page.getByLabel("観点別合計")).toBeChecked();
  await expect(page.getByLabel("タイトルの文字サイズ")).toHaveValue("l");
  await expect(page.getByLabel("氏名欄の文字サイズ")).toHaveValue("s");
  await expect(page.getByLabel("氏名欄", { exact: true })).toHaveValue("教室名　　コース　　氏名　　");
  await expect.poll(() => sheetTexts(page)).toContain("教室名　　コース　　氏名　　");
});

// 観点欄の有無と下帯の種類は 1 つの選択にまとめてあるので、「なし」を選べば
// 下帯そのもの(観点ラベルを含む)が紙面から消える。
test("観点欄をなしにすると下帯が消える", async ({ page }) => {
  await seedEditorTest(page);
  await page.goto(`/tests/${E2E_TEST_ID}`);

  await expect.poll(() => sheetTexts(page)).toContain("知・技");

  await page.getByLabel("観点欄").selectOption("none");
  await expect.poll(() => sheetTexts(page)).not.toContain("知・技");
  expect(await sheetTexts(page)).not.toContain("思・判・表");
});
