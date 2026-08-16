# 設計決定記録(実装計画前のブレスト結果)

2026-07-05 のブレストで決定した実装方針。CLAUDE.md の「絶対に守る設計原則」7項、React + TypeScript、ブラウザ印刷一次方式、「エディタが主・AI抽出は初期値供給」は決定済みの前提であり、本書では再議論しない。

---

## 決定事項

### 1. TSデータモデル: EditorDoc を正本とし、抽出スキーマとは別型 + 一方向import変換

- エディタ内部表現 **`EditorDoc`**(editor-mock.jsx の sections / Q / block を型固めしたもの)を製品の正本とする。
- AI抽出の **`ExtractionResult`**(schema準拠)からは **一方向のimport変換関数1つ** で `EditorDoc` に流し込む。逆方向(export)は持たない。
- 型を分ける理由: mock のブロックは既にレイアウト・編集指向の射影として分化している(`kanji_reading`/`kanji_writing` の統合、`endpoints` のトップレベル化、字数の `n` 一本化)。この分化は「エディタが主・AIは初期値供給」の構造そのものであり、型構造にもそれを写す。
- **schema は v0.4 に改版し、AnswerField に `kanten`(観点)を追加**する:
  - `kanten: "knowledge" | "thinking" | null` — AIが問題の性質から知技/思表を推定して出力する。
  - import 時に null の場合は解答欄タイプからのフォールバック規則で初期値を補う(kanji_* / choice / term / fill_in / ordering → knowledge、description / composition / extraction → thinking)。
- confidence < 0.85 → `low` フラグへの投影は import 時に行う。「確認済み」状態(`reviewed`)はエディタ側だけが持ち、AI由来の confidence 値は書き換えない。
- エディタ文書の保存形式は `EditorDoc` のJSONシリアライズとし、`version` フィールドを持たせる(将来の形式変更に備える)。

### 2. レンダラ: DOM絶対配置

- 線分1本 = `position: absolute` の div。SVG / Canvas は不採用。
- 決め手: ①CSS `writing-mode` による縦書き文字が最も確実(SVGの縦書き `<text>` はブラウザ間で不安定、Canvasは1字ずつ手動)②ブラウザ印刷でベクタ品質 ③クリック判定がDOMイベントで自然 ④mockのまたぎ描画が既にこの方式。
- クリック判定は、線分とは別レイヤの **ブロック単位の透明ヒット領域div** で行う(エンジンが出力する regions を置くだけ)。

### 3. パッキングエンジンIF: 純関数 + 無次元整数座標

```typescript
function layoutSheet(doc: EditorDoc, config: LayoutConfig, scale: Scale): SheetLayout
```

- **純関数・DOM/React非依存**。Node単体でテスト可能にする。
- 入力はフラット化済みブロック列ではなく**ツリーごと**渡す(祖先ラベルの表示判断はパッキング内で行うため。原則5)。`flattenLeaves` はエンジン内部関数。
- **座標系は無次元整数**。`Scale`(cellUnits / lineUnits / labelUnits 等)を入力で注入し、全出力座標を整数で返す:
  - **F10 以降は画面・印刷とも `printScale`(1単位 = 0.05mm)の単一座標系に統一**(旧 `screenScale`=1単位1px は退役)。印刷は座標を CSS mm 単位で置く(ベクタなので実寸10.000mmが正確に出る)。画面は同じ座標を SVG インク層で描き、外形に px 幅(unit × 0.05mm × `PX_PER_MM` × zoom)を与える。レイアウトが画面/印刷で完全一致(WYSIWYG)し、旧スケールの列幅0.6mm差に起因する画面側の偽オーバーフロー警告が消える。
  - 整数pxスナップは初期の DOM 描画時代の手段であり、その役目は単一座標系レンダリング(インクはSVGの単一ラスタパス。画面でも h/v の独立丸めによる接合突き出しが発生しない=F9印刷→F10画面に適用完了)に引き継いだ。
  - エンジンは1つ、丸め誤差の混入経路がゼロ、テストは整数比較で厳密。
- 出力 `SheetLayout` は描画層が「置くだけ」の完成品:

```typescript
interface SheetLayout {
  segments: Segment[];   // 罫線: {x1, y1, x2, y2, style: "solid" | "dashed"}
  texts: Text[];         // ラベル・固定印字・始終マーカー・タイトル等: {rect, content, writingMode, kind}
  shades: Rect[];        // 網掛け(知技ラベル + 観点表マス)。線より背面に描く
  regions: HitRegion[];  // クリック判定: {blockId, rects[]} またぎブロックは複数矩形
  meta: { H: number; totalColumns: number; overflow: { exceeded: boolean; byUnits: number } };
}
```

