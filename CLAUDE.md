# CLAUDE.md

**解答用紙つくるくん**(リポジトリ名 `kaito-tsukurukun`、旧称: トアン)— 国語解答用紙 自動生成サービスのリポジトリ。表示名は「解答用紙つくるくん｜国語の縦書き解答用紙をかんたん作成」の形式(サービス名+タグライン)。Claude Code はこのファイルを起点に作業する。

## このプロジェクトは何か

問題用紙(PDF)から、国語の縦書き解答用紙を生成するWebサービス(中学・高校)。
手動エディタが主役、AI抽出は初期値を供給する補助。詳細は `docs/requirements-v1.md`。

## 絶対に守る設計原則

1. **2層分離**: AIは論理構造(意味)だけを出す。レイアウト(物理配置)は決定的ロジック。AIにレイアウトを推測させない。
2. **ブロック不可分**: 「問ラベル + 解答欄」は1セット。分離して配置してはいけない。1列に収まらない時だけカラムまたぎ: 列は隙間なく連結し、問ラベルは群全体の上に1つ(横結合セル)。
3. **人間が必ず直せる**: 主画面は「解答用紙作成画面」であり、単体でゼロから作成できるエディタ。AI出力(PDFアップロード)はそこへの自動入力にすぎない。エディタを介さず確定する導線を作らない。
4. **実寸固定・容量可変**: マス目は実寸固定(既定10mm四方)。紙面サイズ変更は拡大縮小ではなく容量(列高・列数)の変化。列高Hは紙実寸から導出する(requirements §5.1 の式)。マスの自動縮小はしない。
5. **祖先ラベルはパッキング内で決定**: 親ラベルはグループ先頭に1回+列またぎ時に新しい列の先頭で再掲。ラベルは高さを消費するため、表示判断とパッキング判断は同時に行う。
6. **罫線は線分リストで描く**: レイアウトエンジンが線分(座標・長さ・種別)まで出力し、描画層は置くだけ。各線分の所有者は1つ、重ね塗り禁止。レイアウトは0.05mm整数単位の単一座標系で、画面・印刷ともこのスケールで計算する。インクはSVG(単一ラスタパス)で描画して接合を保証する(F9印刷→F10画面に適用完了)。整数pxスナップは初期のDOM描画時代の手段であり、その役目は単一座標系レンダリングに引き継いだ。CSSのborder+flex方向に罫線を委ねない(requirements §7.5)。
7. **confidence < 0.85 は要確認**としてUIで可視化する(case01での体感閾値)。

## ディレクトリ

