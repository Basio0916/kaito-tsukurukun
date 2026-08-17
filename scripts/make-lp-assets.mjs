// 紹介ページ(/)に載せるサンプルの「入力」と「出力」の画像を作る。
//
//   public/lp/sample-input.png   サンプル問題用紙 PDF の 1 ページ目(入力)
//   public/lp/sample-output.png  そのPDFから作った解答用紙の紙面(出力)
//
// 出力紙面は eval/smoke/sample-editor-doc.json(サンプルPDFを本物の抽出に通して
// できた EditorDoc)を dev サーバーのエディタに投入し、#sheet を撮る。JSON が無い、
// または --extract を付けたときは、dev サーバー経由で /api/extract を実際に呼び直して
// JSON を作り直す(ANTHROPIC_API_KEY が .env に要る。費用が 1 回ぶんかかる)。
//
// 実行: node scripts/make-lp-assets.mjs [--extract] [--url http://localhost:5173]
// 前提: pdftoppm(poppler)。無ければ sips で代替する(解像度は落ちる)。
// 生成後は学校名・生徒情報・教科書本文が写っていないことを目視で確認すること。
/* global localStorage */ // page.evaluate / addInitScript の中身はブラウザで動く
import { chromium } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const pdfPath = join(root, "public", "sample", "kaito-tsukurukun-sample.pdf");
const docPath = join(root, "eval", "smoke", "sample-editor-doc.json");
const outDir = join(root, "public", "lp");
const inputPng = join(outDir, "sample-input.png");
const outputPng = join(outDir, "sample-output.png");

const args = process.argv.slice(2);
const forceExtract = args.includes("--extract");
const urlIdx = args.indexOf("--url");
const DEV_URL = urlIdx !== -1 ? args[urlIdx + 1] : "http://localhost:5173";
const TEST_ID = "lp-sample-doc";
const BOOTSTRAP_KEY = "kaito-tsukurukun:bootstrapped";

mkdirSync(outDir, { recursive: true });

// ── 入力: PDF 1 ページ目 → PNG ─────────────────────────────────────
function renderInput() {
  const has = (cmd) => spawnSync("which", [cmd]).status === 0;
  if (has("pdftoppm")) {
    const prefix = join(outDir, "sample-input");
    const r = spawnSync("pdftoppm", ["-png", "-r", "150", "-f", "1", "-l", "1", "-singlefile", pdfPath, prefix]);
    if (r.status !== 0) throw new Error(`pdftoppm 失敗: ${r.stderr}`);
    // -singlefile は <prefix>.png に出す
    if (!existsSync(inputPng) && existsSync(`${prefix}.png`)) renameSync(`${prefix}.png`, inputPng);
    console.log(`入力: ${inputPng}(pdftoppm)`);
    return;
  }
  const r = spawnSync("sips", ["-s", "format", "png", pdfPath, "--out", inputPng]);
  if (r.status !== 0) throw new Error(`sips 失敗: ${r.stderr}`);
  console.log(`入力: ${inputPng}(sips。pdftoppm を入れると高解像度になる)`);
}

// ── 出力: 本物の抽出で EditorDoc を作る(必要時のみ) ────────────────
async function extractDoc(page) {
  console.log("サンプルPDFを /api/extract に通して EditorDoc を作ります(数十秒)…");
  page.on("dialog", (d) => d.accept());
  await seedEmpty(page);
  await page.goto(`${DEV_URL}/tests/${TEST_ID}`);
  const chooserPromise = page.waitForEvent("filechooser");
  const responsePromise = page.waitForResponse((r) => r.url().endsWith("/api/extract"), { timeout: 300_000 });
  await page.getByRole("button", { name: "PDFから自動作成" }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(pdfPath);
  // 抽出完了 = /api/extract の応答が返り、loadDoc → 保存が落ち着く
  const res = await responsePromise;
  if (res.status() !== 200) throw new Error(`抽出に失敗(HTTP ${res.status()}): ${await res.text()}`);
  await page.waitForTimeout(2000);
  const saved = await page.evaluate((id) => localStorage.getItem(`kaito-tsukurukun:test:${id}`), TEST_ID);
  if (!saved) throw new Error("抽出後のテストが保存されていません");
  const rec = JSON.parse(saved);
  writeFileSync(docPath, JSON.stringify({ doc: rec.doc, config: rec.config }, null, 2) + "\n");
  console.log(`EditorDoc を保存: ${docPath}`);
}

async function seedEmpty(page) {
  await page.addInitScript(
    ({ id, bootstrapKey }) => {
      const now = new Date().toISOString();
      localStorage.setItem(
        `kaito-tsukurukun:test:${id}`,
        JSON.stringify({
          id,
          doc: { version: 1, title: "サンプル", nameText: "三年　　組　　　号　氏名　　　　　　　　", sections: [{ id: "s1", label: "一", questions: [] }] },
          config: { paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true, rubricCategories: ["知・技", "思・表"] },
          createdAt: now,
          updatedAt: now,
        }),
      );
      localStorage.setItem(bootstrapKey, "1");
    },
    { id: TEST_ID, bootstrapKey: BOOTSTRAP_KEY },
  );
}

async function seedDoc(page) {
  const { doc, config } = JSON.parse(readFileSync(docPath, "utf8"));
  await page.addInitScript(
    ({ id, doc, config, bootstrapKey }) => {
      const now = new Date().toISOString();
      localStorage.setItem(
        `kaito-tsukurukun:test:${id}`,
        JSON.stringify({ id, doc, config, createdAt: now, updatedAt: now }),
      );
      localStorage.setItem(bootstrapKey, "1");
    },
    { id: TEST_ID, doc, config, bootstrapKey: BOOTSTRAP_KEY },
  );
}

// ── 出力: エディタで描画して #sheet を撮る ──────────────────────────
async function renderOutput(page) {
  await seedDoc(page);
  await page.goto(`${DEV_URL}/tests/${TEST_ID}`);
  // #sheet は画面用(SheetView)と印刷用(PrintSheet)の 2 つあるので、見えている方を撮る
  const sheet = page.locator("#sheet").filter({ visible: true });
  await sheet.waitFor();
  // 既定ズーム(50%)のまま、deviceScaleFactor=3 で撮って解像度を稼ぐ
  // (100% にすると紙面がスクロール領域からはみ出し、element screenshot が欠ける)。
  await page.waitForTimeout(300);
  await sheet.screenshot({ path: outputPng });
  console.log(`出力: ${outputPng}`);
}

renderInput();

const browser = await chromium.launch();
const context = await browser.newContext({ deviceScaleFactor: 3, viewport: { width: 1600, height: 1000 } });
try {
  const page = await context.newPage();
  if (forceExtract || !existsSync(docPath)) {
    await extractDoc(page);
    await page.close();
  }
  await renderOutput(await context.newPage());
} finally {
  await browser.close();
}
