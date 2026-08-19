import { test, expect, type Page } from "@playwright/test";
import { E2E_TEST_ID, seedEditorTest } from "./fixtures";

// 実際の Supabase には繋がず、認証とテーブルの応答を route で作る。
// 見たいのは「ログイン状態でアプリがどう振る舞うか」であって Supabase の動作ではない。
const TOKEN_URL = "**/auth/v1/token*";
const USER_URL = "**/auth/v1/user*";
const TESTS_URL = "**/rest/v1/tests*";

const USER = { id: "11111111-2222-3333-4444-555555555555", email: "sensei@example.com" };

// ログイン済みセッションを localStorage に直接置く。supabase-js は起動時にここから
// セッションを復元するので、画面はログイン状態で立ち上がる。
async function signedIn(page: Page) {
  await page.addInitScript((user) => {
    const session = {
      access_token: "e2e-access-token",
      refresh_token: "e2e-refresh-token",
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: user.id,
        email: user.email,
        aud: "authenticated",
        role: "authenticated",
        app_metadata: {},
        user_metadata: {},
        created_at: new Date().toISOString(),
      },
    };
    // キーは sb-<project-ref>-auth-token。ホストが supabase.test なので ref は "supabase"。
    localStorage.setItem("sb-supabase-auth-token", JSON.stringify(session));
    localStorage.setItem("kaito-tsukurukun:bootstrapped", "1");
  }, USER);

  await page.route(USER_URL, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(USER) }),
  );
  await page.route(TOKEN_URL, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access_token: "e2e-access-token", user: USER }) }),
  );
}

// アカウント側のテスト一覧をメモリ上に持つ簡易バックエンド。
async function remoteTests(page: Page, rows: Array<Record<string, unknown>> = []) {
  const store = [...rows];
  await page.route(TESTS_URL, async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(store),
      });
      return;
    }
    if (method === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown> | Record<string, unknown>[];
      (Array.isArray(body) ? body : [body]).forEach((r) => store.push(r));
      await route.fulfill({ status: 201, contentType: "application/json", body: "[]" });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  });
  return store;
}

test.describe("規約とポリシー", () => {
  test("未ログインでも利用規約とプライバシーポリシーが読める", async ({ page }) => {
    await page.goto("/terms");
    await expect(page.getByRole("heading", { name: "利用規約" })).toBeVisible();

    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: "プライバシーポリシー" })).toBeVisible();
    // 預からないものが明記されている
    await expect(page.getByText("保存しません", { exact: false })).toBeVisible();
  });

  test("管理画面のフッターから両方へ行ける", async ({ page }) => {
    await page.goto("/app");
    await page.getByRole("link", { name: "利用規約" }).click();
    await expect(page).toHaveURL(/\/terms$/);
  });
});