- `docs/requirements-v1.md` — 要件定義。迷ったらここに戻る。
- `docs/schema-v0.4.md` — 抽出スキーマ(レイヤー1の型 + レイヤー2のルール)。データモデルの正本。
- `docs/extraction-prompt.md` — Sonnet 4.6 用の2フェーズ抽出プロンプトと後処理。
- `docs/strategy-growth-monetization.md` — 成長・収益化の方針メモ(2026-08-17、2026-08-18 更新)。**§0 と §0.5 が結論**(食い違えば §0.5 優先): 秋〜冬は無課金で、利用の計測と無料版の質(配点・複数の型・塾対応)に集中。事業の水準は副業、生徒の点数は扱わない。課金の本線は回数ゲート(AI 抽出の無料年 N 回上限。N は冬に分布から)で、LP に上限の予告を明記済み。以降の節は「なぜそこに至ったか」の記録で、Pro 設計・サポーター型・価格は検討して採らなかった形。
- `prototype/layout_engine_v2.py` — パッキングアルゴリズムのプロトタイプ(Python)。TS移植のベース。
- `prototype/editor-mock.jsx` — **作成画面のUI目標イメージ(React)**。3ペイン構成・親子ツリー編集・実寸固定容量可変・観点(知技/思表)の設定と網掛け・観点表・またぎ描画・AI自動入力の流れをここで確認済み。データモデルとUI挙動はこれを正とする。ただし罫線描画はCSS border依存の箇所が残っており、本実装では線分リスト方式(requirements §7.5)に全面置換すること。
- **既知バグ(下枠線消失)は解消済み**: マス目ブロックの下枠線がたまに描画されなかった問題は、線分リスト方式で構造的に解消。`e2e/ink-check.spec.ts` が常時監視。
- `eval/case01/` — 検証データ。`teacher-made.pdf`(妻が手作りしたお手本) / `extraction-raw.json`(Sonnet生出力) / `extraction.json`(ラベル補正後)。
- `src/model/` — データモデル(types/tree/schema/importExtraction)と保存層(testStore/localTestStore/remoteTestStore/bootstrap/draft/migrateLocalToRemote)。React に依存させない(eslint で禁止)。schema-v0.4 準拠の型と親子ツリー操作。保存単位は「テスト」= `EditorDoc` + `LayoutConfig` + メタ。`TestStore` は非同期インタフェースで、実装は localStorage 版のみ(将来アカウント保存を差し込む口)。
- `src/engine/` — レイアウトエンジン(scale/blocks/pack/layout)。実寸導出→ブロック化→パッキング→線分リスト出力。
- `src/render/` — 描画層(SheetView/PrintSheet/print.css)。線分リストを置くだけの縦書き・マス目・またぎ描画。字サイズの規則は `textSize.ts`(画面・Excel・PDF で共有)、インクの色と点線の刻みは `ink.ts`(画面と PDF で共有)。
- `src/render/xlsx/` — Excel 出力(もう一つの描画層)。`grid.ts` が線幅 0 の Scale(`xlsxScale`)で組んだ線分・文字・網掛けを座標圧縮グリッド(線の位置と文字矩形の端をそのまま列・行境界にした不等間隔グリッド)に写し、`workbook.ts` が ExcelJS で罫線・結合セル・塗り・縦書き(@游明朝+90°回転、Windows 向け)・印刷設定を組む。ExcelJS は App から `import()` で遅延読込。
- `src/render/pdf/` — PDF 出力(三つ目の描画層)。`document.ts` が印刷と同じ `printScale` で組んだ紙面を pdf-lib で 1 ページに置く(網掛けと実線はそれぞれ全矩形を 1 つのパスにして 1 回で塗る=原則6の接合)。`text.ts` が SheetView の CSS の見え方(寄せ・縦書き・折り返し・字間・半角英数の横倒し)を写して字形を並べ、文字は同梱フォントの字形の輪郭として描く(縦書き字形はフォントの vert 機能)。`coords.ts` がエンジン座標→PDF 座標。フォントは `public/fonts/`(Noto Serif JP を JIS X 0208/0212/0213+CP932 拡張に絞った woff2、OFL。生成は `scripts/make-pdf-font.py`)を `font.ts` が初回だけ取得。pdf-lib・fontkit・フォントは App から `import()` で遅延読込。
- `index.html` + `src/lp/` — 紹介ページ(LP)。ルート `/` で配信する静的 HTML(本文・OGP・JSON-LD を直書き)+ `lp.css` + 少量の `main.ts`(Analytics・CTA計測・reduced-motion)。ログイン済みブラウザは `<head>` のインラインスクリプトで `/app` へ送る。React アプリの HTML エントリは `app.html`(Vite 複数ページ構成。`/` 以外の HTML 要求は `app.html` に rewrite: `vercel.json` / `vite.config.ts` の `appRoutes`)。サンプル PDF・動画・入出力画像・robots/sitemap は `public/`。入出力画像は `scripts/make-lp-assets.mjs` で再生成。
- `src/library/` — テスト管理画面(LibraryPage)。アプリの入口(`/app`)。一覧・新規作成・開く・複製・削除・アカウント表示。
- `src/auth/` — 認証(SessionProvider/session/LoginPage/SignupPage/ResetPasswordPage)。Supabase Auth(メール+パスワード / Google)。
- `src/store/` — `useTestStore`。ログイン状態で localTestStore / remoteTestStore を切り替える(UI は違いを知らない)。
- `src/legal/` — 利用規約・プライバシーポリシー(Markdown をビルド時に取り込む)。
- `src/feedback/` — 印刷後アンケートと常設「ご意見」。Supabase の feedback テーブルへ送信。
- `supabase/migrations/` — DBスキーマ(0001=feedback / 0002=tests + RLS)。
- `src/pdf/` — 送信前のPDF焼き直し(rasterize)。送信上限3MB(=Vercelのボディ上限4.5MB÷base64)を超えたときだけ、pdf.jsでページを長辺1570pxの画像に描き直して収める。モデルはどのみちページを固定解像度の画像に落とすため情報は失われない(実測: 入力トークンが元と完全に同一)。ただし文字埋め込みPDFを焼くとテキストレイヤーを失い精度が落ちるので、上限以内のPDFには絶対に適用しない。
- `src/editor/` — 作成画面(App/Toolbar/TreePane/DetailPane/reducer)。3ペイン構成の手動エディタ。`/tests/:id` 配下で 1 件のテストの上で動く。
- `src/server/` — AI抽出のフレームワーク非依存ハンドラ(extractHandler/prompts/extractors/normalize/vercelAdapter)。プロンプト正本は prompts.ts、モデル呼び出しは Strategy(extractors.ts): AnthropicExtractor=Sonnet 4.6×2フェーズ(既定) / GeminiExtractor=gemini-3.6-flash×1コール。環境変数 EXTRACT_PROVIDER(anthropic|gemini)・EXTRACT_MODEL・EXTRACT_MEDIA_RESOLUTION で切替。
- `api/` — Vercel サーバーレス関数(`extract.ts` / `health.ts` / `account-delete.ts`)。`src/server/` を薄く公開する。service role キーを使うのはこの層だけ。
- `scripts/` — 補助スクリプト(make-sample-pdf=合成問題用紙生成 / smoke-extract=ライブ疎通スモーク / make-lp-assets=紹介ページの入出力画像生成 / make-pdf-font.py=PDF 出力の同梱フォント生成)。
- `e2e/` — Playwright 検証(ink-check=全実線のインク照合 / compare=お手本との並置画像生成 / library=テスト管理画面 / extract-flow=PDF自動作成 / lp=紹介ページの静的本文・メタ情報・導線 / pdf-export=PDF 出力の実寸と全実線の照合。照合処理は `inkSampler.ts` で print-ink-check と共有)。エディタを開く検証は `e2e/fixtures.ts` の `seedEditorTest` で localStorage に固定 id のテストを投入してから `/tests/<id>` へ遷移する。

