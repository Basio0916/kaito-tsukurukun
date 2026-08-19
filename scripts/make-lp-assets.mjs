// 紹介ページ(/)に載せるサンプルの「入力」と「出力」の画像を作る。
//
//   public/lp/sample-input.png   サンプル問題用紙 PDF の 1 ページ目(入力)
//   public/lp/sample-output.png  そのPDFから作った解答用紙 PDF の 1 ページ目(出力)
//
// どちらも配布・保管している PDF そのものから起こす。出力は
// eval/smoke/サンプル解答用紙.pdf(サンプル問題用紙をアプリに通して作り、印刷した紙面)。
// 解答用紙を作り直したらその PDF を差し替えてから実行する。
//
// 実行: node scripts/make-lp-assets.mjs
// 前提: pdftoppm(poppler)。無ければ sips で代替する(解像度は落ちる)。
// 生成後は学校名・生徒情報・教科書本文が写っていないことを目視で確認すること。
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const questionPdf = join(root, "public", "sample", "kaito-tsukurukun-sample.pdf");
const answerPdf = join(root, "eval", "smoke", "サンプル解答用紙.pdf");
const outDir = join(root, "public", "lp");
const DPI = "200";

mkdirSync(outDir, { recursive: true });

// PDF 1 ページ目 → PNG
function renderFirstPage(pdfPath, name) {
  const png = join(outDir, `${name}.png`);
  const has = (cmd) => spawnSync("which", [cmd]).status === 0;
  if (has("pdftoppm")) {
    const prefix = join(outDir, name);
    const r = spawnSync("pdftoppm", ["-png", "-r", DPI, "-f", "1", "-l", "1", "-singlefile", pdfPath, prefix]);
    if (r.status !== 0) throw new Error(`pdftoppm 失敗: ${r.stderr}`);
    // -singlefile は <prefix>.png に出す
    if (!existsSync(png) && existsSync(`${prefix}.png`)) renameSync(`${prefix}.png`, png);
    console.log(`${png}(pdftoppm ${DPI}dpi)`);
    return;
  }
  const r = spawnSync("sips", ["-s", "format", "png", pdfPath, "--out", png]);
  if (r.status !== 0) throw new Error(`sips 失敗: ${r.stderr}`);
  console.log(`${png}(sips。pdftoppm を入れると高解像度になる)`);
}

renderFirstPage(questionPdf, "sample-input");
renderFirstPage(answerPdf, "sample-output");
