## Context

- `LayoutConfig` は `paperSize` / `cellSizeMm` / `showRubricBoxes` / `rubricCategories: string[]`。`EditorDoc` は `title` / `gradeLabel?` / `sections`。保存は JSON のまま(localStorage / Supabase jsonb / 下書き)。読み込み時に欠損を補う処理は無い。
- 描画: `layoutSheet` が線分・テキスト・網掛けを出し、`SheetView` は置くだけ。ラベルセルは `emitCol` / `emitSpan` の `TextItem(kind: "label")`。下帯は `emitRubric`(section ごとの `UnitProj[]` から列ごとの疎マス、2 行固定、下端アンカー)。右帯は `emitFurnitureRight`(タイトル 1 列・氏名欄=学年/組/号/氏名の固定並びと枠・「計」ボックス・観点ラベル)。`titleW = 1.2c`、`nameW = 1.6c`(`scale.ts`)。
- `SheetView` の縦書きフォントサイズは `t.w × 係数`(nameBox は 0.38、他は 0.6)。字間 `letterSpacing` は nameBox のみ。
- `question-points` 後: `Block.points`、`points.ts`(`sectionTotals` / `totalPoints` / `pointsByKanten` / `countUnset`)。
- 原則: 線分リスト・所有者 1 つ、実寸固定・容量可変。妻の第一印象「今のレイアウトがいい」を壊さない(既定値で従来と同じ紙面)。

## Goals / Non-Goals

**Goals:**
- 6 つの設定(配点の数字・下帯の種類・計の分母(自動)・観点別合計・氏名欄フリー入力・文字サイズ 2 つ)を、既定値で従来どおりの紙面のまま足す。
- 設定はすべて `LayoutConfig` / `EditorDoc` の省略可能フィールドで、読み込み時の正規化 1 か所で吸収する。

**Non-Goals:**
- 型・ギャラリー・プリセット。左帯・反転帯・枠線種・配点の網掛け・凡例・ヘッダ項目・case02。
- 配点の数字の位置の選択(右下に固定)。

## Decisions

### 1. データモデル(すべて省略可能。version 据え置き)
```ts
type SizeStep = "s" | "m" | "l";
interface LayoutConfig {
  paperSize; cellSizeMm; showRubricBoxes; rubricCategories;   // 現行
  showPoints?: boolean;                 // 配点の数字。既定 false
  rubricBandMode?: "columns" | "sections"; // 下帯。既定 "columns"(showRubricBoxes=true のときだけ意味を持つ)
  showKantenTotals?: boolean;           // 観点別合計欄。既定 false
  titleSize?: SizeStep;                 // 既定 "m"
  nameSize?: SizeStep;                  // 既定 "m"
}
interface EditorDoc {
  version: 1; title: string;
  gradeLabel?: string;                  // 旧。読み込みで nameText に吸収し、以後は書かない
  nameText?: string;                    // 氏名欄のフリーテキスト。既定は gradeLabel から組み立てる
  sections;
}
```
- `showRubricBoxes` はそのまま(オンオフ)。`rubricBandMode` を別フィールドにするのは、既存の `deriveH` / metrics `rubric_on` / e2e fixture / Toolbar を触らずに済ませるため。
- `nameText` の既定: `${gradeLabel ?? "三年"}　　組　　　号　氏名　　　　　　　　`(組の前 2・号の前 3・氏名の前 1・後 8 マス。現行の記入幅にできるだけ近い形。ユーザー指定)。`normalizeDoc` が `nameText` 欠損時に組み立てる。以後 `gradeLabel` は読むだけで書かない(残しても害は無い)。
- version を上げない: 省略可能フィールドの追加と既定値補完のみで、旧アプリが新データを読んでも無視するだけ(氏名欄が旧表示に戻るだけ)。

### 2. 読み込みの正規化は 1 か所
- `src/model/normalize.ts`: `normalizeLayoutConfig(raw)` / `normalizeDoc(raw)` / `hydrateSavedTest(raw)`。`localTestStore.get/list`、`remoteTestStore.get/list`、`draft.loadDraft`、`bootstrap`(旧単一スロット)がこれを呼ぶ。書き込み側は触らない。
- 理由: 経路が 3 つあり、呼び忘れが一番の事故。組み立てを 1 関数に閉じ込め、3 経路のテストで押さえる。

