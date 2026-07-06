// ローカル抽出実験ハーネス(サブスク枠の `claude -p` を使用)。
//
// 使い方:
//   node scripts/extract-local.ts <PDFパス>
//
// 本番と同じ2フェーズプロンプト(src/server/extractHandler.ts のプロンプト構築・
// 寛容パースを再利用)を、手元の Claude Code(`claude -p`)に投げて抽出を回す。
// PDF は Read ツールで読ませる(API課金なし・サブスク枠のみ)。
//
// 制約: Claude Code の PDF 取り込みは本番 API(document ブロック + caching)とは
// 経路が異なるため、あくまでプロンプト改善の「探索用」。仕上げ確認は本番 API 経路の
// scripts/smoke-extract.mjs で1回流すこと。
//
// 出力: eval/experiments/<PDF名>-<連番>/ に
//   phase1-raw.txt / phase2-<大問>-raw.txt / extraction.json / editor-doc.json
// (ディレクトリは .gitignore 済み)。パース失敗時も生出力は必ず保存してから終了する。
//
// 注意: この機能は暫定(ローカル抽出実験用)。実験フェーズ終了時に削除する。

import { register } from "node:module";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve as resolvePath } from "node:path";

// ── src/ の相対 import を Node の型ストリップ実行でも解決できるようにする resolve フック。
//    拡張子なし → .ts を補う / .js → 同名の .ts に読み替え(Vercel 向けに .js 拡張子付き
//    import を使っているため。api/extract.ts のコメント参照)。 ─────────────────────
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

// フック登録後に src モジュールを動的 import する(登録前の静的 import では効かない)。
const { SHARED_SYSTEM, PHASE1_INSTRUCTION, phase2Instruction, lenientParse } = await import(
  "../src/server/extractHandler.ts"
);
const { normalizeExtraction } = await import("../src/server/normalize.ts");
const { importExtraction } = await import("../src/model/importExtraction.ts");

const CLAUDE_TIMEOUT_MS = 5 * 60_000; // 1コール5分(claude の応答が遅い場合に備える)

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

// ── claude CLI 存在確認(依存追加なしで PATH を走査)──────────────────
function commandExists(cmd: string): boolean {
  const dirs = (process.env.PATH ?? "").split(":");
  return dirs.some((d) => d && existsSync(join(d, cmd)));
}

// ── モデル指定(--model haiku 等。既定 sonnet=本番と同じ)──────────────
const modelFlagAt = process.argv.indexOf("--model");
const MODEL = modelFlagAt !== -1 ? (process.argv[modelFlagAt + 1] ?? "sonnet") : "sonnet";

// ── claude -p を1コール実行し、標準出力(テキスト)を返す ──────────────
function runClaude(prompt: string): Promise<string> {
  return new Promise((resolveP, rejectP) => {
    const child = spawn(
      "claude",
      ["-p", prompt, "--model", MODEL, "--allowedTools", "Read", "--output-format", "text"],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      rejectP(new Error(`claude がタイムアウトしました(${CLAUDE_TIMEOUT_MS}ms)`));
    }, CLAUDE_TIMEOUT_MS);
    child.stdout.on("data", (b) => (out += b.toString()));
    child.stderr.on("data", (b) => (err += b.toString()));
    child.on("error", (e) => {
      clearTimeout(timer);
      rejectP(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolveP(out);
      else rejectP(new Error(`claude が異常終了しました(code ${code}): ${err.slice(0, 500)}`));
    });
  });
}

// PDF を Read で読ませる旨をプロンプト冒頭に足す(以降は本番と同じ本文)。
function withPdfRead(pdfAbs: string, systemAndInstruction: string): string {
  return `まず ${pdfAbs} を Read ツールで読み込んでください。\n\n${systemAndInstruction}`;
}

// フェーズ1/2は本番では system と user instruction に分離しているが、claude -p は
// 単一プロンプトなので system(共通)+ 指示 を結合して渡す。
function phasePrompt(instruction: string): string {
  return `${SHARED_SYSTEM}\n\n${instruction}`;
}

