# デプロイ手順書(解答用紙つくるくん / Phase 1)

このドキュメントは、解答用紙つくるくんを GitHub + Vercel で公開し、AI抽出(`/api/extract`)を
動かすまでの手順をまとめたもの。Vercel の Import と Anthropic の支出上限設定は
エージェントでは実行できないユーザー作業のため、ここに手順として残す。

## 前提

- Node は 24 系(ローカル検証・ビルドともに)。
- リポジトリは Basio0916 アカウントの **private** で作る想定(リポジトリ名 `kaito-tsukurukun`)。
- Phase 1 は `main` にマージ済み。push は `main` をそのまま行う。
- APIキー `ANTHROPIC_API_KEY` は **サーバー環境変数のみ**に置く。コード・リポジトリ・
  クライアントに一切含めない(`VITE_` プレフィックスも付けない)。
- `vercel.json` は `api/extract.ts` の `maxDuration` を 300 秒に設定済み。

---

## ① GitHubリポジトリ作成 + push(Basio0916 前提)

> **注意**: 現在ローカルの `gh` CLI のアクティブアカウントは Basio0916 とは別アカウント。
> そのため、リポジトリ作成 / push は **Basio0916 で認証し直してから**手動で行う。
> 以下のどちらか一方でよい。

### 方法1: gh CLI

```bash
# Basio0916 でログイン(ブラウザ認証)
gh auth login

# アクティブアカウントが Basio0916 になっていることを確認
gh auth status

# private リポジトリを作成し、現在のリポジトリを push
gh repo create Basio0916/kaito-tsukurukun --private --source=. --push
```

### 方法2: Web UI

1. github.com にログインし、private リポジトリ `kaito-tsukurukun` を作成する(README等の初期化は無しでよい)。
2. ローカルで remote を追加する(SSH か HTTPS のどちらか)。

   ```bash
   # SSH
   git remote add origin git@github.com:Basio0916/kaito-tsukurukun.git
   # または HTTPS
   git remote add origin https://github.com/Basio0916/kaito-tsukurukun.git
   ```

3. `main` を push する。

   ```bash
   git push -u origin main
   ```

いずれも `main` ブランチを push する(Phase 1 はマージ済み)。

---

## ② Vercel へ Import

1. Vercel にログインし、**Add New… → Project** から GitHub の `Basio0916/kaito-tsukurukun` を Import する。
2. **Framework Preset** は `Vite` が自動検出される(そのままでよい)。
3. **Root Directory** はリポジトリ直下(変更不要)。
4. **Build & Output** はデフォルトのまま(`vite build` / `dist`)。追加設定は不要。
5. `vercel.json` により `api/extract.ts` の実行時間上限は 300 秒に設定される。
   - Hobby(無料)プランで利用する場合は、300 秒の実行時間に対応する Fluid Compute が
     有効であることを確認する。

---

## ③ 環境変数 `ANTHROPIC_API_KEY` の登録

Vercel プロジェクトの **Settings → Environment Variables** で登録する。

| Key | Value | 対象環境 |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | `sk-ant-...`(Anthropic のキー) | **Production** と **Preview** |

- **`VITE_` を付けない**。付けるとクライアントバンドルに露出してしまう。
- 値はログ・エラーメッセージ・クライアント応答に出さない(キー名の言及のみ可)。
- 登録後、Production を **再デプロイ**して反映する。

---

## ④ Anthropic コンソールで支出上限を設定

キーを個別の Workspace に紐付け、その Workspace に月額の上限をかける。

1. Anthropic コンソール → **Settings → Workspaces** で Workspace を新規作成する(例: `kaito-tsukurukun`)。
2. **API Keys** で ③ に使うキーをその Workspace に紐付ける(既存キーは Workspace 移動、
   または Workspace 内で新規発行)。
3. Workspace の **Spend limit(支出上限)** を設定する。
   - 目安: **月 $5〜10**。妻 + 知人程度の利用なら十分。
   - 根拠: 1回の抽出は prompt caching 込みで数円〜十数円程度。

---

## ④.5 Supabase(フィードバック保存)の準備

フィードバックは Slack ではなく DB に貯める(無料プランのSlackは履歴が消えるため)。

### 1. プロジェクト作成

