import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { E2E_TEST_ID, LEGACY_SAMPLE_TITLE, seedEditorTest, seedLegacySample } from "./fixtures";

// note で公開しているサンプル問題用紙(=試用と判定される)と、それ以外のPDF。
const SAMPLE_PDF_PATH = fileURLToPath(new URL("../eval/smoke/サンプル問題用紙.pdf", import.meta.url));
const OTHER_PDF_PATH = fileURLToPath(new URL("../eval/smoke/sample-question.pdf", import.meta.url));

// PDFから自動作成の応答(内容は問わない。ここで見たいのは発火条件だけ)。
const extraction = JSON.parse(
  readFileSync(fileURLToPath(new URL("../eval/case01/extraction.json", import.meta.url)), "utf-8"),
);

// Supabase への insert は REST(PostgREST)で /rest/v1/feedback に POST される。
// 実際のプロジェクトを使わず、route で受けて中身を検証する。
const REST = "**/rest/v1/feedback*";

// dev では VITE_SUPABASE_URL が未設定でクライアントが作られないため、
// 送信経路の検証用にダミーの設定を注入する(値は route が握るので何でもよい)。
async function stubSupabase(page: Page, opts: { fail?: boolean } = {}) {
  const sent: Array<Record<string, unknown>> = [];
  await page.route(REST, async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown> | Record<string, unknown>[];
    (Array.isArray(body) ? body : [body]).forEach((r) => sent.push(r));
    if (opts.fail) {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) });
      return;
    }
    await route.fulfill({ status: 201, contentType: "application/json", body: "[]" });
  });
  return sent;
}

// 印刷ダイアログは e2e で開けないため、window の afterprint を直接発火して
// 「印刷が終わった直後」を再現する(App はこのイベントを単一の起点にしている)。
// エディタの読み込み完了(ツールバーが出る)を待ってから撃つ: 実際の印刷も
// 読み込み後にしか起きず、App も読み込み中の afterprint は無視する。
// 自動保存(500ms デバウンス)の完了を待つ。ツールバーの「保存済み」は初期値でもあり
// 待機条件にならないため、保存された中身が変わったことで判定する。
const waitSaved = async (page: Page, contains: string) => {
  await expect
    .poll(
      () =>
        page.evaluate(
          (needle) =>
            Object.keys(localStorage)
              .filter((k) => k.startsWith("kaito-tsukurukun:test:"))
              .some((k) => (localStorage.getItem(k) ?? "").includes(needle)),
          contains,
        ),
      { timeout: 5000 },
    )
    .toBe(true);
};

// 逆向き: 指定の文字列が保存済みデータから消えるまで待つ(上書き系の確認用)。
const waitSavedGone = async (page: Page, needle: string) => {
  await expect
    .poll(
      () =>
        page.evaluate(
          (n) =>
            Object.keys(localStorage)
              .filter((k) => k.startsWith("kaito-tsukurukun:test:"))
              .some((k) => (localStorage.getItem(k) ?? "").includes(n)),
          needle,
        ),
      { timeout: 5000 },
    )
    .toBe(false);
};

