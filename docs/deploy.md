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
- `vercel.json` は `api/extract.ts` の `maxDuration` を 60 秒に設定済み。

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
5. `vercel.json` により `api/extract.ts` の実行時間上限は 60 秒に設定される。
   - Hobby(無料)プランでも 60 秒までは使える前提。抽出は大問ごとの詳細取得を
     並列(Promise.all)で行うため、通常はこの範囲に収まる。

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

## ⑤ デプロイ後の動作確認チェックリスト

本番URL(Vercel が払い出す `https://kaito-tsukurukun-***.vercel.app` 等)で確認する。

- [ ] トップでエディタ(作成画面)が表示される。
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

---

## ⑥ トラブルシュート

- **500(抽出に失敗しました)**: `ANTHROPIC_API_KEY` が未設定、または Anthropic 側の
  支出上限に達している可能性。Vercel の環境変数と Workspace の Spend limit を確認する。
- **413(PDFが大きすぎます)**: PDFのデコード後サイズが上限 3MB を超えている。PDFを軽くする。
- **60秒でタイムアウト**: 大問数が多い等で実行時間が超過。ページ数の少ないPDFで試す
  (Vercel の関数上限は `vercel.json` の `maxDuration` = 60 秒)。
