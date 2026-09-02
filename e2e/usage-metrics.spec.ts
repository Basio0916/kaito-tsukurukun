import { test, expect, type Page } from "@playwright/test";

// Supabase への insert は REST(PostgREST)で /rest/v1/usage_events に POST される。
// 実際のプロジェクトを使わず、route で受けて中身を検証する(feedback.spec と同じ流儀)。
const REST = "**/rest/v1/usage_events*";

interface UsageRow {
  anon_id: string;
  user_id: string | null;
  event: string;
  test_id: string | null;
  props: Record<string, unknown>;
  app_version: string | null;
}

async function captureUsage(page: Page, opts: { fail?: boolean } = {}) {
  const sent: UsageRow[] = [];
  await page.route(REST, async (route) => {
    const body = route.request().postDataJSON() as UsageRow | UsageRow[];
    (Array.isArray(body) ? body : [body]).forEach((r) => sent.push(r));
    if (opts.fail) {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ message: "boom" }),
      });
      return;
    }
    await route.fulfill({ status: 201, contentType: "application/json", body: "[]" });
  });
  return sent;
}

// 印刷ダイアログは e2e で開けないため、window の beforeprint を直接発火して
// 「印刷を始めた瞬間」を再現する(App はこのイベントを単一の計測点にしている)。
const firePrint = async (page: Page) => {
  await expect(page.getByRole("button", { name: "印刷" })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
};

const eventsOf = (sent: UsageRow[], name: string) => sent.filter((r) => r.event === name);

test("作成 → 開く → 印刷 が同じテスト・同じ主体として記録される", async ({ page }) => {
  const sent = await captureUsage(page);

  await page.goto("/app");
  // アプリを開いた時点で 1 件(継続率の土台)
  await expect.poll(() => eventsOf(sent, "app_opened").length).toBe(1);

  await page.getByRole("button", { name: "新規作成" }).click();
  await expect(page).toHaveURL(/\/tests\/[^/]+$/);

  await firePrint(page);
  await expect.poll(() => eventsOf(sent, "print").length).toBe(1);

  const created = eventsOf(sent, "test_created");
  const opened = eventsOf(sent, "test_opened");
  const printed = eventsOf(sent, "print");
  expect(created).toHaveLength(1);
  expect(opened).toHaveLength(1);

  // 作成 → 開く → 印刷 が同じテストの出来事として繋がる(印刷到達率が出せる)
  const testId = created[0].test_id;
  expect(testId).toMatch(/^[0-9a-f-]{36}$/i);
  expect(opened[0].test_id).toBe(testId);
  expect(printed[0].test_id).toBe(testId);

  // 主体は同じブラウザなら 1 つ(未ログインなのでアカウントは付かない)
  const anonIds = new Set(sent.map((r) => r.anon_id));
  expect(anonIds.size).toBe(1);
  expect([...anonIds][0]).toMatch(/^[0-9a-f-]{36}$/i);
  expect(sent.every((r) => r.user_id === null)).toBe(true);

  // 作成の内訳(空から作ったのか、サンプルか)
  expect(created[0].props).toEqual({ source: "blank" });
});

test("印刷の記録は紙面の設定と規模だけで、入力した文章を含まない", async ({ page }) => {
  const sent = await captureUsage(page);

  await page.goto("/app");
  await page.getByRole("button", { name: "新規作成" }).click();
  await expect(page.getByRole("button", { name: "印刷" })).toBeVisible();

  // タイトルに特徴的な文字列を入れてから印刷する
  const secret = "二学期期末考査(三年二組)";
  await page.getByRole("textbox").first().fill(secret);

  await firePrint(page);
  await expect.poll(() => eventsOf(sent, "print").length).toBe(1);

  const props = eventsOf(sent, "print")[0].props;
  // 許可した項目だけが入る
  expect(Object.keys(props).sort()).toEqual(
    [
      "blocks",
      "cell_mm",
      "columns",
      "overflow",
      "paper_size",
      "rubric_count",
      "rubric_on",
      "sections",
      "show_points",
      "rubric_band",
      "kanten_totals",
      "title_size",
      "name_size",
      "answers",
    ].sort(),
  );
  expect(props.paper_size).toBe("B4");
  expect(props.cell_mm).toBe(10);
  expect(props.rubric_on).toBe(true);
  expect(props.rubric_band).toBe("columns");
  expect(props.show_points).toBe(false);

  // 送信した全イベントのどこにもタイトルの文字列が出てこない
  expect(JSON.stringify(sent)).not.toContain(secret);
  expect(JSON.stringify(sent)).not.toContain("考査");
});

test("記録に失敗しても印刷の流れは止まらない", async ({ page }) => {
  const sent = await captureUsage(page, { fail: true });

  await page.goto("/app");
  await page.getByRole("button", { name: "新規作成" }).click();
  await expect(page.getByRole("button", { name: "印刷" })).toBeVisible();

  await firePrint(page);
  await expect.poll(() => eventsOf(sent, "print").length).toBe(1);

  // 記録は 500 で失敗しているが、エラーは出ず、印刷後の流れ(アンケート)は通常どおり進む
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.getByRole("dialog", { name: "ご意見" })).toBeVisible();
  // 編集も続けられる
  await page.getByRole("textbox").first().fill("続きの編集");
  await expect(page.getByRole("textbox").first()).toHaveValue("続きの編集");
});