async function main() {
  const pdfArg = process.argv[2];
  if (!pdfArg || pdfArg.startsWith("--"))
    fail("使い方: node scripts/extract-local.ts <PDFパス> [--model haiku|sonnet|opus]");
  const pdfAbs = isAbsolute(pdfArg) ? pdfArg : resolvePath(process.cwd(), pdfArg);
  if (!existsSync(pdfAbs)) fail(`PDF が見つかりません: ${pdfAbs}`);

  if (!commandExists("claude")) {
    fail(
      [
        "claude CLI が見つかりません。",
        "Claude Code(サブスク)を導入してください:",
        "  npm install -g @anthropic-ai/claude-code",
        "導入後、`claude` にログイン済みであることを確認してから再実行してください。",
      ].join("\n"),
    );
  }

  // 出力先: eval/experiments/<PDF名>[-<モデル>]-<連番>/(既存があれば連番を進める)
  const pdfName = basename(pdfAbs).replace(/\.pdf$/i, "");
  const nameBase = MODEL === "sonnet" ? pdfName : `${pdfName}-${MODEL}`;
  const expRoot = resolvePath(process.cwd(), "eval", "experiments");
  mkdirSync(expRoot, { recursive: true });
  let seq = 1;
  let outDir = join(expRoot, `${nameBase}-${seq}`);
  while (existsSync(outDir)) {
    seq += 1;
    outDir = join(expRoot, `${nameBase}-${seq}`);
  }
  mkdirSync(outDir, { recursive: true });
  console.log(`出力先: ${outDir}`);

  // ── フェーズ1: アウトライン ─────────────────────────────────────
  console.log("フェーズ1(アウトライン抽出)…");
  const phase1Raw = await runClaude(withPdfRead(pdfAbs, phasePrompt(PHASE1_INSTRUCTION)));
  writeFileSync(join(outDir, "phase1-raw.txt"), phase1Raw, "utf8");
  const outline = lenientParse(phase1Raw) as { meta?: unknown; sections?: unknown } | null;
  if (!outline || typeof outline !== "object") {
    fail(`フェーズ1の応答をJSONとしてパースできませんでした。生出力: ${join(outDir, "phase1-raw.txt")}`);
  }
  const outlineSections = (Array.isArray(outline.sections) ? outline.sections : [])
    .map((s) => {
      const rec = s && typeof s === "object" ? (s as Record<string, unknown>) : {};
      return {
        label: typeof rec.label === "string" ? rec.label : "",
        passageType: typeof rec.passageType === "string" ? rec.passageType : null,
      };
    })
    .filter((s) => s.label !== "");
  const outlineLabels = outlineSections.map((s) => s.label);
  console.log(`大問数: ${outlineSections.length}(${outlineLabels.join(", ")})`);

  // ── フェーズ2: 大問ごとに直列(ローカルは時間制約なし)──────────────
  // ラベル重複時も「出現順N番目」で一意に対象を指定し(phase2Instruction)、
  // 生出力ファイル名も出現順(1始まり)を前置してラベル衝突での上書きを防ぐ。
  const sectionParsed: unknown[] = [];
  for (const [index, s] of outlineSections.entries()) {
    const ordinal = index + 1;
    console.log(`フェーズ2(${ordinal}番目 大問${s.label})…`);
    const instruction = phase2Instruction({
      label: s.label,
      passageType: s.passageType,
      index,
      labels: outlineLabels,
    });
    const raw = await runClaude(withPdfRead(pdfAbs, phasePrompt(instruction)));
    writeFileSync(join(outDir, `phase2-${ordinal}-${s.label}-raw.txt`), raw, "utf8");
    const parsed = lenientParse(raw);
    if (parsed === null) {
      console.error(
        `${ordinal}番目 大問${s.label}の応答をJSONとしてパースできませんでした(生出力は保存済み)。この大問はスキップします。`,
      );
      continue;
    }
    sectionParsed.push(parsed);
  }

  // ── normalize → extraction.json / importExtraction → editor-doc.json ──
  const extraction = normalizeExtraction({
    meta: (outline as { meta?: unknown }).meta,
    sections: sectionParsed,
  });
  writeFileSync(join(outDir, "extraction.json"), JSON.stringify(extraction, null, 1), "utf8");

  const editorDoc = importExtraction(extraction);
  writeFileSync(join(outDir, "editor-doc.json"), JSON.stringify(editorDoc, null, 1), "utf8");

  console.log("");
  console.log("=== 完了 ===");
  console.log(`extraction.json : ${join(outDir, "extraction.json")}`);
  console.log(`editor-doc.json : ${join(outDir, "editor-doc.json")}`);
  console.log(`大問数: ${extraction.sections.length}`);
}

main().catch((err) => {
  console.error("抽出に失敗しました:", err instanceof Error ? err.message : err);
  process.exit(1);
});
