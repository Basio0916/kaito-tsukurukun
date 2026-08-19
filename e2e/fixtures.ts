import type { Page } from "@playwright/test";

// e2e 用の固定 id テスト。エディタは /tests/:id 配下でしか動かないため、
// 各テストは localStorage にレコードを投入してからエディタ URL へ遷移する。
export const E2E_TEST_ID = "e2e-fixed-id";

// 初期化(旧データ移行)を済み扱いにするマーカー。
export const BOOTSTRAP_KEY = "kaito-tsukurukun:bootstrapped";

// 空の解答用紙 1 件を投入する。addInitScript なのでページスクリプトより先に走り、
// 遷移のたびに同じ状態から始まる。
export async function seedEditorTest(page: Page, id: string = E2E_TEST_ID) {
  await page.addInitScript(
    ({ id, bootstrapKey }) => {
      const now = new Date().toISOString();
      localStorage.setItem(
        `kaito-tsukurukun:test:${id}`,
        JSON.stringify({
          id,
          doc: {
            version: 1,
            title: "e2eテスト",
            nameText: "三年　　組　　　号　氏名　　　　　　　　",
            sections: [{ id: "s1", label: "一", questions: [] }],
          },
          config: {
            paperSize: "B4",
            cellSizeMm: 10,
            showRubricBoxes: true,
            rubricCategories: ["知・技", "思・判・表"],
          },
          createdAt: now,
          updatedAt: now,
        }),
      );
      localStorage.setItem(bootstrapKey, "1");
    },
    { id, bootstrapKey: BOOTSTRAP_KEY },
  );
}

// かつてサンプルをシードされたブラウザの再現。サンプルのシードは廃止したが、
// 既にシード済みの人の手元には 1 件残っており、件数制限とアンケートの判定は
// 今もそれを「自分で作ったものではない」として扱う。
export const LEGACY_SAMPLE_ID = "e2e-seeded-sample";
export const LEGACY_SAMPLE_TITLE = "前期中間テスト(三年国語)";

export async function seedLegacySample(page: Page, id: string = LEGACY_SAMPLE_ID) {
  await page.addInitScript(
    ({ id, title, bootstrapKey }) => {
      const now = new Date().toISOString();
      localStorage.setItem(
        `kaito-tsukurukun:test:${id}`,
        JSON.stringify({
          id,
          doc: {
            version: 1,
            title,
            nameText: "三年　　組　　　号　氏名　　　　　　　　",
            sections: [{ id: "s1", label: "一", questions: [] }],
          },
          config: {
            paperSize: "B4",
            cellSizeMm: 10,
            showRubricBoxes: true,
            rubricCategories: ["知・技", "思・判・表"],
          },
          createdAt: now,
          updatedAt: now,
        }),
      );
      localStorage.setItem("kaito-tsukurukun:sampleId", id);
      localStorage.setItem(bootstrapKey, "1");
    },
    { id, title: LEGACY_SAMPLE_TITLE, bootstrapKey: BOOTSTRAP_KEY },
  );
}