### 3. 配点の数字: ラベルセルの右下に `TextItem(kind: "points")`
- 出す場所: そのブロック自身のラベル(`emitCol` の pieces の最後のラベル = 深さ最大、`emitSpan` の群ラベル)。祖先ラベル(`pre`)には出さない。
- 描画: `TextItem { kind: "points", x, y, w, h(= s.label), content: "3", vertical: false }` を同じセル矩形で出し、`SheetView` は `kind === "points"` のとき `alignItems: flex-end; justifyContent: flex-end; fontSize: h × 0.35` で右下寄せ。ラベル帯の高さは変えない(数字はラベル文字の約半分)。
- 未設定(`points == null`)は出さない。`showPoints=false` なら emit しない。

### 4. 下帯の大問ごとモード: `emitRubric` の射影を大問で束ねる
- 現行の `emitRubric(projs: UnitProj[])` は section ごとに呼ばれ、unit(列)ごとにマスを描く。大問モードでは section の `projs` を 1 つの幅(右端 unit の x 〜 左端 unit の左辺)に束ね、その section に存在する観点の行だけマスを 1 つ描く(混在の判定は `projs` の kanten の和集合)。
- 分母: `sectionKantenTotals(doc)`(`points.ts` に追加。section id × kanten → 合計)。その section に配点が 1 つも無ければ空文字。テキストは `TextItem(kind: "rubricDenominator")` をマスの中央やや右に(「/10」)。
- 高さ・y は現行と同じ(2 行・下端アンカー)。`deriveH` は変わらない。所有者ルール(row0 が row1 との境界を所有、隣接 unit の共有 v)は section 単位に単純化されるだけ。
- 代替: 列ごと+大問ごとを両方描く。高さが増えて H が減る。ユーザー判断で「切替」に決定。

### 5. 「計」の分母と観点別合計欄
- 「計」ボックス(2.4c × 1.8c、右下)は現行のまま。`totalPoints(doc) > 0`(= 配点が 1 つでも入っている。0 点だけの紙面は考えない)なら `TextItem(kind: "denominator")` で「/100」を箱の右下寄りに小さく。
- 観点別合計欄(`showKantenTotals`): 「計」の上に観点数ぶんのボックス(2.4c × 1.0c)を縦に積む。各ボックスに観点名(左上に小さく。現行の観点ラベルの流儀)と分母(「/41」)。分母は `pointsByKanten(doc)`、無ければ空。タイトルの縦の高さ(`contentH` からボックス群を引いた残り)がそのぶん縮む。
- 現行の観点ラベル(氏名欄の下、観点表の各行に対応)は列ごとモードのときだけ出す。大問ごとモードでは合計欄マスの中に観点名を出さない(下帯の行位置で分かる)。→ 実装時に妻に見せて、行ラベルが要れば右端に残す。

### 6. 氏名欄のフリーテキスト
- `emitFurnitureRight` の氏名欄部分を、`nameText` を 1 本の `TextItem(kind: "nameBox", vertical: true)` として出し、現行どおり枠(v 2 本・h 上下)で囲う。枠の高さ = 文字数(末尾のスペースを含む)× 1 文字の高さ(`nameW × 0.38 × 行送り`)。項目間の区切り線は出さない(スペースが区切りの役目)。`contentH` を超える長さはクリップし、枠も `contentH` で止める。
- `SheetView`: `white-space: pre` で全角スペースを潰さない。字間は現行の nameBox と同じ。
- 学年ラベルの入力欄(Toolbar)は「氏名欄」入力(1 行テキスト)に置き換える。AI 抽出の `meta.grade` は `nameText` の先頭に写す(`importExtraction`)。

### 7. 文字サイズ 大中小
- 倍率: s=0.8 / m=1.0 / l=1.25。`titleW`・`nameW` にそれぞれ掛ける(`Scale` に `titleW(size)` / `nameW(size)` を持たせるか、`layoutSheet` 側で掛ける)。フォントサイズは `SheetView` が `t.w` 基準で決めているので、幅を広げれば自動で大きくなる。
- 帯が広がるぶん `x` の開始位置がずれ、列数が減る(overflow 判定は現行のまま効く)。

### 8. UI(Toolbar)
- 「氏名欄」テキスト入力(学年入力を置き換え)、「配点を印字」チェック、「観点欄」の隣に「列ごと / 大問ごと」のラジオ(観点欄オフのときは無効)、「観点別合計」チェック、「タイトル文字」「氏名欄文字」の 大中小。
- 既定値のままなら紙面はほぼ従来どおり(氏名欄の内部区切りが無くなり、枠の高さが文字数基準になる点だけが差)。

