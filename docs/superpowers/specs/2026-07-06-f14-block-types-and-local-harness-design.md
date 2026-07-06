# F14 設計: ブロックタイプの統合(5+1種)とローカル抽出実験ハーネス

ステータス: ユーザー承認済み(2026-07-06)。ブレスト結論の記録。

## 背景

- 「書き下し文に直しなさい」のように、字数を明かさずに解答スペースだけを与える問題があり、マスなしの記述枠が必要。
- schema-v0.4 の描画ルール表には元々「description + charLimit なし → 罫線枠」があるが、実装は 8 マスのマス目にフォールバックしていた(積み残し)。ユーザー要望により extraction(全文形式)の字数指定なしも同様にマスなし枠へ。
- 検討の結果、個別タイプを増やすのではなく、**エディタのブロックタイプを見た目(描画ルール)ベースの 5+1 種に統合**する。実装上も描画経路は「端点 / 自由枠 / 記号 / マス目系」の 4 つしかなく、term / extraction / description は完全に同一描画だった。
- AI 抽出の改善実験を API クレジットなしで回すため、手元の Claude Code(サブスクリプション)を使うローカルハーネスを追加する。

## ① ブロックタイプ統合

新体系(内部名 / UI 表示名 / パラメータ):

| 内部名 | 表示 | パラメータ | 旧タイプ |
|---|---|---|---|
| `choice` | 記号 | 解答数 count | choice(不変) |
| `cells` | マス目 | 字数 n・prefix/suffix・count | extraction / description / term を統合 |
| `box` | 自由枠 | 高さ n(マス数換算) | kanji を改称し高さ可変に。マスなし記述はこれ |
| `endpoints` | 端点 | nStart / nEnd | endpoints(不変) |
| `composition` | 作文 | 総字数 n・行字数 colLen | composition(不変) |
| `break` | 改行 | なし | break(不変) |

決定事項:

- **後方互換なし**。未リリースのため旧タイプ名の変換レイヤーは作らない(旧 localStorage / 書き出し JSON は捨てる前提)。
- `box` の prefix / suffix: **印字する**(2026-07-06 改訂。当初は「使わない」としたが、case01 大問六問二の「べからず。」がお手本では枠末尾に印字されており、ユーザー判断で印字対応を追加)。枠の上端に prefix・下端に suffix を固定印字し、高さは `blockCells(box) = (n || 8) + prefix.length + suffix.length`(n は生徒記入部分)。内側の区切り線は引かない。UI(DetailPane)でも box に prefix/suffix 入力を表示する。
- `defaultBlock()` は `type: "cells"`(従来の extraction 相当、n=10 のまま)。
- **AI 取り込みマッピング**(抽出スキーマ側は変更なし):
  - `kanji_reading` / `kanji_writing` → `box`(高さ 4)
  - `extraction`(endpoints 形式)→ `endpoints`
  - `extraction`(全文)/ `description`: charLimit あり → `cells`、**charLimit なし → `box`(高さ 8)**
  - `term` / `fill_in` → `cells`(n 既定 4)
  - `choice` / `ordering` → `choice`
  - 観点の既定は従来どおり**抽出タイプ基準**: kanji_* / choice / ordering / term / fill_in → 知・技、それ以外 → 思・表(kantenFallback を Block 型でなく ExAnswerField.type 基準に変更)
- 描画・パッキングは既存経路の対応替えのみで、**紙面の見た目は変えない**(case01 の既定出力不変をスナップショット + インク照合で担保。ただし「description で charLimit なし」の設問は box に変わるので、case01 に該当があればその差分のみ正当な変化)。
- schema-v0.4.md の描画ルール表を新タイプ名で更新。

## ② ローカル抽出実験ハーネス(Claude Code / サブスク枠)

- `scripts/extract-local.ts`(Node 24 の TS 直接実行): `node scripts/extract-local.ts <PDFパス>` で、本番と同じ 2 フェーズプロンプト(`src/server/extractHandler.ts` のプロンプト構築・寛容パースを export して再利用)を **`claude -p`(ヘッドレス、--model sonnet)** に投げる。PDF は Read ツールで読ませる(--allowedTools を最小限に)。フェーズ 2 は直列でよい(ローカルは時間制約なし)。
- 出力: `eval/experiments/<PDF名>-<連番>/` に ①フェーズ生出力 ②normalize 後の `extraction.json` ③`importExtraction` を通した `editor-doc.json`。ディレクトリは gitignore。
- **暫定インポート(後で削除する前提)**: エディタの「読み込み」ボタンが ExtractionResult 形式(extraction.json)も構造判別で受け付け、`importExtraction` を通して読み込む。コードに「暫定・削除予定」を明記し、残課題に削除タスクを記録。
- 制約(明記): Claude Code の PDF 取り込みは本番 API(document ブロック + caching)と経路が異なるため、**探索用**。プロンプト改善の仕上げ確認は本番 API(smoke-extract)で 1 回流す。
- A/B 比較はプロンプト(コード)を編集して再実行し、出力ディレクトリ同士の diff またはエディタ読み込みの目視で行う。専用比較ツールは作らない(必要になってから)。

## スコープ外

- 旧タイプ名の互換変換
- 抽出プロンプト自体の改善(このハーネスで回す次ラウンドの作業)
- 専用の抽出結果比較ツール
