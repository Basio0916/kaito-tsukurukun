## Context

- `Block`(`src/model/types.ts`)は type / n / nStart / nEnd / prefix / suffix / count / colLen / kanten / low / reviewed を持ち、配点のフィールドは無い。`EditorDoc.version` は 1。
- 抽出スキーマ `ExAnswerField.points: number | null`(`src/model/schema.ts`)は存在するが、`importExtraction.ts` の `toBlock` が写していない。`docs/schema-v0.4.md` の決定事項「配点は nullable で保持、v1 では表示機能に昇格させない」を、この change で「持つ・入力する・集計する」まで進める(印字はまだ)。
- 保存は `SavedTest { doc, config }` を JSON のまま(localStorage / Supabase jsonb)。中身の解釈はアプリ側の責務。省略可能フィールドの追加なら version を上げずに読める。
- `reducer.ts` の `blockFromTemplate` が「前のブロックから引き継ぐ値」を決めている(prefix/suffix/low/reviewed はリセット)。
- 詳細ペイン(`DetailPane.tsx`)は `onUpdate(id, { block: Partial<Block> })` で更新する。ツリーペイン(`TreePane.tsx`)は大問ごとにノードを描く。
- 見積もりに関わる規模: 一枚の紙面で解答欄は数十。集計は毎描画で全走査してよい。

## Goals / Non-Goals

**Goals:**
- 配点を Block の一級フィールドにし、入力・取り込み・集計を通す。
- 集計を React 非依存の純関数にして、後続(観点集計表・大問小計の帯・色分け)がそのまま使えるようにする。
- 既存データを壊さない。

**Non-Goals:**
- 紙面への印字(数字・濃淡・凡例)、大問小計の帯、観点集計表の描画 → `sheet-styling`。
- 満点の設定と検算の警告 → 出さない(小テストなど満点が違う紙面がある)。
- 小数点の配点、解答 1 つあたりの配点(記号 3 問で 6 点、はブロックに 6)。

## Decisions

### 1. `points` は省略可能な `number | null`。version は上げない
- 決定: `Block.points?: number | null`。`undefined`(旧データ)と `null`(明示的に未設定)を同義に扱う。`defaultBlock()` は `null`。
- 理由: 省略可能フィールドの追加は既存 JSON をそのまま読める。version を上げるとローカル・リモート・下書き(`draft.ts`)の全経路に移行コードが要り、得るものが無い。
- 代替: version 2 + 移行。将来フィールドの意味を変えるときの手段として取っておく。

### 2. 値域は非負の整数。入力欄は「空欄=未設定」
- 決定: 入力欄は数値。空文字は `null`、それ以外は `Math.max(0, Math.round(n))`。上限は設けない(紙面上の合計は先生の責任)。
- 理由: 国語の定期テストの配点は整数がほぼ全て。小数を許すと集計・表示・DB の全部で桁の扱いが要る。
- 代替: 小数 1 桁を許す。要望が出たら値域だけ広げればよく、型は変わらない。

### 3. 親ノードは配点を持たず、子の合計を表示する
- 決定: `QNode` の配点は「自身が block を持つならその points、子を持つなら子の合計」。親に入力欄を出さない。
- 理由: 親にも値を持たせると、子を編集した時の同期が要る(二重管理)。schema-v0.4 でも points は answerField 側にある。
- 帰結: 大問(section)の小計 = その questions の再帰合計。全体 = sections の合計。

### 4. 集計は `src/model/points.ts` の純関数
```ts
sumPoints(nodes: QNode[]): number                       // 未設定は 0 として足す
countUnset(nodes: QNode[]): number                      // block を持ち、points が null/undefined、type !== "break"
sectionTotals(doc): Array<{ id, label, total }>
totalPoints(doc): number
pointsByKanten(doc): Record<Kanten, number>
```
- 理由: TreePane の表示、後続の帯・集計表、将来の採点集計シートが同じ関数を使う。React 非依存(`src/model` の eslint 制約)。
- 未設定を 0 として足すのは「合計を見て気づける」ため。未設定数を別に出すことで、0 点と未設定を区別できる。

### 5. 表示の場所
- ツリーペイン: 大問行のラベル横に「小計 N」。ペイン末尾(常時見える位置)に「合計 N / 未入力 M」。
- 詳細ペイン: ブロック編集の「観点」の隣に「配点」欄。親ノード選択時は「配点 N(子の合計)」を読み取り専用で表示。
- 理由: 合計は入力の結果を確かめるためのものなので、入力欄(詳細)ではなく一覧(ツリー)側に置く。

### 6. 雛形・複製・AI 取り込み
- `blockFromTemplate` は `points` を **引き継ぐ**(type / n / count / kanten と同じ扱い。prefix / suffix / low / reviewed だけリセット)。同じ配点の解答欄が続くこと(記号 2 点 × N など)が多く、毎回入れ直すのは手間。入れ忘れが「前と同じ点」として紛れ込むリスクは、ツリーの合計と小計を見て確かめる運用で受ける(未設定数の表示は「まだ入れていない欄」の把握用として残す)。
- 複製はそのまま(同じ内容を持つ、が要件)。
- import: `points: af.points ?? null`。0 は 0 として保持(`??` なので null だけが未設定)。

## Risks / Trade-offs

- [`sumPoints` が未設定を 0 として足すため、合計だけ見ると入れ忘れに気づかない] → 未設定数を必ず隣に出す。
- [記号ブロック(count>1)の配点の意味が「ブロック全体」であることが伝わらない] → 入力欄のラベルを「配点(このブロック全体)」にする。
- [旧データで `points` が `undefined` のとき、`x.block.points === null` の比較で漏れる] → 判定は `== null` に統一し、`points.ts` に閉じ込める。

## Migration Plan

- データ移行なし。デプロイするだけ。ロールバックしても `points` を含む JSON は無視されるだけで壊れない。

## Open Questions

- ツリー末尾の「合計 / 未入力」の見た目(常時表示か、未入力がある時だけ強調するか)は実装時に妻の反応で決める。要件は「表示する」まで。
