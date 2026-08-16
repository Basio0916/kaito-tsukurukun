## 1. アプリを `/app` へ移す(ルーティング)

- [x] 1.1 現在の `index.html` の中身(`#root` + `src/main.tsx`)を `app.html` に移し、`vite.config.ts` の `build.rollupOptions.input` を `{ index, app }` の 2 エントリにする
- [x] 1.2 `vite.config.ts` に dev / preview 用の小プラグインを足す: 拡張子が無く `/` でもないパス(`/app` `/tests/*` `/login` `/signup` `/reset-password` `/terms` `/privacy` など)を `/app.html` に書き換える(design D2)
- [x] 1.3 `vercel.json` の rewrite を `/((?!api/).*)` → `/app.html` に変更する
- [x] 1.4 `main.tsx` に `/app` の Route を追加し、`Navigate to="/"` の fallback を `/app` に。`LoginPage` / `ResetPasswordPage` の `navigate("/")`、`AuthShell` / `LegalPage` の `to="/"`、`editor/App.tsx` の `onBack` を `/app` に直す
- [x] 1.5 e2e の `goto("/")`(`library` `auth` `feedback` `extract-flow`)を `/app` に、`compare` / `print-ink-check` の fixture URL を `/app?fixture=...` に直し、`e2e/fixtures.ts` の遷移先も合わせる
- [x] 1.6 `npm run dev` で `/app` `/tests/<id>` `/login` `/terms` が開き、`npm run build && npm run preview` でも同じことを確認する

## 2. 静的アセットと配布物

- [x] 2.1 `public/robots.txt`(Sitemap 行、`/tests/` `/api/` の Disallow)と `public/sitemap.xml`(`/` `/terms` `/privacy` の絶対 URL)を置く
- [x] 2.2 `eval/smoke/サンプル問題用紙.pdf` を `public/sample/kaito-tsukurukun-sample.pdf` にコピーし、同一バイトであることを `SAMPLE_PDF_SHA256` と照合するテスト(vitest)を追加する。`sampleTrial.ts` のコメントに「差し替え時は `public/sample/` も更新」を追記
- [x] 2.3 X 動画を `public/media/demo.mp4` に置き、先頭フレームから `public/media/demo-poster.jpg` を作る
- [x] 2.4 `scripts/make-lp-assets.mjs` を書く: サンプル 1 ページ目 PNG(`public/lp/sample-input.png`)・シードされるサンプルを描画した完成紙面 PNG(`public/lp/sample-output.png`)を生成する。学校名・生徒情報・教科書本文が写らないことを目視確認する
- [x] 2.5 OG 画像 `public/og.png`(1200×630)はユーザーが Codex で作成して配置する(この change の実装では作らない)。届くまでメタ情報は `/og.png` を指したままにし、本番反映前に存在を確認する

## 3. LP 本体

- [x] 3.1 `index.html` を LP に書き換える: 節の順序は proposal(Hero / Before-After / 3 ステップ / できること / 正直な注記 / 実績 / 安心 / FAQ / CTA)。本文はすべて静的 HTML に書く。ヘッダに「アプリを開く(/app)」「ログイン(/login)」、フッターに利用規約・プライバシーポリシーのリンク(note / Qiita / YouTube へのリンクは置かない)
- [x] 3.2 Hero に `<video autoplay muted loop playsinline preload="metadata" poster>` でデモ動画を置き、「無料で使ってみる(/app)」「サンプル PDF で試す(節へのアンカー)」の 2 CTA を置く。登録不要・無料・問題 PDF はサーバーに保存しない、の 1 行を添える
- [x] 3.3 サンプルの節: 入力(問題用紙 1 ページ目)と出力(完成紙面)を並置し(クリックで `<dialog>` に拡大表示)、`<a href="/sample/kaito-tsukurukun-sample.pdf" download="サンプル問題用紙.pdf">` と「ダウンロード → /app の『PDF から自動作成』でアップロード」の手順を書く
- [x] 3.4 FAQ を書く(検索語を質問文にする: Excel で作っていたが移行できるか / 縦書き・マス目は実寸で印刷できるか / 高校でも使えるか / 問題 PDF はどう扱われるか / 無料か / AI が間違えたら など)
- [x] 3.5 `<head>`: title(既存の表示名形式)/ meta description / canonical / OGP / Twitter カード / JSON-LD(`SoftwareApplication` + `FAQPage`)を書く。画像・URL は `https://kaito-tsukurukun.com/` の絶対 URL
- [x] 3.6 `<head>` 冒頭にログイン済み判定のインラインスクリプトを置く: localStorage の `sb-*-auth-token` に `access_token` があれば `location.replace("/app")`。例外は握りつぶす(design D3)
- [x] 3.7 `src/lp/lp.css` でスタイルを書く(`frontend-design` スキルを使う。アプリの明朝ロゴ・アクセント `#9b1c1c`・生成り背景の視覚言語に合わせる。モバイル幅で崩れないこと)
- [x] 3.8 `src/lp/main.ts`: `@vercel/analytics` の `inject()`、CTA の `track("lp_cta_app", { position })` と `track("lp_sample_download")`、`prefers-reduced-motion` 時に動画の autoplay を外して controls を出す

## 4. 検証

- [x] 4.1 e2e `lp.spec.ts`: request で `/` の HTML を取り、スクリプト実行なしで見出し・FAQ の質問文・CTA 文言・OGP・JSON-LD が含まれることを確認する。JSON-LD の FAQ 質問集合と画面の FAQ 質問集合が一致することを照合する
- [x] 4.2 e2e: `/robots.txt` `/sitemap.xml` `/sample/kaito-tsukurukun-sample.pdf` が HTML ではなく実体で返る(Content-Type / 先頭バイト)。CTA のリンク先が `/app`、サンプル画像がクリックで拡大表示される
- [x] 4.3 e2e: localStorage に Supabase セッション風のキーを入れて `/` を開くと `/app` に移動する。無ければ LP のまま
- [x] 4.4 `npm run typecheck` / `npm run lint` / `npm test` / `npm run e2e` を通す
- [x] 4.5 モバイル幅・ダーク配色なし(LP は単一の明るい配色)でスクリーンショットを撮り、Hero〜CTA まで目視確認する

## 5. 公開と手順書

- [x] 5.1 `docs/deploy.md` に追記: 本番反映後の URL 確認(`/` `/app` `/tests/x` `/login` `/robots.txt` `/sitemap.xml` `/sample/...`)、X Card Validator / LINE での OGP 確認、Search Console 登録と sitemap 送信・URL 検査、note 記事のツール URL とサンプル配布リンクの差し替え
- [ ] 5.2 Vercel Preview で 5.1 の URL 確認と OGP 確認を行い、本番反映後にユーザー作業(Search Console / note 差し替え)を依頼する
- [x] 5.3 CLAUDE.md のディレクトリ節に `src/lp/`(LP)と「入口は `/`=LP、`/app`=管理画面」を追記し、`test-library` の記述を更新する
