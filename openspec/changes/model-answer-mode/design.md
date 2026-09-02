## Context

- `Block`(`src/model/types.ts`)は prefix / suffix(固定印字)・points(配点)を持つが、解答テキストの置き場は無い。保存は `SavedTest { doc, config }` を JSON のまま持ち、省略可能フィールドの追加なら `EditorDoc.version` を上げずに読める(`question-points` と同じ扱い)。
- レイアウトエンジン(`src/engine/layout.ts`)は解答欄を `Run`(セルの並び)に分解し、`cellRuns` / `chunkChars` が「prefix の文字 + 生徒記入の空マス(`null`)+ suffix の文字」の配列を作り、`emitRun` が `null` 以外を `TextItem(kind:"printed")` として出す。列またぎは `chunkChars` が通し番号で配列を切る。固定印字の縦書き字形・字サイズ(`em`)・自由枠の 0.5 マス送りはこの経路で解決済み。
- 描画層(`src/render/SheetView.tsx`)は `layout.texts` を DOM 絶対配置で置くだけ。`kind` ごとに寄せ・字サイズの決め方を持つ。印刷は `PrintSheet` が `printScale` で `layoutSheet` を呼び直す。
- エディタは `App` が state(選択・設定・zoom)を持ち、`Toolbar` / `TreePane` / `DetailPane` に配る。`DetailPane` は `onUpdate(id, { block: Partial<Block> })` で更新する。
- 検証資産: `e2e/ink-check.spec.ts`(全実線のインク照合)、`tests/engine/layout.test.ts` のスナップショット、`e2e/compare.spec.ts`(お手本との並置)。

## Goals / Non-Goals

**Goals:**
- 模範解答を Block の一級フィールドにし、入力・印字・印刷を通す。
- 印字は既存の固定印字経路に相乗りし、**線分・網掛け・領域を一切変えない**ことをテストで固定する。
- 表示切替は UI の state に閉じ、保存形式・紙面設定に漏らさない。

**Non-Goals:**
- AI による模範解答の入力(生成・転記)。
- 模範解答だけの一覧出力、生徒用と模範解答の同時印刷、別解・採点基準欄、模範解答側だけの配点設定(proposal の「やらないこと」)。
- 原稿用紙の句読点ぶら下げ・自動の段落頭 1 マス空け。

## Decisions

### 1. `Block.answer?: Answer` — 種類ごとの欄をひとつのオブジェクトにまとめる
```ts
interface Answer { text: string; start: string; end: string; marks: string[] }
```
- 決定: 省略可能フィールドとして追加。`normalize.ts` で欠損を `{ text:"", start:"", end:"", marks:[] }` に補う。`defaultBlock()` は空の `Answer`。`importExtraction` は触らない。
- 理由: 種類を切り替えても入力が消えないこと(spec「種類を変えても入力は残る」)を、欄を並存させるだけで満たせる。判別共用体にすると切替時の変換が要る。
- `marks` の長さは保存時に固定しない。描画・集計側で `count` に合わせて切り詰め・空文字で埋める(`count` 変更のたびに配列を直す同期を持たない)。
- 代替: 種類別の判別共用体。型は締まるが切替時に値を捨てるか変換するかの分岐が増える。

### 2. 生徒記入部分の「スロット」を 1 か所で作る(`answerSlots`)
- 決定: `src/engine/blocks.ts` に `answerSlots(b, showAnswers): (string | null)[]` を置き、生徒記入部分の配列(長さ = 字数 / 解答数 / 始+終)を返す。`cellRuns` と `chunkChars` はいま `Array(n).fill(null)` としている箇所をこれに置き換えるだけにする。
  - cells / box(またぎ時): `[...answer.text]` を n に切り詰め、足りなければ `null`。
  - composition: 改行で区切り、各段落を `colLen` の倍数境界に揃えて `null` で埋めてから n に切り詰める。
  - endpoints: 始め側 nStart・終わり側 nEnd をそれぞれ同様に。
  - choice: `marks[i]` の先頭 1 文字、無ければ `null`。
  - `showAnswers=false` なら従来どおり全 `null`。
- 理由: 配列の長さを変えないので、列またぎの通し番号・`boxItemCells` との添字対応・`blockCells` の高さ計算がそのまま成り立つ。「線分不変」は構造的に担保される(文字を入れる位置が変わるだけで長さは同じ)。
- 印字文字の `kind` は `"answer"` にし、`emitRun` で「prefix / suffix 由来か answer 由来か」を区別する。`Run.chars` を `{ ch, kind }` にするより、prefix 長と suffix 長から添字で判定するほうが差分が小さい(`cellRuns` の配列は「prefix → 本体 → suffix」の並びが固定)。
- 代替: 別の `answerRuns` を作って `emitRun` の後に重ねる。位置計算が二重になり、またぎで破綻しやすい。

