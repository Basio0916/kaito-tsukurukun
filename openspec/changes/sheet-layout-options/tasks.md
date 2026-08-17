## 0. 前提

- [ ] 0.1 `question-points` がアーカイブ済み(`Block.points` と `points.ts` がある)ことを確認する

## 1. データモデルと正規化

- [ ] 1.1 `src/model/types.ts`: `LayoutConfig` に `showPoints?` / `rubricBandMode?` / `showKantenTotals?` / `titleSize?` / `nameSize?`、`EditorDoc` に `nameText?`(`gradeLabel?` は残す)。`defaultLayoutConfig()` に既定値。`SizeStep` 型
- [ ] 1.2 `src/model/normalize.ts`(新規): `normalizeLayoutConfig(raw)`(欠損は既定値)、`normalizeDoc(raw)`(`nameText` 欠損は `gradeLabel` から組み立て。既定「三年　　組　　号　氏名（　　　　　　　　　）」)、`hydrateSavedTest(raw)`。React 非依存
- [ ] 1.3 `localTestStore` / `remoteTestStore` / `draft.loadDraft` / `bootstrap`(旧単一スロット)の読み込みを `hydrateSavedTest` に寄せる(書き込み側は触らない)
- [ ] 1.4 `src/model/points.ts`: `sectionKantenTotals(doc)`(section id × kanten → 合計)を追加
- [ ] 1.5 テスト: `tests/model/normalize.test.ts`(config 欠損 / doc の `nameText` 欠損と `gradeLabel` あり・なし / 不正値)、既存 store テストに「旧形式を 3 経路で開くと同じ結果」、`points.test.ts` に `sectionKantenTotals`

## 2. 描画: 配点の数字

- [ ] 2.1 `src/engine/layout.ts`: `showPoints` のとき、ブロック自身のラベルセル(`emitCol` の最深ラベル / `emitSpan` の群ラベル)に `TextItem(kind: "points")` を同じ矩形で出す。祖先ラベルと未設定には出さない
- [ ] 2.2 `src/render/SheetView.tsx` / `PrintSheet.tsx`: `kind === "points"` を右下寄せ・小さい字で描く
- [ ] 2.3 テスト: `tests/engine/layout.test.ts` に「①に出て問一に出ない」「またぎブロックは群ラベルに 1 つ」「オフなら出ない」「未設定は出ない」

## 3. 描画: 下帯・計・観点別合計

- [ ] 3.1 `layout.ts` `emitRubric`: `rubricBandMode === "sections"` のとき section の射影を 1 マスに束ね、存在する観点の行だけ描き、`sectionKantenTotals` の分母を `TextItem(kind: "rubricDenominator")` で。配点が無い section は分母空。所有者ルール(行境界・隣接 v)は section 単位で
- [ ] 3.2 `layout.ts` `emitFurnitureRight`: `totalPoints(doc) > 0` なら「計」に `TextItem(kind: "denominator")`「/100」。`showKantenTotals` なら「計」の上に観点数ぶんの小ボックス(2.4c × 1.0c)を縦に積み、観点名と分母(`pointsByKanten`)を出す。タイトルの高さをそのぶん縮める
- [ ] 3.3 現行の観点ラベル(氏名欄の下)は列ごとモードのときだけ出す(大問ごとモードの行ラベルは実装時に妻に見せて決める)
- [ ] 3.4 テスト: `tests/engine/layout-furniture.test.ts` に「大問ごとモードのマス数と分母」「配点未入力の大問の分母は空」「計の分母の有無」「観点別合計欄の縦積みと分母」

## 4. 描画: 氏名欄と文字サイズ

- [ ] 4.1 `layout.ts` `emitFurnitureRight`: 氏名欄を `nameText` の 1 本の `TextItem(kind: "nameBox", vertical)` に。枠線と区切りは出さない。`contentH` を超える長さはクリップ。`SheetView` で `white-space: pre`
- [ ] 4.2 `scale.ts` / `layout.ts`: `titleSize` / `nameSize` の倍率(s 0.8 / m 1.0 / l 1.25)を `titleW` / `nameW` に掛ける。列開始位置と overflow 判定に反映
- [ ] 4.3 テスト: 「スペースが記入スペースとして空く(文字数どおりの高さ)」「大にすると帯が広がり totalColumns が減る」「既定値で従来と同じ座標(氏名欄の枠線を除く)」

## 5. エディタ・取り込み

- [ ] 5.1 `src/editor/Toolbar.tsx`: 学年入力 → 「氏名欄」テキスト入力、「配点を印字」チェック、「列ごと / 大問ごと」ラジオ(観点欄オフで無効)、「観点別合計」チェック、「タイトル文字」「氏名欄文字」の 大中小。`reducer.ts` に `setNameText`(`setGradeLabel` は削除)。`App.tsx` の配線
- [ ] 5.2 `src/model/importExtraction.ts`: `meta.grade` から既定の形(「◯年　　組　　号　氏名（　　　　　　　　　）」)で `nameText` を組み立てる(`gradeLabel` は書かない)。`bootstrap.ts` のサンプル・空テストも同じ既定の形に
- [ ] 5.3 e2e(`e2e/layout-options.spec.ts`): 各設定を切り替えて紙面が変わり、再読み込みで残る。氏名欄に「教室名　　コース　　氏名　　」を入れて空きが出る

## 6. 計測

- [ ] 6.1 `src/metrics/events.ts`: `print` に `show_points` / `rubric_band` / `kanten_totals` / `title_size` / `name_size`。`App.tsx` の printProps。`tests/metrics/logEvent.test.ts` 更新。`usage.sql` の `print_settings` に列を足す

## 7. 検証と記録

- [ ] 7.1 `e2e/fixtures.ts` / `src/render/fixture.ts` の `gradeLabel` を `nameText` に。`ink-check` / `print-ink-check` / `print-ink-overshoot` を既定値で通す(氏名欄の枠線が消えるぶんの期待値更新は、妻の判断(枠線を残すか)を先に取ってから)
- [ ] 7.2 妻に既定値の紙面を見せる: 氏名欄の枠線の要否、大問ごとモードの行ラベルの要否、配点の数字の大きさ。結果を design の Open Questions に書き戻し、要れば `nameFrame` を足す
- [ ] 7.3 `docs/requirements-v1.md` §5.2 / §5.3、`docs/design-decisions.md`(設定は省略可能フィールド+正規化 1 か所)、`docs/strategy-growth-monetization.md` §0(「複数の型」→「妻流+設定」)を更新
- [ ] 7.4 `npm run typecheck` / `npm run lint` / `npm test` / `npm run e2e` を通す
- [ ] 7.5 導入前に保存したテスト(学年ラベルあり)を開いて、氏名欄が既定文字列で表示され、他の設定が既定になることを手で確認する
