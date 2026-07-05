// スモーク用の合成国語問題用紙PDFを生成する。
//
// リポジトリには実問題用紙PDFが無いため、抽出パイプラインの疎通確認に使う
// シンプルな中学国語のダミー問題用紙を Playwright の page.pdf で作る。
// 内容: 大問一(漢字の読み2問+書き2問)/ 大問二(記号選択1問+記述1問)。
// 出力: eval/smoke/sample-question.pdf(コミット対象・数百KB以下)。
//
// 実行: node scripts/make-sample-pdf.mjs
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdir } from "node:fs/promises";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, "..", "eval", "smoke");
const outPath = join(outDir, "sample-question.pdf");

// 縦書きである必要はない(抽出は論理構造の把握が目的)。読みやすい横書きで作る。
const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: "Hiragino Mincho ProN", "Yu Mincho", serif; font-size: 11pt; line-height: 1.9; color: #111; }
  h1 { font-size: 15pt; text-align: center; margin: 0 0 4pt; }
  .head { text-align: center; font-size: 10pt; color: #333; margin-bottom: 16pt; }
  .dai { font-weight: bold; font-size: 12.5pt; margin: 18pt 0 8pt; border-left: 4px solid #333; padding-left: 8px; }
  .q { margin: 6pt 0 6pt 4pt; }
  .sub { margin: 3pt 0 3pt 20pt; }
  .lead { margin: 4pt 0 4pt 4pt; }
  .choices { margin-left: 24pt; }
  .u { text-decoration: underline; }
</style>
</head>
<body>
  <h1>国語 定期テスト（サンプル）</h1>
  <div class="head">第一学年　　組　　番　氏名（　　　　　　　　）</div>

  <div class="dai">一　次の傍線部について、あとの問いに答えなさい。</div>
  <div class="lead">春の<span class="u">陽気</span>に誘われ、<span class="u">street</span>を歩いていると、遠くの山が<span class="u">かすんで</span>見えた。友の<span class="u">しんせつ</span>が心にしみた。</div>
  <div class="q">問一　傍線部①「陽気」の読みをひらがなで書きなさい。</div>
  <div class="q">問二　傍線部②「街」の読みをひらがなで書きなさい。</div>
  <div class="q">問三　傍線部③「かすんで」を漢字に直しなさい。</div>
  <div class="q">問四　傍線部④「しんせつ」を漢字に直しなさい。</div>

  <div class="dai">二　次の文章を読んで、あとの問いに答えなさい。</div>
  <div class="lead">
    言葉は、他者と分かり合うための道具であると同時に、自分の考えを形づくる器でもある。
    私たちは言葉を選ぶことで、はじめて自分が何を感じていたのかに気づく。
    だからこそ、語彙を豊かにすることは、世界の見え方そのものを豊かにすることにつながるのだ。
  </div>
  <div class="q">問一　この文章の内容として最も適切なものを次のア〜エから一つ選び、記号で答えなさい。</div>
  <div class="choices">
    ア　言葉は他者と分かり合うためだけの道具である。<br>
    イ　言葉を選ぶことは自分の感情の発見につながる。<br>
    ウ　語彙を増やしても世界の見え方は変わらない。<br>
    エ　考えは言葉より先に完全な形で存在している。
  </div>
  <div class="q">問二　傍線部「世界の見え方そのものを豊かにする」とはどういうことか、二十字以内で説明しなさい。</div>
</body>
</html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: "load" });
  await mkdir(outDir, { recursive: true });
  await page.pdf({
    path: outPath,
    format: "A4",
    printBackground: true,
    margin: { top: "0", bottom: "0", left: "0", right: "0" },
  });
} finally {
  await browser.close();
}

console.log(`生成しました: ${outPath}`);
