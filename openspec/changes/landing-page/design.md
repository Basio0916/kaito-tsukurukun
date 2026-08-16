## Context

- 現在は Vite + React の単一エントリ(`index.html` → `src/main.tsx`)。`vercel.json` の rewrite で `/api/*` 以外の全パスが `index.html` に落ちる。そのため `robots.txt` 等の存在しないパスも 200 で HTML が返る。
- `/` は `LibraryPage`(テスト一覧)。`main.tsx` は `?fixture=case01(&print=1)` を見て e2e 用の固定描画に切り替える。
- ログイン状態は Supabase Auth。セッションはブラウザの localStorage(`sb-<project-ref>-auth-token`)に保持される。
- サンプル問題用紙 PDF は `eval/smoke/サンプル問題用紙.pdf`(SHA-256 が `src/feedback/sampleTrial.ts` の `SAMPLE_PDF_SHA256` と一致)。note からのみ配布中。
- X 投稿用デモ動画: 1920×1080・21.9 秒・H.264・音声トラック無し・約 1.1MB。
- 計測は `@vercel/analytics`(React 版の `<Analytics/>` と `track()`)。
- 動機・スコープは proposal.md、振る舞いは specs/ を参照。

## Goals / Non-Goals

**Goals:**
- LP の本文が HTML に静的に載る(クローラ・SNS・JS 無効環境で読める)。
- 既存アプリの構造(React ルーティング・SessionProvider・e2e)をほぼ触らずに `/app` へ移す。
- ローカル(dev / preview)と Vercel でルーティングの振る舞いが一致する。

**Non-Goals:**
- React アプリのプリレンダ/SSR 化(`/terms` `/privacy` の静的化も今回はしない)。
- 1 クリックでサンプルの AI 抽出を走らせる導線。
- LP の多言語化、A/B テスト、CMS 化。
- 検索順位の保証(仕込みまで。効果は月単位で後追い)。

## Decisions

### D1. Vite の複数ページ構成: `index.html` = LP、`app.html` = React アプリ
- **採用**: `build.rollupOptions.input = { index: 'index.html', app: 'app.html' }`。`index.html` は本文を直書きした静的 HTML + 小さなモジュール(`src/lp/main.ts`)。`app.html` は現在の `index.html` の中身(`<div id="root">` + `src/main.tsx`)。
- **理由**: SEO の本体は「本文が HTML にあること」で、React で LP を書く必然性が無い。プリレンダ導入(vite-react-ssg 等)は `main.tsx` / `SessionProvider` を SSR 安全に組み替える必要があり壊れる面積が広い。別ホスト(Astro 等)は運用が 2 本立てになる。
- **却下**: `lp.html` を足して `/` を rewrite する案。Vercel は rewrite より先にファイルシステムを見るため、`index.html` がある限り `/` の rewrite は効かない。よって LP が `index.html` でなければならない。
- LP のヘッダに「アプリを開く(/app)」「ログイン(/login)」を置く。アプリ側から LP へのリンクは置かない(ログイン済みだと即戻されるため)。

### D2. ルーティング: Vercel rewrite と dev ミドルウェアを同じ規則にする
- Vercel: `rewrites` を `{ source: "/((?!api/).*)", destination: "/app.html" }` に変更する。ファイルシステムが先に評価されるので `/`(index.html)・`/robots.txt`・`/sitemap.xml`・`/sample/*`・`/assets/*` は静的に返り、それ以外(`/app` `/tests/:id` `/login` …)が `app.html` に落ちる。
- ローカル: `vite.config.ts` に `apply` 無しの小プラグインを足し、`configureServer` / `configurePreviewServer` で「拡張子の無いパスかつ `/` 以外」を `/app.html` に書き換える(Vite の SPA フォールバックは `index.html` にしか効かない)。Playwright は dev サーバーを使うので、これで e2e もそのまま動く。
- `main.tsx` の `Navigate to="/"`、`LoginPage` / `ResetPasswordPage` の `navigate("/")`、`AuthShell` / `LegalPage` の `to="/"`、`editor/App.tsx` の `onBack` を `/app` に。React Router の `basename` は使わない(`/tests/:id` 等の URL を変えないため)。
- fixture ルートは `/app?fixture=case01(&print=1)` になる。`main.tsx` の判定は `location.search` を見るだけなので変更不要。e2e の URL だけ直す。

### D3. ログイン済みの送り: `<head>` のインラインスクリプトで localStorage を先読み
- **採用**: `index.html` の `<head>` 冒頭で `localStorage` のキーを走査し、`/^sb-.+-auth-token$/` に一致し、値の JSON に `access_token` があれば `location.replace("/app")`。描画前に飛ぶので LP のちらつきが無く、バンドルの読み込みも待たない。例外(localStorage 不可・JSON 不正)は握りつぶして LP を表示する(spec「判定できない」)。
- **却下**: `src/lp/main.ts` で `supabase-js` の `getSession()` を使う案。正確だが、モジュール読み込み後の判定になり LP が一瞬見える。また LP バンドルに supabase-js が乗る。
- リスク: Supabase のキー形式が変わると送りが効かなくなるが、失敗側は「LP が見えてヘッダから進める」なので致命的ではない。期限切れトークンでも `/app` に飛び、そこで通常の未ログイン扱いになる(実害なし)。

