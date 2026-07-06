# F14(ブロックタイプ統合 + ローカル抽出実験ハーネス)実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ブロックタイプを見た目ベースの5+1種(記号/マス目/自由枠/端点/作文/改行)に統合してマスなし記述枠を実現し、`claude -p`(サブスク枠)でAI抽出実験を回すローカルハーネスと暫定インポートを追加する。

**Architecture:** スペック `docs/superpowers/specs/2026-07-06-f14-block-types-and-local-harness-design.md` の通り。描画経路は既存の4系統(端点/自由枠/記号/マス目系)のまま名前の対応替えのみ。ハーネスは `src/server/extractHandler.ts` のプロンプト構築を export して再利用し、Node 24 の TS 直接実行で動かす。

**Tech Stack:** 既存(Vite+React+Vitest+Playwright)。新規依存なし。`claude` CLI(ローカルのみ、リポジトリは依存しない)。

## Global Constraints

- **後方互換なし**: 旧タイプ名(kanji/term/extraction/description)の変換レイヤーは作らない(未リリース)。
- 紙面の見た目は「charLimitなしの記述/抜き出しが自由枠になる」以外変えない。case01では 大問三問一・大問四①②(1)・大問六問二 の5問のみが正当な差分。
- 既存レイヤーの原則維持: 2層分離 / 線分リスト描画 / ブロック不可分。
- APIキー・課金を使う検証は行わない(ハーネスの実行はサブスク枠の `claude -p` のみ)。
- ゲート: `npm run typecheck && npm run lint && npm test && npm run e2e` 全green。Node 24 必須(`export PATH=/opt/homebrew/opt/node@24/bin:$PATH`)。
- コミットメッセージは日本語、`Co-Authored-By` trailer 禁止。

---

### Task 1: ブロックタイプの5+1種統合

**Files:**
- Modify: `src/model/types.ts`(BlockType/defaultBlock)
- Modify: `src/engine/blocks.ts`, `src/engine/layout.ts`(kanji→box等の対応替え)
- Modify: `src/model/importExtraction.ts`(新マッピング+kantenFallbackをExAnswerField.type基準に)
- Modify: `src/editor/DetailPane.tsx`(タイプ選択とパラメータ表示)
- Modify: `docs/schema-v0.4.md`(描画ルール表を新タイプ名に)
- Test: `tests/` 配下の該当テスト(importExtraction/blocks/layoutスナップショット等)

**Interfaces:**
- Produces: `BlockType = "choice" | "cells" | "box" | "endpoints" | "composition" | "break"`。UI表示名: 記号/マス目/自由枠/端点/作文/改行。
- Produces: `blockCells(box) = n || 8`。box は prefix/suffix 未使用(UI非表示)。
- Produces: importマッピング — kanji_* → box(n=4) / extraction(endpoints形式) → endpoints / extraction(全文)・description は charLimitあり→cells・**なし→box(n=8)** / term・fill_in → cells(n既定4) / choice・ordering → choice。kanten既定は af.type 基準(kanji_*/choice/ordering/term/fill_in → knowledge、他 → thinking)。

**Steps:**
- [ ] `grep -rn '"kanji"\|"term"\|"extraction"\|"description"' src/ tests/ e2e/` で全参照を洗い出す(見落とし防止。eval/*.json はAIスキーマ側なので対象外)
- [ ] TDD: importExtraction のテストを新マッピングで先に書き換え(charLimitなし description/extraction → box(n=8)のケースを追加)、RED を確認
- [ ] types.ts / blocks.ts / layout.ts / importExtraction.ts / DetailPane.tsx を対応替え。defaultBlock は type "cells"(n=10 は現状維持)
- [ ] レイアウトスナップショットを更新(差分が case01 の5問の cells→box 相当のみであることを確認してから `-u`)。furniture 系・pack 系テストの type 文字列も更新
- [ ] schema-v0.4.md の描画ルール表を新タイプ名で更新(「extraction/description + charLimitなし → 自由枠」を明記)
- [ ] ゲート4種 green(ink-check / print-ink-check が新描画でも通ること)。fixture ルートのスクショで大問三問一・大問四が自由枠(内側区切りなし)になっていることを目視確認
- [ ] コミット

### Task 2: 暫定インポート(ExtractionResult 直接読み込み)

**Files:**
- Modify: `src/model/persist.ts`(判別関数)、`src/editor/Toolbar.tsx`(onImport)
- Test: `tests/model/persist.test.ts`

**Interfaces:**
- Consumes: Task 1 の importExtraction(新タイプを出力)
- Produces: `parseImported(text: string): EditorDoc` — EditorDoc 形式(version===1)はそのまま、ExtractionResult 形式(`meta` があり `version` が無い)は importExtraction を通す。**「暫定機能・実験ハーネス用・後で削除」コメントを判別分岐に明記**

**Steps:**
- [ ] TDD: parseImported のテスト(EditorDoc / ExtractionResult / 不正形式→throw の3ケース)→ RED
- [ ] persist.ts に parseImported を実装(既存 parseJson は変更しない)、Toolbar の onImport を parseImported に差し替え
- [ ] ゲート4種 green、コミット

### Task 3: ローカル抽出実験ハーネス(claude -p)

**Files:**
- Modify: `src/server/extractHandler.ts`(プロンプト構築・寛容パースの export 追加。挙動変更なし)
- Create: `scripts/extract-local.ts`
- Modify: `.gitignore`(`eval/experiments/`)、`README.md`(使い方1段落)

**Interfaces:**
- Consumes: extractHandler のプロンプト構築(フェーズ1/フェーズ2)・寛容パース、`src/server/normalize.ts`、`src/model/importExtraction.ts`
- Produces: `node scripts/extract-local.ts <PDFパス>` → `eval/experiments/<PDF名>-<連番>/` に `phase1-raw.txt` / `phase2-<大問>-raw.txt` / `extraction.json` / `editor-doc.json`

**Steps:**
- [ ] extractHandler からプロンプト構築関数と寛容パースを export(純リファクタ。既存テストが変更なしで通ること)
- [ ] scripts/extract-local.ts: `claude` CLI 存在確認(無ければ手順表示 exit 1)→ フェーズ1を `claude -p <プロンプト> --model sonnet --allowedTools Read --output-format text` で実行(プロンプト先頭で PDF の絶対パスを Read するよう指示)→ アウトラインをパース → 大問ごとフェーズ2を直列実行 → normalize → extraction.json / editor-doc.json を出力。パース失敗は生出力を保存した上でエラー表示
- [ ] .gitignore に `eval/experiments/` を追加。README に使い方と制約(取り込み経路が本番APIと異なる探索用。仕上げ確認は `scripts/smoke-extract.mjs`)を追記
- [ ] スモーク: `node scripts/extract-local.ts eval/smoke/sample-question.pdf` を1回実行し、extraction.json が normalize を通り editor-doc.json がエディタで読めるものになることを確認(claude CLI が使えない環境ならその旨を報告し、手順の妥当性確認まで)
- [ ] ゲート4種 green、コミット

---

## 残課題(このラウンドの記録)

- **暫定インポート(Task 2)の削除**: 実験フェーズ終了時に parseImported の ExtractionResult 分岐を落とす
- ハーネスでのプロンプト改善ラウンド(A/B)と eval 拡充(case02〜)は次ラウンド