const firePrintDone = async (page: Page) => {
  await expect(page.getByRole("button", { name: "印刷" })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
};

test.describe("サンプル試用ではアンケートを出さない", () => {
  // サンプルのシードは廃止したが、以前シードされた人の手元には 1 件残っている。
  // その 1 件の扱いは変えないので、シード済みブラウザを再現して確かめる。
  test("以前シードされたサンプルを、編集せず印刷しただけでは出ない", async ({ page }) => {
    await seedLegacySample(page);
    await page.goto("/app");
    await page.getByText(LEGACY_SAMPLE_TITLE).click();

    await firePrintDone(page);
    await expect(page.getByRole("dialog", { name: "ご意見" })).toBeHidden();
  });

  test("サンプルを編集してから印刷すれば出る(書き換えて使う人は本番利用)", async ({ page }) => {
    await seedLegacySample(page);
    await page.goto("/app");
    await page.getByText(LEGACY_SAMPLE_TITLE).click();
    await expect(page.getByRole("button", { name: "印刷" })).toBeVisible();

    // タイトルを書き換える = 自分の解答用紙にした
    await page.getByRole("textbox").first().fill("前期期末テスト(三年国語)");
    await waitSaved(page, "前期期末テスト");

    await firePrintDone(page);
    await expect(page.getByRole("dialog", { name: "ご意見" })).toBeVisible();
  });

  test("noteのサンプルPDFから作ったテストでは出ない", async ({ page }) => {
    await page.route("**/api/extract", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ extraction }),
      }),
    );
    page.on("dialog", (d) => d.accept());

    await page.goto("/app");
    await page.getByRole("button", { name: "新規作成" }).click();
    await expect(page.getByRole("button", { name: "PDFから自動作成" })).toBeVisible();

    const chooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "PDFから自動作成" }).click();
    (await chooserPromise).setFiles(SAMPLE_PDF_PATH);

    // 抽出結果が入り、サンプルPDF由来として記録されるまで待つ
    await expect(page.getByText("大問一", { exact: false })).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() =>
          JSON.parse(localStorage.getItem("kaito-tsukurukun:samplePdfTests") ?? "[]").length,
        ),
      )
      .toBeGreaterThan(0);

    await firePrintDone(page);
    await expect(page.getByRole("dialog", { name: "ご意見" })).toBeHidden();
  });

  test("自分のPDFから作ったテストでは出る", async ({ page }) => {
    await page.route("**/api/extract", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ extraction }),
      }),
    );
    page.on("dialog", (d) => d.accept());

    await page.goto("/app");
    await page.getByRole("button", { name: "新規作成" }).click();
    await expect(page.getByRole("button", { name: "PDFから自動作成" })).toBeVisible();

    const chooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "PDFから自動作成" }).click();
    (await chooserPromise).setFiles(OTHER_PDF_PATH);

    await expect(page.getByText("大問一", { exact: false })).toBeVisible();
    await waitSavedGone(page, "無題のテスト");
    // 自分のPDFはサンプルとして記録されない
    expect(
      await page.evaluate(() => localStorage.getItem("kaito-tsukurukun:samplePdfTests")),
    ).toBeNull();

    await firePrintDone(page);
    await expect(page.getByRole("dialog", { name: "ご意見" })).toBeVisible();
  });
});

test.describe("印刷後のフィードバックカード", () => {
  test("初回の印刷後に出て、同じテストの再印刷では出ない", async ({ page }) => {
    // 再読み込みを挟むため、addInitScript で毎回入れ直される固定フィクスチャではなく
    // 実際に作ったテストを使う(記録が残ることまで見る)。サンプルは対象外なので
    // 自分で 1 件作ってから印刷する。
    await page.goto("/app");
    await page.getByRole("button", { name: "新規作成" }).click();

    await firePrintDone(page);
    const card = page.getByRole("dialog", { name: "ご意見" });
    await expect(card).toBeVisible();

    await card.getByRole("button", { name: "閉じる", exact: true }).click();
    await expect(card).toBeHidden();

    // 2 回目は出ない
    await firePrintDone(page);
    await expect(card).toBeHidden();

    // 開き直しても出ない(記録がテストに残っている)
    await page.reload();
    await firePrintDone(page);
    await expect(page.getByRole("dialog", { name: "ご意見" })).toBeHidden();
  });

  test("別のテストを印刷しても 2 回目は出ない", async ({ page }) => {
    // 2 件目が要るので、上限の対象外である以前シードされたサンプルを使う。
    await seedLegacySample(page);
    await page.goto("/app");
    // 自分で作ったテストを印刷 → カードを閉じる
    await page.getByRole("button", { name: "新規作成" }).click();
    await firePrintDone(page);
    await page
      .getByRole("dialog", { name: "ご意見" })
      .getByRole("button", { name: "閉じる", exact: true })
      .click();

    // 別のテスト(サンプルを編集して自分のものにしたもの)でも出ない
    await page.getByRole("button", { name: "テスト一覧へ戻る" }).click();
    await page.getByText(LEGACY_SAMPLE_TITLE).click();
    await page.getByRole("textbox").first().fill("前期期末テスト(三年国語)");
    await waitSaved(page, "前期期末テスト");
    await firePrintDone(page);
    await expect(page.getByRole("dialog", { name: "ご意見" })).toBeHidden();
  });
});