## 実装順序(推奨)

1〜8 と 10 は **実装済み(Phase 0)**。9(AI抽出のAPI接続)は **実装済み(Phase 1)**。

1. **データモデルを TS で定義**(schema-v0.4 準拠の型 + Block 型)。**実装済み(Phase 0)**
2. **レイアウトエンジンを TS 移植**(`layout_engine_v2.py` の build_blocks → pack → render を React コンポーネント化)。まず case01 の見た目をプロトタイプと一致させる。**実装済み(Phase 0)**
3. **スクリーンショット検証ループの整備**(Playwright)。以降のプレビュー実装はすべて「レンダリング→スクショ→目視/比較」で確認する。罫線バグはこれ無しでは検出できない(モック開発で実証済み)。**実装済み(Phase 0)**
4. **プレビュー描画**(縦書き / マス目 / カラムまたぎ / 氏名欄 / 観点欄)。罫線は線分リスト方式。`eval/case01/teacher-made.pdf` と `prototype/editor-mock.jsx` を目標にする。**実装済み(Phase 0)**
5. **手動エディタ**(親子ツリーの編集: 追加・分割(親化)・子追加・削除・並べ替え)。editor-mock の操作体系を踏襲。**実装済み(Phase 0)**
6. ~~JSON読込~~ → **テスト管理画面**(アプリの入口 `/app`。テスト単位の保存・一覧・複製・削除)。**実装済み(2026-08、change `test-library`)**。ルート `/` は紹介ページ(**実装済み(2026-08、change `landing-page`)**)。
7. **LayoutConfig UI**(A3/B4/A4・マス寸8〜12mm・観点欄トグル)。**実装済み(Phase 0)**
8. **観点別点数記入欄**の描画(解答列のレイアウト結果から導出する=unitsの射影として実装)。**実装済み(Phase 0)**
9. **AI抽出**(オプトイン。`docs/extraction-prompt.md`)。**実装済み(Phase 1)**
10. **PDF出力**(CSS print)。一次方式=ブラウザ印刷は **実装済み(Phase 0)**。