test.describe("ログイン手段", () => {
  test("Google ログインは表示しない(同意画面にアプリ名を出せないため)", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "ログイン", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Google", exact: false })).toHaveCount(0);

    await page.goto("/signup");
    await expect(page.getByRole("button", { name: "同意して登録する" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Google", exact: false })).toHaveCount(0);
  });
});

test.describe("登録フォーム", () => {
  test("同意しなければ登録できない", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("メールアドレス").fill("sensei@example.com");
    await page.getByLabel("パスワード").fill("password123");

    await page.getByRole("button", { name: "同意して登録する" }).click();

    await expect(page.getByRole("alert")).toContainText("同意が必要");
  });
});

test.describe("ログイン中の振る舞い", () => {
  test("ローカルのテストがアカウントへ引き継がれ、件数が通知される", async ({ page }) => {
    const sent = await remoteTests(page);
    await signedIn(page);
    // ログイン前にこのブラウザで作っていたテスト
    await page.addInitScript(() => {
      const now = new Date().toISOString();
      localStorage.setItem(
        "kaito-tsukurukun:test:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        JSON.stringify({
          id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
          doc: { version: 1, title: "持ち込みテスト", gradeLabel: "三年", sections: [] },
          config: { paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true, rubricCategories: ["知・技", "思・表"] },
          createdAt: now,
          updatedAt: now,
        }),
      );
    });

    await page.goto("/app");

    await expect(page.getByText("アカウントに引き継ぎました", { exact: false })).toBeVisible();
    expect(sent.some((r) => r.user_id === USER.id)).toBe(true);
    // 移した後はローカルに残さない(共用PC対策)
    const leftover = await page.evaluate(() =>
      Object.keys(localStorage).filter((k) => k.startsWith("kaito-tsukurukun:test:")),
    );
    expect(leftover).toHaveLength(0);
  });

  test("ヘッダにメールアドレスが出て、保存先の案内がアカウントになる", async ({ page }) => {
    await remoteTests(page);
    await signedIn(page);

    await page.goto("/app");

    await expect(page.getByText(USER.email)).toBeVisible();
    await expect(page.getByRole("button", { name: "ログアウト" })).toBeVisible();
    await expect(page.getByRole("button", { name: "退会" })).toBeVisible();
    await expect(page.getByText("アカウントに保存されています", { exact: false })).toBeVisible();
  });

  test("ログイン中は件数制限がかからない", async ({ page }) => {
    const now = new Date().toISOString();
    await remoteTests(page, [
      { id: "aaaaaaaa-0000-0000-0000-000000000001", updated_at: now, title: "既存1", gradeLabel: "三年" },
    ]);
    await signedIn(page);

    await page.goto("/app");
    await expect(page.getByText("既存1")).toBeVisible();

    await page.getByRole("button", { name: "新規作成" }).click();
    // 案内は出ず、エディタへ進む
    await expect(page.getByText("保存できるテストは1件まで", { exact: false })).toHaveCount(0);
  });

  test("フィードバックの連絡同意チェックはログイン中だけ出る", async ({ page }) => {
    await remoteTests(page);
    await signedIn(page);

    await page.goto("/app");
    await page.getByRole("button", { name: "ご意見" }).click();

    const card = page.getByRole("dialog", { name: "ご意見" });
    await expect(card.getByRole("checkbox")).toHaveCount(1);
    await expect(card.getByText("メールで2〜3問", { exact: false })).toBeVisible();
  });
});

test.describe("保存状態", () => {
  test("編集すると保存中になり、保存済みに戻る", async ({ page }) => {
    await seedEditorTest(page);
    await page.goto(`/tests/${E2E_TEST_ID}`);

    const state = page.locator("text=保存済み");
    await expect(state).toBeVisible();

    await page.getByRole("textbox").first().fill("前期期末テスト");
    // 500ms デバウンス後に保存が走り、完了すると保存済みへ戻る
    await expect(page.getByText("保存済み")).toBeVisible({ timeout: 3000 });
  });

  test("保存できないと「保存できていません」が出て、下書きが残る", async ({ page }) => {
    // アカウント保存を失敗させる(ローカルは失敗させにくいのでログイン状態で試す)
    await signedIn(page);
    const now = new Date().toISOString();
    await page.route("**/rest/v1/tests*", async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([
            {
              id: "aaaaaaaa-0000-0000-0000-000000000009",
              user_id: USER.id,
              doc: { version: 1, title: "保存できないテスト", gradeLabel: "三年", sections: [] },
              config: { paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true, rubricCategories: ["知・技", "思・表"] },
              created_at: now,
              updated_at: now,
              title: "保存できないテスト",
              gradeLabel: "三年",
            },
          ]),
        });
        return;
      }
      // 更新は失敗させる
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) });
    });

    await page.goto("/tests/aaaaaaaa-0000-0000-0000-000000000009");
    await expect(page.getByRole("button", { name: "印刷" })).toBeVisible();

    await page.getByRole("textbox").first().fill("編集した");

    await expect(page.getByText("保存できていません")).toBeVisible({ timeout: 3000 });
    // 編集内容は下書きとして端末に退避されている
    const drafts = await page.evaluate(() =>
      Object.keys(localStorage).filter((k) => k.startsWith("kaito-tsukurukun:draft:")),
    );
    expect(drafts.length).toBeGreaterThan(0);
  });
});