test.describe("フィードバックの送信", () => {
  test("全欄が空だと送信できず、1 欄入力すれば送信できる", async ({ page }) => {
    const sent = await stubSupabase(page);
    await seedEditorTest(page);
    await page.goto(`/tests/${E2E_TEST_ID}`);

    await page.getByRole("button", { name: "ご意見" }).click();
    const card = page.getByRole("dialog", { name: "ご意見" });
    const submit = card.getByRole("button", { name: "送信" });

    await expect(submit).toBeDisabled();

    // 未ログインでは連絡の同意そのものを出さない(アカウントの話を挟まない)
    await expect(card.getByRole("checkbox")).toHaveCount(0);

    await card.getByLabel("定期テストや普段の国語の仕事で", { exact: false }).fill("採点後の集計が嫌です");
    await expect(submit).toBeEnabled();
    await submit.click();

    await expect(card.getByText("ありがとうございました")).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0].pain).toBe("採点後の集計が嫌です");
    expect(sent[0].usability).toBeNull();
    expect(sent[0].usage_kind).toBeNull();
    expect(sent[0].minutes_usual).toBeNull();
    expect(sent[0].minutes_now).toBeNull();
    expect(sent[0].contact_ok).toBe(false);
    expect(sent[0].user_id).toBeNull();
    expect(sent[0].trigger).toBe("manual");
  });

  test("選択式だけで送信でき、本番利用と普段/今回の時間が別々に保存される", async ({ page }) => {
    const sent = await stubSupabase(page);
    await seedEditorTest(page);
    await page.goto(`/tests/${E2E_TEST_ID}`);

    await page.getByRole("button", { name: "ご意見" }).click();
    const card = page.getByRole("dialog", { name: "ご意見" });

    // 同じ「5分以下」が複数の設問にあるため、設問(group)で絞り込む
    const usage = card.getByRole("group", { name: "今回は実際の定期テストで使いましたか?" });
    const usual = card.getByRole("group", { name: "普段、解答用紙を作るのにどのくらいかかりますか?" });
    const now = card.getByRole("group", { name: "今回、つくるくんではどのくらいかかりましたか?" });

    await usage.getByRole("button", { name: "実際のテストで使った" }).click();
    await usual.getByRole("button", { name: "1時間以上" }).click();
    await now.getByRole("button", { name: "5分以下" }).click();

    const submit = card.getByRole("button", { name: "送信" });
    await expect(submit).toBeEnabled();
    await submit.click();

    await expect(card.getByText("ありがとうございました")).toBeVisible();
    expect(sent[0].usage_kind).toBe("real");
    expect(sent[0].minutes_usual).toBe("gt60");
    expect(sent[0].minutes_now).toBe("lte5");
    expect(sent[0].usability).toBeNull();
    expect(sent[0].pain).toBeNull();
    expect(sent[0].contact_ok).toBe(false);
  });

  test("選んだ選択肢をもう一度押すと解除できる", async ({ page }) => {
    await stubSupabase(page);
    await seedEditorTest(page);
    await page.goto(`/tests/${E2E_TEST_ID}`);

    await page.getByRole("button", { name: "ご意見" }).click();
    const card = page.getByRole("dialog", { name: "ご意見" });
    const chip = card
      .getByRole("group", { name: "今回は実際の定期テストで使いましたか?" })
      .getByRole("button", { name: "実際のテストで使った" });

    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(card.getByRole("button", { name: "送信" })).toBeEnabled();

    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await expect(card.getByRole("button", { name: "送信" })).toBeDisabled();
  });

  test("送信に失敗しても入力は残り、再送できる", async ({ page }) => {
    const sent = await stubSupabase(page, { fail: true });
    await seedEditorTest(page);
    await page.goto(`/tests/${E2E_TEST_ID}`);

    await page.getByRole("button", { name: "ご意見" }).click();
    const card = page.getByRole("dialog", { name: "ご意見" });
    const input = card.getByLabel("つくるくんで使いにくかったところ", { exact: false });
    await input.fill("一覧の並べ替えがほしい");
    await card.getByRole("button", { name: "送信" }).click();

    await expect(card.getByText("送信できませんでした", { exact: false })).toBeVisible();
    await expect(input).toHaveValue("一覧の並べ替えがほしい");

    // 再送(今度は成功させる)
    await page.unroute(REST);
    await page.route(REST, (route) =>
      route.fulfill({ status: 201, contentType: "application/json", body: "[]" }),
    );
    await card.getByRole("button", { name: "再送する" }).click();
    await expect(card.getByText("ありがとうございました")).toBeVisible();
    expect(sent.length).toBeGreaterThanOrEqual(1);
  });

  test("印刷後のカードからの送信は経路が after_print で、送信元テストが付く", async ({ page }) => {
    const sent = await stubSupabase(page);
    await seedEditorTest(page);
    await page.goto(`/tests/${E2E_TEST_ID}`);

    await firePrintDone(page);
    const card = page.getByRole("dialog", { name: "ご意見" });
    // 送信せず閉じても解答用紙に影響しない旨が見える
    await expect(card.getByText("送信せず閉じても", { exact: false })).toBeVisible();
    await card.getByLabel("つくるくんで使いにくかったところ", { exact: false }).fill("特になし");
    await card.getByRole("button", { name: "送信" }).click();

    await expect(card.getByText("ありがとうございました")).toBeVisible();
    expect(sent[0].trigger).toBe("after_print");
    // 固定 id は UUID ではないので null に落ちる(uuid 列を壊さない)
    expect(sent[0].test_id).toBeNull();
  });
});
