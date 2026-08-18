import { test, expect } from "@playwright/test";

// 紹介ページ(/)。本文が HTML に静的に載っていること(SEO の本体)と、導線・メタ情報・
// 静的ファイル・ログイン済みの送りを確認する。

test("スクリプトを実行しなくても本文・CTA・OGP・JSON-LD が HTML に含まれる", async ({ request }) => {
  const res = await request.get("/");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/html");
  const html = await res.text();

  // 本文
  expect(html).toContain("解答用紙つくるくん");
  expect(html).toContain("国語の縦書き解答用紙");
  expect(html).toContain("無料で使ってみる");
  expect(html).toContain("サンプルPDFをダウンロード");
  expect(html).toContain("ExcelやWordで作っていた解答用紙から乗り換えられますか?");
  // 正直な注記・安心情報
  expect(html).toContain("AIは完璧ではありません");
  expect(html).toContain("サーバーに保存しません");
  expect(html).toContain("生徒の個人情報は不要");
  // 無料の約束と AI 自動作成の回数上限の予告(約束→予告の順)
  const promise = html.indexOf("解答用紙を作って印刷することは無料で、これは今後も変わりません");
  const notice = html.indexOf("無料でお使いいただける回数に上限を設ける予定です");
  expect(promise).toBeGreaterThan(-1);
  expect(notice).toBeGreaterThan(promise);
  expect(html).toContain("上限に達しても、画面での作成・保存・印刷はそのまま使えます");
  // メタ情報
  expect(html).toMatch(/<meta\s+name="description"\s+content="[^"]+"/);
  expect(html).toContain('<link rel="canonical" href="https://kaito-tsukurukun.com/"');
  expect(html).toContain('property="og:title"');
  expect(html).toContain('property="og:image" content="https://kaito-tsukurukun.com/og.png"');
  expect(html).toContain('name="twitter:card" content="summary_large_image"');
  // JSON-LD
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) =>
    JSON.parse(m[1]),
  );
  const types = blocks.map((b: { "@type": string }) => b["@type"]);
  expect(types).toContain("SoftwareApplication");
  expect(types).toContain("FAQPage");
});

test("JSON-LD の FAQ と画面の FAQ の質問が一致する", async ({ page }) => {
  await page.goto("/");
  const jsonldQuestions = await page.evaluate(() =>
    [...document.querySelectorAll('script[type="application/ld+json"]')]
      .map((s) => JSON.parse(s.textContent ?? "null"))
      .filter((b) => b && b["@type"] === "FAQPage")
      .flatMap((b) => (b.mainEntity as Array<{ name: string }>).map((q) => q.name)),
  );
  const visibleQuestions = await page.locator("details.faq summary").allTextContents();
  expect(jsonldQuestions.length).toBeGreaterThan(0);
  expect(jsonldQuestions).toEqual(visibleQuestions.map((s) => s.trim()));
});

test("robots.txt / sitemap.xml / サンプル PDF が HTML ではなく実体で返る", async ({ request }) => {
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  const robotsText = await robots.text();
  expect(robotsText).toContain("Sitemap: https://kaito-tsukurukun.com/sitemap.xml");
  expect(robotsText).toContain("Disallow: /tests/");
  expect(robotsText).toContain("Disallow: /api/");
  expect(robotsText).not.toContain("<html");

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  const xml = await sitemap.text();
  expect(xml).toContain("<urlset");
  for (const path of ["/", "/terms", "/privacy"]) {
    expect(xml).toContain(`<loc>https://kaito-tsukurukun.com${path}</loc>`);
  }

  const pdf = await request.get("/sample/kaito-tsukurukun-sample.pdf");
  expect(pdf.status()).toBe(200);
  const head = (await pdf.body()).subarray(0, 5).toString("latin1");
  expect(head).toBe("%PDF-");
});

test("CTA はアプリ(/app)へ、サンプル画像は拡大表示できる", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("縦書き解答用紙");

  const ctas = page.locator('a[data-track="lp_cta_app"]');
  expect(await ctas.count()).toBeGreaterThanOrEqual(3); // header / hero / footer(+sample)
  for (const href of await ctas.evaluateAll((els) => els.map((e) => e.getAttribute("href")))) {
    expect(href).toBe("/app");
  }
  const dl = page.locator('a[data-track="lp_sample_download"]');
  await expect(dl).toHaveAttribute("href", "/sample/kaito-tsukurukun-sample.pdf");
  await expect(dl).toHaveAttribute("download", "サンプル問題用紙.pdf");

  // サンプル画像はクリックで拡大表示(dialog)
  await page.locator("[data-zoom]").first().click();
  const dialog = page.locator("dialog#zoom-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("img")).toHaveAttribute("src", /sample-input\.png/);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // 最初の画面の CTA でアプリが開く
  await page.locator('a[data-track="lp_cta_app"][data-position="hero"]').click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "テスト一覧" })).toBeVisible();
});

test("ログイン済みのブラウザで / を開くと /app へ送られる", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "sb-supabase-auth-token",
      JSON.stringify({ access_token: "e2e-access-token", refresh_token: "r", token_type: "bearer" }),
    );
    localStorage.setItem("kaito-tsukurukun:bootstrapped", "1");
  });
  await page.goto("/");
  await expect(page).toHaveURL(/\/app$/);
});

test("未ログインなら / は紹介ページのまま", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