1. [supabase.com](https://supabase.com) で新規プロジェクトを作る(リージョンは Tokyo(ap-northeast-1))。
2. データベースのパスワードは控えておく(以後は使わないが再発行が面倒)。

### 2. スキーマ適用

`supabase/migrations/` を番号順に適用する。CLI が速い(ダッシュボードの **SQL Editor** に
中身を貼って実行してもよい)。

```bash
supabase link --project-ref <project-ref>
supabase db push
```

| ファイル | 作られるもの |
| --- | --- |
| `0001_feedback.sql` | `feedback` テーブル(自由記述2欄 + 任意の連絡先 + 経路 + 送信元テスト) |
| `0002_tests.sql` | `tests` テーブル(アカウントに保存するテスト)。`feedback.user_id` を退会時 `set null` に変更 |
| `0003_usage_events.sql` | `usage_events` テーブル(利用イベント。操作の種類と数値だけ) |
| `0004_usage_events_export_xlsx.sql` | `usage_events.event` の CHECK 制約に Excel 出力(`export_xlsx`)を追加。未適用でも Excel 出力は動く(記録だけ落ちる) |
| `0005_usage_events_export_pdf.sql` | `usage_events.event` の CHECK 制約に PDF 出力(`export_pdf`)を追加。未適用でも PDF 出力は動く(記録だけ落ちる) |

共通する設計:

- RLS: `feedback` と `usage_events` は **insert だけ**を anon / authenticated に許可。
  select のポリシーは作らない = anon キーでは誰も読めない。読むのはダッシュボード
  (service role)から。`tests` だけは自分の行(`user_id = auth.uid()`)を読み書きできる。
- 長さ・値域は CHECK 制約で担保する(アプリ側の検証に頼らない)。
- 退会(`auth.users` の削除)で `feedback` と `usage_events` の行は消さず、`user_id` だけ
  外して匿名の記録として残す。`tests` は消える(`on delete cascade`)。

### 3. 環境変数の登録

**Settings → API** の値を Vercel の **Settings → Environment Variables** に入れる。

| Key | Value | 対象環境 | クライアントへの露出 |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL` | Project URL | Production / Preview | **する**(公開前提) |
| `VITE_SUPABASE_ANON_KEY` | anon public key | Production / Preview | **する**(公開前提) |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key | Production / Preview | **絶対にしない** |

- `VITE_` の2つはクライアントに埋め込まれる前提の値。読み書きの可否は RLS が決める。
- `SUPABASE_SERVICE_ROLE_KEY` は RLS を無視できる強い鍵。**`VITE_` を付けない**。
  使うのは `api/health.ts`(サーバー)だけ。

### 4. 認証(アカウント機能)の設定

Supabase ダッシュボードの **Authentication** で設定する。

1. **Providers → Email**: 有効。**Confirm email(メール確認)をオン**にする
   (打ち間違いで再設定できなくなるのを防ぐ)。
2. **Providers → Google**: **当面は設定不要**。同意画面に `<ref>.supabase.co` が表示されて
   しまい、先生から見て出所の分からないサイトに見えるため、UI から外している
   (`src/auth/GoogleButton.tsx` の `SHOW_GOOGLE_SIGN_IN`)。
   再開するには Supabase の**カスタムドメイン(有料)**で認証を `auth.kaito-tsukurukun.com` に
   移し、Google Cloud の OAuth クライアントのリダイレクト URI もそちらへ変更する。
   そのうえで `SHOW_GOOGLE_SIGN_IN` を `true` に戻す。
3. **URL Configuration**: Site URL に本番URL、Redirect URLs に本番・プレビュー・
   `http://localhost:5173` を追加する。
4. **カスタム SMTP(公開前に必須)**: Supabase の内蔵メールは 1 時間に数通の上限があり、
   開発用。このまま公開すると**確認メールが届かず、エラーも出ないまま先生が離脱する**。
   独自ドメイン + Resend を使う(手順は下の「④.6 メール送信(Resend)」)。
5. **Email Templates**: 「Confirm signup」「Reset password」を**日本語**に書き換える
   (既定は英語のまま届く)。本文は `docs/email-templates.md` にあるものを貼る。
6. マイグレーションの適用は「2. スキーマ適用」で済ませておく(`supabase db push`)。

### 5.4 独自ドメイン(kaito-tsukurukun.com)

メール到達率のために独自ドメインで送る。ドメインは製品名にしてあるので、将来
「○○つくるくん」を出すときは別ドメインを取り直す(今秋のメール到達を優先した判断)。

DNS はレジストラでも Cloudflare でもよいが、**Vercel に向けるレコードはプロキシを通さない**
(Cloudflare のオレンジ雲をオフ)。必要なレコードは 2 系統。

| 用途 | レコード | 備考 |
| --- | --- | --- |
| サイト | Vercel が指示する A / CNAME | Vercel の **Settings → Domains** で追加すると表示される |
| メール | Resend が指示する MX / TXT(SPF・DKIM) | Resend の **Domains** 画面からコピーする |

加えて DMARC を入れておく(到達率の判断材料になる)。

```
_dmarc.kaito-tsukurukun.com  TXT  "v=DMARC1; p=none; rua=mailto:<自分のアドレス>"
```

**ドメインを当てたら、次の 5 か所を新しい URL に更新する**(どれか 1 つ漏れると、
ログインだけが静かに壊れる)。

- [ ] Vercel: **Settings → Domains** に `kaito-tsukurukun.com` を追加(apex を正とする)
- [ ] Supabase: **Authentication → URL Configuration → Site URL** を `https://kaito-tsukurukun.com` に
- [ ] Supabase: 同画面の **Redirect URLs** に `https://kaito-tsukurukun.com/**` を追加
      (`https://*.vercel.app/**` と `http://localhost:5173/**` は残す)
- [ ] Google Cloud: OAuth 同意画面の**ホームページ / プライバシーポリシー / 利用規約**の URL を
      新ドメインに変更(`/privacy` `/terms`)。**リダイレクト URI は Supabase のままで変更不要**
- [ ] Resend / Supabase SMTP: 差出人を `noreply@kaito-tsukurukun.com` に

### 5.5 メール送信(Resend)

登録の確認とパスワード再設定はメールに依存する。届かないと、その先生は自分のデータから
締め出される。**独自ドメインで送る**こと(ドメイン認証なしの送信は迷惑メールに入りやすく、
しかも送信側からは成功に見える)。

1. **ドメインを用意する**(5.4 参照。`kaito-tsukurukun.com`)。
2. [resend.com](https://resend.com) に登録 → **Domains → Add Domain** で `kaito-tsukurukun.com` を追加。
   リージョンを選べる場合は日本に近いもの(Tokyo)にする。
3. 表示された **DNS レコード(MX / TXT: SPF・DKIM)** をドメインの DNS に登録し、
   Verified になるまで待つ(数分〜数十分)。DMARC も併せて入れておくと到達率が上がる。
4. **API Keys** で送信用のキーを発行する(Sending access のみで足りる)。
5. Supabase の **Authentication → Emails → SMTP Settings** に入れる。

   | 項目 | 値 |
   | --- | --- |
   | Host | `smtp.resend.com` |
   | Port | `465` |
   | Username | `resend` |
   | Password | Resend の API キー |
   | Sender email | `noreply@kaito-tsukurukun.com` |
   | Sender name | `解答用紙つくるくん` |

6. 同じ画面の **Rate limits** で 1 時間あたりの送信上限を引き上げる(既定は低い)。
7. 実際に自分のアドレスで新規登録し、**受信トレイに届くか**(迷惑メールに入らないか)を確認する。
   キャリアメール(docomo/au/softbank)と Gmail の両方で試すと安心。

### 6. 休止防止(Vercel Cron)

Supabase 無料プランは一定期間アクセスが無いとプロジェクトが一時停止する。定期テストは
季節利用で数か月の谷間があるため、`vercel.json` の `crons` で **毎週月曜 03:00 UTC** に
`/api/health` を叩いて起こしておく。デプロイ後、Vercel の **Settings → Cron Jobs** に
ジョブが登録されていることを確認する。

### 7. 利用状況の読み方(`usage_events`)

「誰がどれくらい使っているか」は `usage_events` に貯まる。**管理画面は作っていない**ので、
Supabase ダッシュボードの **SQL Editor** で読む。よく使うクエリは
`supabase/queries/usage.sql` に用意してある(冒頭のコメントに用途を書いてある)。

| 知りたいこと | クエリ |
| --- | --- |
| 1人あたり年間の AI 抽出回数の分布(有料化の線を引く根拠) | `ai_extract_per_subject` |
| 一度使った人が戻ってきたか(継続率) | `retention` |
| 作ったテストのうち印刷まで行った割合 | `print_reach` |
| どの紙面設定が使われているか | `print_settings` |
| 月ごとの利用量(季節性) | `monthly` |
| AI 抽出の成功率と 1 回あたりの平均トークン(実コスト) | `ai_extract_cost` |

読むときの注意:

- 主体は **匿名 id(ブラウザ単位)** が基本。ログイン済みの行には `user_id` も入るので、
  複数端末の同一人物を束ねたいときは `user_id` 基準のクエリを使う。
- anon キーで誰でも insert できる(`feedback` と同じ前提)。極端な外れ値は集計から除く。
- 記録されるのは操作の種類と数値だけで、設問やタイトルの文章は入らない。
  `props` にキーを足すときは、個人情報や入力内容が混ざらないことを必ず確認する
  (許可リストは `src/metrics/events.ts`)。

---

## ⑤ デプロイ後の動作確認チェックリスト

本番URL(Vercel が払い出す `https://kaito-tsukurukun-***.vercel.app` 等)で確認する。

- [ ] トップ(`/`)で**紹介ページ**が表示される(未ログイン)。`/app` で**テスト管理画面**が表示され、サンプルが1件ある。
- [ ] 「新規作成」でエディタ(`/tests/...`)が開き、「← 一覧」で `/app` に戻れる。
- [ ] ブラウザで直接 `/tests/<id>` `/login` `/terms` を開いても 404 にならない(`app.html` への rewrite が効いている)。
- [ ] 「PDFから自動作成」で `eval/smoke/sample-question.pdf` を選び、抽出が走る。
  - [ ] 大問が2つ入る。
  - [ ] confidence が低い箇所が赤枠で可視化される。
- [ ] 印刷(ブラウザの印刷ダイアログ)で **余白: なし / 倍率: 100%** にして崩れない。
- [ ] ローカルでライブ疎通スモークを実行し、caching を確認する。

  ```bash
  # プロジェクト直下に .env を作成し、ANTHROPIC_API_KEY=sk-ant-... を記入した上で
  node scripts/smoke-extract.mjs
  ```

  - [ ] usage 表で `cache_read`(cache_read_input_tokens)が **> 0** になっている
        (2フェーズ抽出で PDF/システムプロンプトのキャッシュが効いている証拠)。

### フィードバックまわり

- [ ] `/api/health` を開くと `{"ok":true}` が返る(Supabase への疎通)。

  ```bash
  curl -s https://<本番ドメイン>/api/health
  ```

- [ ] 印刷ダイアログを閉じるとフィードバックカードが出る。**同じテストで再印刷しても
      2回目は出ない**。
- [ ] カードから1件送信し、Supabase ダッシュボードの **Table Editor → feedback** で
      読めることを確認する。
- [ ] service role キーがクライアントに漏れていないことを確認する。

  ```bash
  npm run build && ! grep -rq "$(printf 'service_role')" dist/assets/
  # 実キーでも確認する(値を貼らずに環境変数から)
  test -n "$SUPABASE_SERVICE_ROLE_KEY" && ! grep -rqF "$SUPABASE_SERVICE_ROLE_KEY" dist/
  ```

- [ ] Vercel の **Settings → Cron Jobs** に `/api/health`(週1)が登録されている。
- [ ] 配布サンプルの問題用紙で試したときは、印刷してもアンケートが出ない。
      自分の問題用紙で作ったときは出る。

> **サンプル問題用紙を差し替えたとき**: note に貼り替えるだけでは不十分で、
> `src/feedback/sampleTrial.ts` の `SAMPLE_PDF_SHA256` と、紹介ページから配る
> `public/sample/kaito-tsukurukun-sample.pdf` も更新する。忘れるとサンプル試用で
> アンケートが出てしまい、1人1回の枠を使い切る(**エラーにならず静かに壊れる**)。
> 手順: 公開するファイルを `eval/smoke/` に置き、同じものを `public/sample/` にコピーし、
> `shasum -a 256 <ファイル>` の値を定数に反映して `npm test` を通す(定数・両ファイルのずれは
> vitest が検出する)。紹介ページの入出力画像も作り直す: 新しいサンプルをアプリに通して作った
> 解答用紙を PDF に印刷し `eval/smoke/サンプル解答用紙.pdf` に置いてから、
> `node scripts/make-lp-assets.mjs` を実行する(入力=問題用紙、出力=解答用紙の 1 ページ目)。
> `index.html` のサンプル節にある画像の width/height・alt・ファイルサイズ・出典の注記も合わせる。

### 紹介ページ(LP)・SEO まわり

本番反映のたびに確認するもの:

- [ ] 次の URL が期待どおり返る(curl でよい)。
  - `/` → 紹介ページの HTML(本文が含まれる)。ログイン済みブラウザで開くと `/app` に送られる。
  - `/app` `/tests/<id>` `/login` `/terms` `/privacy` → アプリ(`app.html`)。
  - `/robots.txt` → `text/plain`、`Sitemap:` 行と `Disallow: /tests/` `/api/` がある。
  - `/sitemap.xml` → `text/xml`、`/` `/terms` `/privacy` の絶対 URL。
  - `/sample/kaito-tsukurukun-sample.pdf` → `application/pdf`。
  - `/og.png` → 1200×630 の画像(**Codex で作った OG 画像を `public/og.png` に置いてから**反映する)。
- [ ] OGP の見え方: [X Card Validator](https://cards-dev.twitter.com/validator) と LINE で `https://kaito-tsukurukun.com/` を貼り、
      タイトル・説明・画像が出る。キャッシュが古いときは validator で再取得する。
- [ ] 紹介ページの動画が無音で自動再生される。「サンプル PDF をダウンロード」で `サンプル問題用紙.pdf` の名前で保存される。

初回公開のときだけ行うユーザー作業:

- [ ] **Google Search Console** にプロパティ(`kaito-tsukurukun.com`。DNS の TXT レコードで所有権確認)を登録する。
- [ ] Search Console の **サイトマップ** に `https://kaito-tsukurukun.com/sitemap.xml` を送信する。
- [ ] Search Console の **URL 検査** で `https://kaito-tsukurukun.com/` を検査し、「インデックス登録をリクエスト」する。
      (ブランド名「解答用紙つくるくん」で公式が出るまで数週間。一般語は月単位で後追い)
- [ ] note 記事(https://note.com/basio0916/n/n1ebe1dbad536)のツール URL とサンプル PDF の配布リンクを、
      `https://kaito-tsukurukun.com/` と `https://kaito-tsukurukun.com/sample/kaito-tsukurukun-sample.pdf` に差し替える。
- [ ] Qiita 記事のツール URL が `https://kaito-tsukurukun.com/` を指していることを確認する。
- [ ] X で「トップが紹介ページになり、アプリは /app から」を1本告知する(ブックマークが `/` の既存ユーザー向け)。

### アカウントまわり

- [ ] **カスタム SMTP が設定されている**(内蔵メールのままだと上限で届かなくなる)。
- [ ] 新規登録 → 確認メール(**日本語**)が届く → リンクを開く → ログインできる。
- [ ] 確認メールが**迷惑メールに入らない**(Gmail とキャリアメールで確認)。
- [ ] ログインすると、ログイン前にこのブラウザで作ったテストが引き継がれ、
      「N件をアカウントに引き継ぎました」が出る。
- [ ] **別のブラウザ**で同じアカウントにログインすると同じ一覧が開ける。
- [ ] ログアウトすると一覧が空になる(このブラウザにデータが残らない)。
- [ ] 未ログインで2件目を作ろうとすると、アカウント作成の案内が出る
      (初回のサンプルは件数に含めない)。
- [ ] `/terms` `/privacy` が未ログインで読める。
- [ ] 退会すると、同じメールアドレスでログインできず、保存されていたテストが消えている。

---

## ⑥ トラブルシュート

- **500(抽出に失敗しました)**: `ANTHROPIC_API_KEY` が未設定、または Anthropic 側の
  支出上限に達している可能性。Vercel の環境変数と Workspace の Spend limit を確認する。
- **413(PDFが大きすぎます)**: PDFのデコード後サイズが上限 3MB を超えている。上限の根拠は
  Vercel関数のリクエストボディ上限 4.5MB(base64で1.33倍になる)。通常はクライアント側が
  超過分を画像に焼き直してから送るため(`src/pdf/rasterize.ts`)ここには到達しない。
  到達するのは焼き直しても収まらない場合＝ページ数が多すぎる場合(目安16ページ)。
- **300秒でタイムアウト**: 大問数が多い等で実行時間が超過。ページ数の少ないPDFで試す
  (Vercel の関数上限は `vercel.json` の `maxDuration` = 300 秒)。
