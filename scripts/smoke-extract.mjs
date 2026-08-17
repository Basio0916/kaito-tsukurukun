// ライブ疎通スモーク: 合成問題用紙PDFを dev サーバーの /api/extract に投げ、
// 返却JSONの概要(大問数・設問数・type分布・低confidence件数)と、
// コール毎の usage 表(cache_read 合計を含む)を表示する。
//
// - ANTHROPIC_API_KEY が無ければ: 設定手順を表示して exit 0(ライブ実行はしない)
// - あれば: dev サーバー(未起動なら自動起動)経由で疎通し、
//           結果概要を表示して eval/smoke/last-result.json に保存
//
// 実行: node scripts/smoke-extract.mjs
import { config as loadEnv } from "dotenv";
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const pdfPath = join(root, "eval", "smoke", "sample-question.pdf");
const outPath = join(root, "eval", "smoke", "last-result.json");
const DEV_URL = "http://localhost:5173";
const EXTRACT_URL = `${DEV_URL}/api/extract`;

loadEnv();

// ── キー無し経路: 設定手順を出して正常終了 ─────────────────────────
if (!process.env.ANTHROPIC_API_KEY) {
  console.log("ANTHROPIC_API_KEY が未設定のため、ライブ疎通はスキップします。");
  console.log("");
  console.log("ローカルでスモークを試すには:");
  console.log("  1) プロジェクト直下に .env を作成し `ANTHROPIC_API_KEY=sk-ant-...` を記入する");
  console.log("  2) `node scripts/make-sample-pdf.mjs` でサンプルPDFを用意する(未生成の場合)");
  console.log("  3) `node scripts/smoke-extract.mjs` を再実行する(dev サーバーは自動起動します)");
  process.exit(0);
}

// ── dev サーバーの起動待ち(未起動なら自動起動)─────────────────────
async function isServerUp() {
  try {
    // GET は 405 が返る想定。到達できれば起動済み。
    const res = await fetch(EXTRACT_URL, { method: "GET" });
    return res.status === 405 || res.ok;
  } catch {
    return false;
  }
}

async function waitFor(fn, { timeoutMs, intervalMs, label }) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`${label} がタイムアウトしました(${timeoutMs}ms)`);
}

let devProc = null;
if (!(await isServerUp())) {
  console.log("dev サーバーが未起動のため自動起動します…");
  devProc = spawn("npm", ["run", "dev"], { cwd: root, stdio: "ignore", detached: false });
  await waitFor(isServerUp, { timeoutMs: 30_000, intervalMs: 500, label: "dev サーバー起動" });
}

function shutdown() {
  if (devProc && !devProc.killed) devProc.kill("SIGTERM");
}

// ── 概要ヘルパ ──────────────────────────────────────────────
function countQuestions(questions) {
  let n = 0;
  for (const q of questions ?? []) {
    if (q.children && q.children.length > 0) n += countQuestions(q.children);
    else n += 1; // 葉(解答欄を持つ設問)を1件と数える
  }
  return n;
}
function walkFields(questions, visit) {
  for (const q of questions ?? []) {
    if (q.answerField) visit(q.answerField);
    if (q.children) walkFields(q.children, visit);
  }
}

try {
  const pdfBase64 = (await readFile(pdfPath)).toString("base64");
  console.log(`送信: ${pdfPath}(${(pdfBase64.length / 1024).toFixed(0)}KB base64)`);

  const res = await fetch(EXTRACT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pdf: pdfBase64, filename: "sample-question.pdf" }),
  });

  const bodyText = await res.text();
  if (res.status !== 200) {
    console.error(`抽出に失敗しました(HTTP ${res.status}): ${bodyText}`);
    console.error("(dev サーバーのログに詳細が出ています。キーの有効性や残高を確認してください)");
    shutdown();
    process.exit(1);
  }

  const parsed = JSON.parse(bodyText);
  const extraction = parsed.extraction;
  const usage = parsed.usage ?? [];

  // 概要集計
  const sections = extraction.sections ?? [];
  const totalQuestions = sections.reduce((a, s) => a + countQuestions(s.questions), 0);
  const typeDist = {};
  let lowConfidence = 0;
  for (const s of sections) {
    walkFields(s.questions, (af) => {
      typeDist[af.type] = (typeDist[af.type] ?? 0) + 1;
      if (typeof af.confidence === "number" && af.confidence < 0.85) lowConfidence += 1;
    });
  }

  console.log("");
  console.log("=== 抽出結果の概要 ===");
  console.log(`プロバイダ    : ${parsed.provider ?? "(なし)"}`);
  console.log(`モデル        : ${parsed.model ?? "(なし)"}`);
  console.log(`タイトル      : ${extraction.meta?.title ?? "(なし)"}`);
  console.log(`大問数        : ${sections.length}`);
  console.log(`設問数(葉)   : ${totalQuestions}`);
  console.log(`type 分布     : ${Object.entries(typeDist).map(([k, v]) => `${k}×${v}`).join(", ") || "(なし)"}`);
  console.log(`低confidence件数(<0.85): ${lowConfidence}`);

  console.log("");
  console.log("=== コール毎の usage(caching 実証)===");
  const pad = (s, n) => String(s).padEnd(n);
  const padN = (s, n) => String(s).padStart(n);
  console.log(
    `${pad("stage", 18)} ${padN("input", 8)} ${padN("cache_w", 8)} ${padN("cache_r", 8)} ${padN("output", 8)}`,
  );
  let cacheReadTotal = 0;
  for (const u of usage) {
    cacheReadTotal += u.cache_read_input_tokens ?? 0;
    console.log(
      `${pad(u.stage, 18)} ${padN(u.input_tokens, 8)} ${padN(u.cache_creation_input_tokens, 8)} ${padN(u.cache_read_input_tokens, 8)} ${padN(u.output_tokens, 8)}`,
    );
  }
  console.log("-".repeat(54));
  console.log(`cache_read 合計: ${cacheReadTotal} tokens`);
  if (cacheReadTotal > 0) {
    console.log("✓ cache_read_input_tokens > 0 — prompt caching が効いています");
  } else {
    console.log("⚠ cache_read_input_tokens が 0 — caching が効いていない可能性があります(初回のみなら想定内)");
  }

  await writeFile(outPath, JSON.stringify(parsed, null, 2), "utf8");
  console.log("");
  console.log(`結果を保存しました: ${outPath}`);
} finally {
  shutdown();
}