- 観点別点数記入欄は原則通りエンジン内で units の射影として計算し、**同じ segments / shades / texts に混ぜて出力**する(描画層に観点表専用ロジックを持たせない)。
- **F6(枠融合)での原則6の再解釈**: 禁止対象は「同一線分の平行重ね(=線が太る)」であり、**直交する角の重なり(横線が縦線の位置まで伸びて角で交差する)は許可**する。実線の横線は右辺から左隣の縦線位置まで(len=cell+line)張り、角の白抜け(継ぎ目)を潰す。点線区切りは縦線間のみ(灰点線を黒縦線に重ねない)。piece/unit/観点マスの隙間は 0 に融合し、継ぎ目の縦線・境界の横線は片側(右側/上側)が1本だけ所有する。
- **F7(正規化層)での原則6の再々定義**: 「所有者が1つ」を **emitter が正確な端点を出すこと** から **正規化後の出力に同一線分が1本しか無いこと** へ移す。各 emitter は「だいたいの端点」(縦線間 len=cell+line、または全幅)で線分を出してよく、`normalizeSegments(segments, line)` が layoutSheet の最終段で ①同方向マージ(solid かつ同 kind・同クロス座標で区間が重複/隣接する線分を union で1本化。dashed は対象外)②h 端点スナップ(各 solid h の両端を、その端点近傍 ±line にありかつ h の y を跨ぐ solid v の外縁 — 右端=v.x、左端=v.x+line — へスナップし、不足は延長・過剰はクリップ)を行う。これにより emitter から「近傍を知って端点を手調整」する個別分岐(F6 の最左 +line 延長、rubric の len=w-line 等)を排除し、端点誤差・重複を正規化層が吸収する。v は emit されたまま(全高所有の現ルール維持)、dashed は縦線間精度をそのまま通す。境界の一本化(sectionHead 帯↔列群、またぎ帯↔本体の平行二重線の解消)は emit 段で bodyY / y0 を境界線に一致させ、重なった境界線を正規化層が1本へ畳むことで実現する。内側矩形(網掛け・セル/テキスト)は `innerX`/`innerW`(線の内縁から内縁)で単一ソース化し、融合で共有 v になった箇所でも網掛けが線に密着する(白帯根絶)。

### 4. スクリーンショット検証ループ: 3層構成

1. **エンジン単体テスト(Vitest、ブラウザ不要)**: case01 の `SheetLayout` 全体のJSONスナップショット(整数比較で flaky ゼロ)+ 不変条件テスト(同一座標の線分が2本ない / 全ブロックが列高Hに収まる / またぎ以外でブロック非分割、等)。
2. **線分インク照合(Playwright、機械判定)**: レンダリング→スクショ→エンジンが出した**各線分の座標位置に実際にインク(暗ピクセル)があるか**をピクセルサンプリングで照合(中点+両端付近)。既知バグ「下枠線がたまに消える」の直接検出器。全面ピクセル比較と違いフォント差の影響を受けず、どの線分が消えたかまで特定できる。
3. **目視比較(人間/Claude)**: case01 のレンダリング結果と `eval/case01/teacher-made.pdf` のラスタ画像を並置した比較画像を生成するスクリプトを用意し、目視レビューする。お手本は手作りExcel由来で寸法が製品と一致しないため、自動比較ではなく意味的一致(列の並び・ラベル位置・またぎの形)の確認に使う。

- baselineスクショとの全面ピクセル回帰(`toHaveScreenshot`)は**採用しない**(フォント環境依存とbaseline更新コストのため)。必要になった時点で追加を再検討。

### 5. プロジェクト構成

- **Vite(react-ts)+ Vitest + Playwright**。Next.js は不採用(Phase 0 はローカル完結・静的配信。AI抽出のAPIプロキシは Phase 1 でサーバーレス関数を追加すれば足りる)。
- ディレクトリは設計の層分離をそのまま写す。依存方向: `editor → render → engine → model`(逆流はlintで禁止):

```
src/
  model/    — EditorDoc型、schema v0.4型、import変換(ExtractionResult→EditorDoc)
  engine/   — layoutSheet 純関数(無次元整数座標)。DOM/React import 禁止
  render/   — SheetLayout→DOM絶対配置(置くだけ)。SheetView コンポーネント
  editor/   — 3ペインUI(ツリー・詳細フォーム・ツールバー)
tests/      — エンジンスナップショット、不変条件
e2e/        — Playwright(インク照合、比較画像生成)
```

- **状態管理は React 標準のみ**: `useReducer` + 単一immutableドキュメント。mock の操作(update / removeLeaf / addChild / makeParent…)をそのままアクション化する。外部状態管理ライブラリは入れない。

