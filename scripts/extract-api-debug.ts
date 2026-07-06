// API経路の診断ハーネス(本番と同一のAPI呼び出し構造で生出力を確認する)。
//
// 使い方:
//   node scripts/extract-api-debug.ts <PDFパス> [--sections 一,五]
//
// 本番 extractHandler と同一のAPI呼び出し構造(SHARED_SYSTEM に cache_control /
// user content 先頭に PDF document ブロック / 可変指示は末尾 text)で
// フェーズ1+フェーズ2を実行し、生出力をファイル保存する。
// --sections 指定時はフェーズ2を該当ラベルのみに絞る(コスト最小化)。
// 出力: eval/experiments/<PDF名>-api-<連番>/(claude -p 版と同じファイル構成 + usage.json)

import { register } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve as resolvePath } from "node:path";

const HOOK_SOURCE = `
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
export async function resolve(specifier, context, next) {
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    const candidate = /\\.js$/.test(specifier)
      ? specifier.replace(/\\.js$/, ".ts")
      : !/\\.[a-z0-9]+$/i.test(specifier) ? specifier + ".ts" : null;
    if (candidate) {
      const url = new URL(candidate, context.parentURL);
      if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
    }
  }
  return next(specifier, context);
}`;
register("data:text/javascript," + encodeURIComponent(HOOK_SOURCE), import.meta.url);

const { SHARED_SYSTEM, PHASE1_INSTRUCTION, phase2Instruction, lenientParse } = await import(
  "../src/server/extractHandler.ts"
);
const { config } = await import("dotenv");
const Anthropic = (await import("@anthropic-ai/sdk")).default;

config();

// extractHandler.ts の非export定数と同値(本番と揃える)
const MODEL_ID = "claude-sonnet-4-6";
const MAX_TOKENS = 8000;

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

const pdfArg = process.argv[2];
if (!pdfArg) fail("使い方: node scripts/extract-api-debug.ts <PDFパス> [--sections 一,五]");
const secFlag = process.argv.indexOf("--sections");
const onlyLabels = secFlag !== -1 ? (process.argv[secFlag + 1] ?? "").split(",").filter(Boolean) : null;

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) fail(".env に ANTHROPIC_API_KEY がありません");

const pdfAbs = isAbsolute(pdfArg) ? pdfArg : resolvePath(process.cwd(), pdfArg);
if (!existsSync(pdfAbs)) fail(`PDF が見つかりません: ${pdfAbs}`);
const pdfBase64 = readFileSync(pdfAbs).toString("base64");

const pdfName = basename(pdfAbs).replace(/\.pdf$/i, "");
const expRoot = resolvePath(process.cwd(), "eval", "experiments");
let seq = 1;
let outDir = join(expRoot, `${pdfName}-api-${seq}`);
while (existsSync(outDir)) {
  seq += 1;
  outDir = join(expRoot, `${pdfName}-api-${seq}`);
}
mkdirSync(outDir, { recursive: true });
console.log(`出力先: ${outDir}`);

const client = new Anthropic({ apiKey });
const usages: object[] = [];

async function call(stage: string, instruction: string): Promise<string> {
  const res = await client.messages.create({
    model: MODEL_ID,
    max_tokens: MAX_TOKENS,
    system: [{ type: "text", text: SHARED_SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: [
          {
            type: "document",
            source: { type: "base64", media_type: "application/pdf", data: pdfBase64 },
            cache_control: { type: "ephemeral" },
          },
          { type: "text", text: instruction },
        ],
      },
    ],
  });
  const u = res.usage as Record<string, number | undefined>;
  usages.push({
    stage,
    input_tokens: u.input_tokens ?? 0,
    cache_creation_input_tokens: u.cache_creation_input_tokens ?? 0,
    cache_read_input_tokens: u.cache_read_input_tokens ?? 0,
    output_tokens: u.output_tokens ?? 0,
    stop_reason: res.stop_reason,
  });
  return res.content
    .filter((b: { type: string }) => b.type === "text")
    .map((b: { text?: string }) => b.text ?? "")
    .join("");
}

console.log("フェーズ1(アウトライン抽出)…");
const phase1Raw = await call("phase1", PHASE1_INSTRUCTION);
writeFileSync(join(outDir, "phase1-raw.txt"), phase1Raw, "utf8");
const outline = lenientParse(phase1Raw) as {
  sections?: Array<{ label?: string; passageType?: string | null }>;
} | null;
const secs = (outline?.sections ?? []).filter((s) => typeof s?.label === "string") as Array<{
  label: string;
  passageType?: string | null;
}>;
console.log(`大問数: ${secs.length}(${secs.map((s) => s.label).join(", ")})`);

const labels = secs.map((s) => s.label);
for (const [i, s] of secs.entries()) {
  if (onlyLabels && !onlyLabels.includes(s.label)) continue;
  console.log(`フェーズ2(${i + 1}番目 大問${s.label})…`);
  const raw = await call(`phase2-${i + 1}-${s.label}`, phase2Instruction({
    label: s.label,
    passageType: s.passageType ?? null,
    index: i,
    labels,
  }));
  writeFileSync(join(outDir, `phase2-${i + 1}-${s.label}-raw.txt`), raw, "utf8");
}

writeFileSync(join(outDir, "usage.json"), JSON.stringify(usages, null, 1), "utf8");
console.log("=== 完了 ===");
console.log("usage:", JSON.stringify(usages));