### D4. LP の実装: 素の HTML + CSS + 少量の TS
- `index.html` に本文。スタイルは `src/lp/lp.css`(アプリの `index.css` は読まない。ロゴの明朝・アクセント色 `#9b1c1c`・生成り背景の視覚言語は合わせる)。
- `src/lp/main.ts`: `@vercel/analytics` の `inject()` と、CTA/DL への `track()`(`lp_cta_app` は `{ position: "hero" | "header" | "footer" | "sample" }`、`lp_sample_download`)。動画の `prefers-reduced-motion` 対応(該当時は `autoplay` を外し `controls` を出す)もここ。
- FAQ の JSON-LD は `index.html` に手書きするが、e2e で「JSON-LD の質問集合 == 画面の FAQ の質問集合」を照合し、片方だけ直す事故を防ぐ。
- 見た目の作り込みは実装時に `frontend-design` スキルで行う。構成(節の順序と各節の必須要素)は proposal と spec を正とする。

### D5. 静的アセット: すべて `public/` に置き、生成はスクリプトで再現可能にする
- `public/robots.txt`(`Sitemap: https://kaito-tsukurukun.com/sitemap.xml`、`Disallow: /tests/` `/api/`)。
- `public/sitemap.xml`(手書き 3 URL: `/` `/terms` `/privacy`)。
- `public/sample/kaito-tsukurukun-sample.pdf`: `eval/smoke/サンプル問題用紙.pdf` の同一バイトをコピー。リンクは `<a href download="サンプル問題用紙.pdf">` で保存名を日本語にする(URL は ASCII に保つ)。同一バイトであることを e2e または vitest で `SAMPLE_PDF_SHA256` と照合する。
- `public/media/demo.mp4`(X 動画をそのまま)+ `public/media/demo-poster.jpg`(先頭フレーム)。`<video autoplay muted loop playsinline preload="metadata" poster>`。YouTube 埋め込みは使わない(重さと Cookie)。YouTube 公開は発見面として後日別途行うが、LP からはリンクしない。
- `public/lp/sample-input.png`(サンプル 1 ページ目)、`public/lp/sample-output.png`(できあがった解答用紙)。生成は `scripts/make-lp-assets.mjs`(Playwright: 出力紙面はシードされるサンプルを描画して撮る)+ 入力 PNG は PDF から変換(`sips` または `pdftoppm`)。学校名・生徒情報・教科書本文が写らないことを目視確認する。
- `public/og.png`(1200×630)は **この change の外で作る**(ユーザーが Codex に作らせる)。完成紙面のスクリーンショットだけでは「ただの解答用紙」に見えて何のサービスか伝わらないため、サービス名・価値提案の文言・紙面の一部を組み合わせたデザイン画像にする。実装側は `public/og.png` に置かれる前提でメタ情報を書き、無い間は Preview で 404 になるだけ(本番反映前に揃える)。

### D6. メタ情報
- `<title>` は既存の表示名形式「解答用紙つくるくん｜国語の縦書き解答用紙をかんたん作成」を維持(CLAUDE.md)。description に「問題用紙の PDF を入れると」の hook を入れる。
- canonical / `og:url` / `og:image` は `https://kaito-tsukurukun.com/...` の絶対 URL を直書き(環境で変えない。プレビュー環境の OGP は気にしない)。
- JSON-LD: `SoftwareApplication`(`applicationCategory: EducationalApplication`、`operatingSystem: Web`、`offers.price: 0`)と `FAQPage`。

## Risks / Trade-offs

- [ブックマークが `/` の既存ユーザーが LP を見る] → ログイン済みは D3 で自動送り。未ログインでローカルにテストを持つ人はヘッダの「アプリを開く」で 1 クリック。X で告知文を 1 本出す(ユーザー作業)。
- [rewrite の書き間違いでアプリのルートが 404 になる] → dev ミドルウェアを同じ規則にし、e2e(`library` `auth` `extract-flow`)を `/app` 前提で通す。デプロイ後に本番 URL で `/app` `/tests/x` `/login` `/robots.txt` を curl で確認する手順を deploy.md に。
- [SEO の効果が秋に間に合わない] → 期待値を「ブランド名検索で公式が出る(数週間)」に置く。一般語は FAQ で長期に拾う。Search Console 登録と sitemap 送信を必ず行う(ユーザー作業)。
- [LP とアプリで見た目が乖離する] → 視覚言語(書体・色)を lp.css で明示的に合わせる。部品共有はしない割り切り。
- [FAQ の JSON-LD と本文がずれる] → e2e で照合(D4)。
- [サンプル PDF を差し替えたときの不整合] → `sampleTrial.ts` の既存コメントに「`public/sample/` のコピーも更新」を追記し、ハッシュ照合テストで検知。
- [動画・画像で `public/` が肥大] → 合計 2〜3MB 程度。許容。

## Migration Plan

1. 1 コミット(または 1 PR)で `app.html` 分離・rewrite 変更・遷移先変更・LP・アセットを入れる(途中状態は `/` と `/app` の両方が壊れうるので分割しない)。
2. Vercel Preview で `/` `/app` `/tests/<id>` `/login` `/robots.txt` `/sitemap.xml` `/sample/kaito-tsukurukun-sample.pdf` を確認、OGP を X の Card Validator / LINE で確認。
3. 本番反映後(ユーザー作業): Search Console にプロパティ登録 → sitemap 送信 → `/` の URL 検査で索引リクエスト。note 記事のサンプル配布リンクとツール URL を差し替え。`public/og.png`(Codex 作成)が本番反映前に揃っていることを確認。
4. ロールバック: コミットを revert すれば `/` がアプリに戻る。DB・環境変数の変更は無い。

## Resolved Questions

- YouTube 公開: 後日行うが、LP からはリンクしない(2026-08-16 決定)。
- 実績節の妻の一言: 載せない。「現役の中学国語教員が定期テストで実際に使用」の事実のみで組む。
- OG 画像: Codex で別途作成(D5)。完成紙面だけの絵柄にはしない。