### 6. ブレストで拾った追加論点

- **永続化(Phase 0 に含める)**: localStorage への自動保存(デバウンス付き)+ `EditorDoc` JSON のファイルエクスポート/インポート。作りかけの消失は妻専用ツールとして致命的なため。
- **並べ替えUI**: Phase 0 はツリー内の上下移動ボタン。
- **Undo/Redo**: reducer + 単一ドキュメントという「後付け可能な構造」だけ整え、実装自体は Phase 0 の実運用フィードバックで判断。
- **フォント**: Phase 0 はシステムフォントスタック(ヒラギノ明朝 / 游明朝)。スクショテストはローカル実行前提なので安定。
- **印刷ビューの分離**: 印刷時は同じ `layoutSheet` を mm 系 Scale で呼び直した別レンダリングを `@media print` で出す。画面プレビューのpx版をそのまま印刷しない。
- **寸法定数表**: 列高H導出式に入るヘッダ帯・氏名欄幅・観点欄高さの正確なmm値が未定義。実装前に `teacher-made.pdf` から採寸して定数化するタスクを設ける。

### 7. デプロイとAPIキー保護(Vercel)

- **ホスティングは Vercel**。Vite の静的ビルド + `/api` のサーバーレス関数。
- **Anthropic APIキーはクライアントに一切置かない**。キーは Vercel の環境変数(サーバー専用)にのみ存在し、サーバーレス関数 `/api/extract` がプロキシとして Anthropic API を呼ぶ。クライアントは「PDFをPOST→JSONを受け取る」だけで、バンドルにキーが物理的に存在しないため、リバースエンジニアリングで漏れる経路がない。
- **`VITE_` プレフィックス禁止(キー系)**: Vite の `VITE_` 付き環境変数はビルド時にクライアントバンドルへ埋め込まれる。キー・シークレット類に `VITE_` を付けることを命名規約として禁止する。
- **エンドポイント悪用対策は土台のみ(案A)**:
  1. Anthropic コンソールのワークスペース支出上限(最後の防波堤)
  2. リクエストのPDFサイズ上限
  3. IPベースのレート制限
- 2フェーズ抽出は処理に数十秒かかりうるため、Vercel 関数の実行時間上限(`maxDuration`)への対処(引き上げ or ストリーミング応答)を実装時の前提に置く。

### 8. 名称: 解答用紙つくるくん(2026-07-06 改名)

- 旧称「トアン(答案)」は、「答案」が問題と解答が一体のものを指すニュアンスが強く、解答用紙(記入用の紙)を作る本サービスとずれるため、GitHub push 前に改名。
- 機能説明系の命名を採用(名前だけでツールの内容が伝わることを優先)。「国語」は名前に含めず、タグライン「国語の縦書き解答用紙をかんたん作成」で特化を補う(2026-08-16に「中学」を外した。理由は requirements §0.5)。
- リポジトリ名・URLスラッグは `kaito-tsukurukun`。localStorage キーは旧キー(`toan:doc`)からの読み込みフォールバックを残す。

---

## 保留事項(いま決めない)

| 項目 | 判断時期・条件 |
|---|---|
| Undo/Redo の実装 | Phase 0 の実運用で必要性を判断(構造は準備済み) |
| ドラッグ&ドロップでの並べ替え | 上下ボタンで不足を感じたら |
| Webフォント同梱 | Phase 1(Web公開)時に再検討 |
| 全面ピクセル回帰テスト | 3層構成で漏れる退行が実際に起きたら |
| 1列に観点の異なる設問が縦積みされた場合の代表規則 | 既存保留(requirements §5.3)。Phase 0 実運用で確認 |
| カラムまたぎ末尾の孤児列バランス / マーカー高さ誤差 / 大問ラベル重複補正 | 既存の残課題(CLAUDE.md)。実装着手時に個別判断 |
| 紙面に収まらない時の詳細挙動 | 既存方針(requirements §6)。Phase 0 で確定 |
| 悪用対策の強化(Turnstile / 招待コード) | 利用が広がる・支出上限やレート制限に実際に当たったら再検討 |

## 追随タスク(この決定から発生する作業)

1. `docs/schema-v0.3.md` を v0.4 に改版(`kanten` 追加、決定事項1の内容を反映)。
2. `docs/extraction-prompt.md` に kanten 抽出の指示を追記。
3. `eval/case01/teacher-made.pdf` からヘッダ帯・氏名欄・観点欄を採寸し、寸法定数表を作成。
4. 実装計画の作成(本書の決定を前提に、CLAUDE.md の実装順序をタスク分解する)。