### 9. 計測
- `printProps` に `show_points`(bool)/ `rubric_band`("columns" | "sections" | "off")/ `kanten_totals`(bool)/ `title_size` / `name_size`("s" | "m" | "l")。`events.ts` の許可リストに追加。DB 変更なし。`usage.sql` の `print_settings` に列を足す。

## Risks / Trade-offs

- [フリーテキストが長すぎて `contentH` を超える] → 文字と枠を `contentH` でクリップし、Toolbar に「氏名欄が長すぎます」の注記。要件は「先生が短くする」。
- [既定値のインクが現行と変わる(氏名欄の内部区切りが消え、枠の高さが文字数基準になる)] → ink-check 系の期待値を氏名欄ぶんだけ更新する。エンジン検証は座標網羅なので差分は機械的に特定できる。
- [大問ごとモードで観点の行ラベルが無く、どの行が知技か分からない] → 実装時に妻に見せ、要れば右端に行ラベルを残す(§5)。
- [`rubricBandMode` を `showRubricBoxes` と別に持つ二重管理感] → 既存経路を触らないための割り切り。将来まとめたくなったら normalize で吸収できる。
- [配点の数字がラベル文字と重なる(ラベルが 2 文字以上のとき)] → 数字は右下 1/3 の領域に収め、ラベルは中央のまま。重なるケースは実装時に見て、必要なら数字ぶんラベルを左に寄せる。

## Migration Plan

- スキーマ変更なし。読み込み時の正規化で旧データがそのまま開く。ロールバックしても新フィールドは無視されるだけで、データは失われない(氏名欄は旧表示に戻る)。

## Open Questions(2026-08-17 実物を見て決着)

- **大問ごとモードの行ラベル**(§5) → **要る**。列ごと・大問ごとのどちらでも、右端(氏名欄の下)に観点の行ラベルを出す。
- **配点の数字の大きさ・位置** → ラベルセル右下・ラベルの約 1/3 で問題なし。一方 **分母の数字が小さすぎて読めなかった**ので、「計」・観点別合計欄の分母を下帯の分母と同じ大きさに揃えた(枠の高さ 0.7c 基準)。
- **観点別合計欄の観点名** → 「計」と同じ大きさで、折り返さずに 1 行で出す。「思・判・表」が入るよう欄の高さを 1.0c → 1.4c に広げた。
- **観点の既定の名前** → 「思・表」ではなく **「思・判・表」**(思考・判断・表現)。旧データの「思・表」は読み込み時に読み替える(観点名を編集する UI は無いので、保存値は必ず既定由来)。
- **大問ごとモードの幅** → 大問の幅いっぱいではなく、**その大問の一番左から 2 列分**(1 列しか無い大問はその 1 列)。幅いっぱいの帯は紙面が間延びし、1 列だけでは点数を書く幅が足りなかった。
- **枠に添える文字の寄せ方** → 中央揃えだと文字数で位置が動く(「知・技」だけ中央に寄って見えた)。ラベルは左上に左寄せ、分母は右下に右寄せ(枠との間に 0.15 マスの余白)。配点の数字も右端の罫線に張り付いて見えたので 0.1 マス内側へ。
- **氏名欄の先頭** → 上枠に文字が張り付いて見えたので、半角 1 文字ぶん(1 文字の高さの半分)の余白を空ける。
- **分母の字の大きさ** → 「計」まわりの分母は下帯より一回り大きく、下帯の分母はマスが低いので小さめ(枠の高さの 0.8 倍基準)。枠の幅で字が縮まないよう、収まる幅の見積もりは半角文字を 0.5 文字として数える(そうしないと 1 列の大問だけ字が小さくなる)。
- **観点の行ラベルの字の大きさ** → 「知・技」と「思・判・表」で字の大きさが変わらないよう、長い方が入る幅を確保する。氏名欄の幅で足りなければ、その行(観点表の高さ)では空いている紙の右端側へ帯を広げる。
- **文字サイズ「小」で「計」が解答欄に食い込む** → 原因は「計」ボックスの幅が 2.4c 固定で、帯(titleW + nameW)が小・小のとき 2.24c まで縮むこと。ボックスの幅を**帯の幅で頭打ちにする**(`min(2.4c, titleW + nameW)`)。