### 3. 自由枠(1 列)は「1 つの折り返しテキスト」、またぎは 1 マス 1 文字
- 決定: `emitRun` の box 経路で、`showAnswers` かつ `answer.text` が空でなく、かつ単一列(`emitCol` から呼ばれる)なら、生徒記入部分(n マス)の矩形に 1 つの `TextItem(kind:"answerFree", em)` を出す。`em` は `fitBoxEm(text, innerW, innerH, emMax)`: `emMax = cell × PRINTED_EM_CELLS`(中サイズ)から始め、`floor(innerW/em) × floor(innerH/em) ≥ 文字数` を満たす最大の `em` を、`em` を 1 unit ずつ下げる決定的探索で求める(下限 `cell × 0.2`。それ以下になる長文は下限で切れる)。描画層は `writing-mode: vertical-rl` で折り返し、`overflow: hidden`。
- またぎの box(`emitSpan` → `chunkChars`)は決定 2 のスロット方式(1 マス 1 文字)に落とす。各列の矩形が別で折り返しの連続性を作れないため。
- 理由: spec「自由枠の模範解答は枠に収まる大きさ」。決定的な算出にしないと画面と印刷で結果が違う恐れがある(描画層の実測に頼らない)。
- 代替: 描画層で `fit-content` を測る。SSR や印刷スケールで再現性が無い。

### 4. `showAnswers` は `layoutSheet` の第 4 引数(オプション)
- 決定: `layoutSheet(doc, config, scale, { showAnswers })`。`LayoutConfig` には入れない。`App` が `viewMode: "student" | "answers"` を state で持ち、`SheetView` 用と `PrintSheet` 用の両方に渡す。
- 理由: 保存対象ではない表示状態を紙面設定に混ぜると、保存・normalize・計測(`show_points` などの印刷プロパティ)に漏れる。
- 印刷イベントの計測プロパティには `answers: boolean` を足す(どちらの側の印刷が多いかは冬の判断材料になる)。

### 5. 色は描画層、印刷は黒
- 決定: `SheetView` に `answerColor?: string` を持たせ、画面は `#1f4e9c`(濃い青)、`PrintSheet` は渡さず既定の INK(黒)。`kind` が `answer` / `answerFree` のときだけ適用。
- 理由: 色は「画面での区別」のためだけで、紙面の情報ではない。グレースケールでスキャンされる正解シートは濃いほどよい。

### 6. 入力欄と集計
- `DetailPane`: `viewMode === "answers"` のとき最上部に「模範解答」セクション。種類ごとに: cells / box / composition = `textarea`(cells / composition は「n / 上限」と超過の赤字)、endpoints = 「始め」「終わり」の `input`、choice = `count` 個の `input maxLength=1`。更新は `onUpdate(id, { block: { answer } })`(既存の `update` アクションで通る)。
- `src/model/answers.ts`(新規・React 非依存): `answerLimit(b)`(種類ごとの上限)、`answerLength(b)`、`isAnswerEmpty(b)`、`isAnswerOver(b)`、`countAnswerStatus(sections) → { unset, over }`。`TreePane`(未入力のしるし)と `Toolbar`(集計)が使う。改行ブロックは数えない。
- 印刷はブロックしない(spec)。

### 7. 印刷タイトル
- 決定: `beforeprint` の購読で `document.title` を差し替えている箇所に、`viewMode === "answers"` なら「(模範解答)」を付ける。

## Risks / Trade-offs

- [固定印字と模範解答で `emitRun` の分岐が増え読みにくくなる] → スロット生成を `answerSlots` に隔離し、`emitRun` は「この添字は prefix / body / suffix のどれか」だけを見る。
- [自由枠の `fitBoxEm` が画面と印刷で違う `em` を返す] → 入力を unit(整数)で受け、探索も整数刻みにする。`printScale` と画面スケールで `cell` が違うため `em` の絶対値は違ってよいが、`em / cell` の比が一致することをテストで確認する。
- [縦書き `vertical-rl` の折り返しで、算出した行数より 1 行多く要る(行間・字幅の丸め)] → `fitBoxEm` の判定に 5% の余裕を持たせ、描画は `overflow: hidden` でクリップする。e2e のスクリーンショットで 40 字のケースを目視する。
- [`marks` と `count` の不一致] → 保存値は触らず描画・集計で切り詰める。
- [模範解答側のまま印刷して生徒に配ってしまう] → 切替の見た目を明確にし(模範解答側では紙の周囲に帯を出す)、印刷タイトルに「(模範解答)」を付ける。ブロックはしない。

## Migration Plan

- 追加のみ。旧データは normalize で空の `Answer` が入る。ロールバックは UI を外すだけで、保存済みの `answer` は無視されるだけ。
