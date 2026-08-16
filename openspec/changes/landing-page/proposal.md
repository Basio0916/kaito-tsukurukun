## Why

いま `kaito-tsukurukun.com/` を開くと、初見の先生には説明ゼロの「テスト一覧」(アプリ画面)が出る。返る HTML には `<title>` しか無く、description / OGP / robots.txt / sitemap.xml も無い(SPA rewrite で何を叩いても index.html が 200 で返る)。結果として「解答用紙つくるくん」で検索しても公式サイトが出ず、名前を拾っているのは Qiita 記事。X 動画や note を見て名前で検索した先生が公式にたどり着けない、という穴が開いている。加えて、試用の入口であるサンプル問題用紙 PDF は note でしか配っておらず、サービス本体に導線が無い。

2026 年秋の定期テストシーズン(9 月末〜11 月末)に向けて、X・note からの流入の受け皿と、検索からの直接流入の両方を受け止める紹介ページ(LP)をルートに置く。「解答用紙 国語 縦書き 作り方」系の検索結果は Excel マクロ配布・Excel/Word の作り方ブログが占めており、Web サービスとして直接ぶつかる相手はいない。「作り方を覚えなくていい、PDF を入れれば出てくる」という位置取りをルートの本文で言い切る。

## What Changes

- **ルート `/` を紹介ページ(LP)にする**。本文は HTML に静的に乗せる(JS 描画に頼らない)。ログイン済みのブラウザで `/` を開いた場合は管理画面へ自動で送る。**BREAKING**: 管理画面(テスト一覧)は `/` から `/app` へ移る。エディタ・認証・規約ページの URL は変えない。
- **LP の内容**: Hero(1 文の価値提案 + X 投稿用の 22 秒動画を無音自動再生 + 「無料で使ってみる」「サンプル PDF で試す」)/ Before-After(Excel で約 1 時間 → 約 5 分)/ 3 ステップ(PDF を入れる → 画面で直す → 実寸で印刷)/ できること(縦書き・実寸マス目 8〜12mm・記号/記述/抜き出し/作文・観点別欄・A3/B4/A4・カラムまたぎ)/ 正直な注記(AI は初期値、自信のない箇所は赤枠、直せば速い)/ 実績(現役の国語教員が定期テストで実際に使用)/ 安心(先生個人で完結・生徒の個人情報不要・問題 PDF はサーバーに保存しない・無料)/ FAQ(検索語をそのまま質問文にした SEO の受け皿)/ CTA。文体は note 記事の「正直に書く」トーンを引き継ぐ。
- **サンプル PDF の配布をサービス本体に持つ**: `eval/smoke/サンプル問題用紙.pdf`(note で配っているものと同一バイト。アプリの試用判定ハッシュ `SAMPLE_PDF_SHA256` と一致)を固定 URL で配信し、LP から「ダウンロードして自分でアップロードする」導線を置く。入力(サンプル問題用紙の 1 ページ目)と出力(できあがった解答用紙)を並置して見せ、「うちのテストと似ているか」を先生が自分で判断できるようにする。1 クリックで抽出を走らせる方式は採らない(API 費用と、問題感を自分で確かめたいという要望のため)。
- **SEO の土台**: meta description / canonical / OGP(`summary_large_image` 用の 1200×630 画像)/ JSON-LD(`SoftwareApplication` + `FAQPage`)/ `robots.txt` / `sitemap.xml`。note・Qiita 記事へのリンクを LP に置き、相互リンクにする。Search Console への登録と note 側の配布リンク差し替えはユーザー作業として手順に残す。
- **計測**: LP の CTA クリック(アプリへ / サンプル DL)を既存の Vercel Analytics のイベント体系で記録する。

## Capabilities

### New Capabilities
- `landing-page`: ルートで紹介ページを配信すること、ログイン済みなら管理画面へ送ること、サンプル PDF を固定 URL で配ること、検索エンジン・SNS 向けのメタ情報(description / OGP / 構造化データ / robots / sitemap)を返すこと。

### Modified Capabilities
- `test-library`: 「管理画面がアプリの入口である」を「管理画面は `/app` で開く。ルートは紹介ページ」に変更。存在しないテスト id を開いたときの戻り先も `/app` になる。

## Impact

- `index.html`: LP になる(本文・メタ情報・インライン最小スクリプトを含む)。React アプリの HTML エントリは新設の `app.html` に移る(Vite の複数ページ構成)。
- `vite.config.ts`: `build.rollupOptions.input` に 2 エントリ。dev/preview で `/app` `/tests/*` `/login` `/signup` `/reset-password` `/terms` `/privacy` を `app.html` に流す小さなミドルウェア(Vercel の rewrite と同じ振る舞いをローカルでも再現する)。
- `vercel.json`: rewrite を「`/`・`/api/*`・静的ファイル以外 → `/app.html`」に変更。
- `src/main.tsx` / `LoginPage` / `ResetPasswordPage` / `AuthShell` / `LegalPage` / `editor/App.tsx`: `/` への遷移・リンクを `/app` へ。fixture ルート(`/?fixture=case01`)は `/app?fixture=case01` へ。
- `src/lp/`(新設): LP のスタイルと少量のスクリプト(Analytics 注入・CTA 計測)。セッション判定による `/app` への送りは `index.html` の `<head>` にインラインで置く(描画前に飛ばす)。
- `public/`: `robots.txt` / `sitemap.xml` / `og.png` / `sample/サンプル問題用紙.pdf` / サンプル 1 ページ目と完成紙面の画像 / デモ動画(mp4 約 1MB・無音)とポスター画像。
- `e2e/`: `library` `auth` `feedback` `extract-flow` の `goto("/")` を `/app` に。`compare` `print-ink-check` の fixture URL を `/app?fixture=...` に。LP 自体の e2e(本文が HTML に静的に含まれること・CTA リンク先・OGP の存在)を追加。
- `docs/deploy.md`: Search Console 登録・sitemap 送信・note の配布リンク差し替え・OGP 確認(X / LINE)の手順を追記。
- 前提: `test-library` / `accounts-and-sync`(ログイン状態の判定に Supabase セッションを使う)が入っていること。
