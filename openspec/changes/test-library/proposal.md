## Why

現在の保存は localStorage の単一スロットで、「テスト」を複数持つ入れ物が無い。2 枚目を作るには 1 枚目を上書きするしかなく、残す唯一の手段が JSON ダウンロード → 再アップロードだが、実利用の先生から「保存できる機能があるといい」というフィードバックを受けた(= 書き出し/読み込みが"保存"として認知されていない)。さらに JSON には `LayoutConfig`(用紙・マス寸・観点欄)が含まれず、読み込んでも紙面設定が既定に戻る。

2026 年秋の定期テストシーズン(9 月末〜)に向けて、先生が「テストごとにデータが残っている」と自然に理解できる管理画面を入口に据え、テストという単位を導入する。この change はアカウント機能(後続 change `accounts-and-sync`)とフィードバック収集(後続 change `feedback-collection`)の土台になる。

## What Changes

- **テストという単位を導入する**: 1 テスト = `EditorDoc` + `LayoutConfig` + メタ(id・作成/更新日時)。`LayoutConfig` はテストごとに保存・復元される。
- **テスト管理画面を入口(`/`)にする**: 一覧(タイトル / 学年 / 更新日)・新規作成・開く・複製・削除を持つ。エディタは `/tests/:id` に移る。
- **保存層を `TestStore` インタフェースとして分離**し、この change ではローカル実装(localStorage、複数テスト)を提供する。後続の `accounts-and-sync` がリモート実装を追加する前提。
- **旧データの移行**: 既存の単一スロット(`kaito-tsukurukun:doc` / `toan:doc`)は初回起動時に 1 件のテストとして取り込む。
- **エディタ内の動線を調整する**: 「PDF から自動作成」は従来通り現在開いているテストを上書きする(新規作成 → エディタ → PDF から自動作成、という体験)。上書き前の確認文言に「現在の内容は置き換わります」を含める。タイトル・学年はテストのメタと同期する。
- **JSON の書き出し/読み込みを廃止する**(**BREAKING**): ファイルが外在する仕組みが先生に「保存」として認知されず、別 PC への持ち出しは後続 `accounts-and-sync` が担うため。読み込みが兼ねていた AI 抽出結果ファイルの取り込み(実験ハーネス用の暫定機能)も同時に落とす。既に書き出された JSON ファイルは戻せなくなるが、各ブラウザの localStorage に残る最終データは移行で拾う。
- **保存先の明示**: 管理画面に「このブラウザに保存されています」を表示する(別 PC で開く手段の案内は `accounts-and-sync` で加える)。

## Capabilities

### New Capabilities
- `test-library`: テスト管理画面(入口)。一覧表示と、新規作成・開く・複製・削除の操作。エディタとの往復。
- `test-storage`: テストの単位(doc + config + メタ)、`TestStore` インタフェース、ローカル保存の挙動(自動保存・旧データ移行)。

### Modified Capabilities
(既存 spec なし)

## Impact

- `src/model/persist.ts`: 削除。単一スロット保存は `TestStore`(ローカル実装)に置き換え、旧キー読み込みは移行処理に移す。`exportJson` / `parseJson` / 暫定 `parseImported` は利用箇所ごと消える。
- `src/model/types.ts`: テスト(`SavedTest` 相当)の型を追加。`EditorDoc` / `LayoutConfig` 自体は変えない。
- `src/editor/App.tsx`: `config` を `useState` からテストの一部へ。`loadLocal`/`saveLocal` 呼び出しを `TestStore` へ。タイトル・学年の同期。
- `src/editor/Toolbar.tsx`: 書き出し/読み込みボタンを削除。「一覧に戻る」導線を追加。
- 新規: 管理画面コンポーネントとルーティング(依存追加の要否は design で判断)。
- `e2e/`: 入口が変わるため既存 e2e の起点 URL / 手順を更新。
- 後続 change への影響: `accounts-and-sync` は `TestStore` のリモート実装と「未ログイン時は新規作成 1 件まで」の delta を、`feedback-collection` はテスト単位の `feedbackAskedAt` を、それぞれこの単位の上に載せる。
