# 解答用紙つくるくん — 中学国語の縦書き解答用紙をかんたん作成

このディレクトリは、設計セッションの成果物一式。Claude Code でリポジトリを起こす際の初期コンテキスト。

## 最初に読む

1. `CLAUDE.md` — 作業の起点。設計原則と実装順序。
2. `docs/requirements-v1.md` — 要件定義。
3. `docs/schema-v0.4.md` — データモデルの正本。

## 中身

```
CLAUDE.md                       作業起点
docs/
  requirements-v1.md            要件定義 v1
  schema-v0.4.md                抽出スキーマ(2層)
  extraction-prompt.md          Sonnet 4.6 2フェーズ抽出プロンプト
prototype/
  layout_engine_v2.py           パッキング試作(TS移植元)
  editor-mock.jsx               作成画面のUI目標イメージ(React・動作確認済み)
eval/
  case01/
    teacher-made.pdf            妻が手作りしたお手本解答用紙(目標画像)
    extraction-raw.json         Sonnet 生出力
    extraction.json             ラベル補正後(エンジン入力)
```

## このセッションで検証できたこと

- Claude Sonnet 4.6 で実問題用紙から構造抽出が実用水準で可能(2フェーズ方式)。
- 2層分離アーキテクチャでお手本に近い解答用紙が決定的に生成できる。
- ブロック不可分 + カラムまたぎでレイアウトの破綻を防げる。
- 作成画面(3ペイン・親子ツリー・実寸固定容量可変・観点欄)のUXがモックで成立する。
- 罫線はCSS borderでなく線分リストで描くべき(モックで4種の描画バグ: 方向依存の欠け/重ね塗りの太り/線分無所有/サブピクセル消失 を踏んで確定)。
- 未解決バグが1件残存(マス目下枠線が稀に消える)。スクショループ整備後の最初の修正対象。

## 次の一歩

`CLAUDE.md` の実装順序に従い、まず TS でデータモデルとレイアウトエンジンを起こし、
`eval/case01/teacher-made.pdf` を目標にプレビューを一致させるところから。

## プロトタイプの再現方法(参考)

```bash
python3 prototype/layout_engine_v2.py eval/case01/extraction.json /tmp/out.html
# /tmp/out.html をブラウザで開く
```

## 使い方

### AI抽出(Phase 1)

問題用紙(PDF)を「PDFから自動作成」で選ぶと、`/api/extract`(Vercelサーバーレス)が
Claude Sonnet 4.6 の2フェーズ抽出を実行し、大問・設問・解答欄タイプをエディタに自動入力します。
AI抽出はあくまで初期値の供給で、確定はエディタで手直しして行います。デプロイ(GitHub + Vercel)と
支出上限の設定手順は `docs/deploy.md` を参照してください。

ローカルでAI抽出を使う場合は、プロジェクト直下に `.env` を作成し、Anthropic のキーを記入します
(`.env.example` を複製)。

```bash
cp .env.example .env
# .env に ANTHROPIC_API_KEY=sk-ant-... を記入
```

`node scripts/smoke-extract.mjs` で dev サーバー経由のライブ疎通スモークを試せます
(キーが無ければ手順を表示して何もしません)。

### ローカル抽出実験(サブスク枠 / API課金なし)

抽出プロンプトを API クレジットを使わずに試すには、手元の Claude Code(サブスク)を使う
`node scripts/extract-local.ts <PDFパス>` を実行します。本番と同じ2フェーズプロンプトを
`claude -p`(Read ツールで PDF を読ませる)に投げ、`eval/experiments/<PDF名>-<連番>/` に
生出力・`extraction.json`・`editor-doc.json` を書き出します(このディレクトリは gitignore)。
`editor-doc.json` はエディタの「読み込み」でそのまま開けます(暫定機能)。
制約: Claude Code の PDF 取り込みは本番 API(document ブロック + caching)と経路が異なるため
**探索用**です。プロンプト改善の仕上げ確認は本番 API 経路の `scripts/smoke-extract.mjs` で1回流してください。

## 印刷

紙面の 8mm 余白はアプリ側(CSS)が持っています。ブラウザの印刷ダイアログでは
「余白: なし」「倍率: 100%」を選択してください(既定の余白や自動縮小を選ぶと紙面が崩れます)。