## レイアウトエンジンの要点(プロトタイプから引き継ぐ仕様)

- 列高 H(マス数)は紙の実寸から導出(requirements §5.1)。プロトタイプは H=21 固定だったが、これを紙サイズ・観点欄オンオフ連動の導出値に一般化する。
- ブロックを上から詰め、入らなければ改列。ブロックは分割しない(カラムまたぎ時を除く)。
- 解答欄タイプごとの描画ルールは schema-v0.4 のルールテーブル参照(マス目 / 原稿用紙 / 記号枠 / 端点抜き出し / 固定印字)。
- 観点別点数記入欄は紙面下部の帯として描画し、オンの時は列高Hの導出でその高さを差し引く。
- 横帯(大問配下の問番号バンド)は現在不使用。ブロックがラベルを内蔵するため冗長と判断。コードには残してあるが描画から外している。

## 既知の残課題(着手時に潰す候補)

- カラムまたぎ末尾の孤児列バランス調整
- B4/A3/A4 実寸(mm)フィッティングとオーバーフロー処理(`requirements-v1.md` §6 の方針に従う)
- 大問ラベル重複の抽出側自動補正

## PDF出力の方針

ブラウザ印刷と PDF 出力の 2 本立て。ブラウザ印刷は CSS `@page` でサイズを指定する一次方式で、縦書き・マス目・カラムまたぎは CSS で再現している。PDF 出力(change `pdf-export`、2026-10)は採点補助ソフト(リアテンダント等)に登録する PDF を、印刷ダイアログの余白・倍率の設定に左右されずに得るための出口で、ブラウザ内でエンジン出力から直接 1 ページの PDF を組む(`src/render/pdf/`)。紙面の構造と位置は印刷と同じで、差は字面だけ(画面・印刷はヒラギノ/游明朝、PDF は同梱の Noto Serif JP)。PDF には印刷倍率「実際のサイズ」(ViewerPreferences の PrintScaling: None)を入れ、登録した PDF と配る紙の寸法をそろえる。

## Excel出力の方針

「Excel で細かく直したい」「学校ではつくるくんが使えないが Excel なら可」への出口として、表示中の紙面(生徒用 / 模範解答)を `.xlsx` でダウンロードできる(change `excel-export`、2026-09)。方式は Excel 方眼紙への置き直しではなく、エンジン出力をそのまま Excel のセル境界に写す(`src/render/xlsx/`)。肝は線幅 0 の Scale で組むこと: Excel の罫線は幅を持たないので、線幅ぶんの列ごとの位相ずれが消えてマスが 10mm 格子に載る。印刷と同じ紙面(什器の寸法込み)を保つため均一方眼には正規化しない。Windows の Excel が対象(縦書きは @フォント)。

## やらないこと(MVP)

模範解答出力 / 採点システム連携 / 国語以外の教科 / 学校プラン・共有。要件 §4 参照。
