## Purpose
検索・SNS・記事から来た先生が最初に見る紹介ページ。何ができるサービスかを説明し、アプリとサンプル問題用紙 PDF へ導く。検索エンジンと SNS が読める形(静的な本文とメタ情報)で配信されることを保証する。

## ADDED Requirements

### Requirement: ルートで紹介ページを配信する
アプリのルート URL(`/`)は紹介ページを返す SHALL。ページの本文(見出し・説明・FAQ・CTA の文言)は、スクリプトを実行しなくても HTML に含まれている SHALL。

#### Scenario: スクリプト無しで本文が読める
- **WHEN** JavaScript を無効にしたクライアントがルート URL を取得する
- **THEN** 応答の HTML にサービス名・価値提案の見出し・FAQ の質問文・アプリへの CTA の文言が含まれている

#### Scenario: 未ログインで開く
- **WHEN** ログインしていないブラウザでルート URL を開く
- **THEN** 紹介ページが表示され、管理画面へは移動しない

### Requirement: ログイン済みならルートから管理画面へ送る
ログイン状態を保持しているブラウザでルート URL を開いた場合、紹介ページを見せずに管理画面へ移動する SHALL。判定ができない場合は紹介ページを表示する。

#### Scenario: ログイン済みで開く
- **WHEN** ログイン状態を保持しているブラウザでルート URL を開く
- **THEN** 管理画面(`/app`)へ移動する

#### Scenario: 判定できない
- **WHEN** ログイン状態の判定に失敗する(保存領域が読めない等)
- **THEN** 紹介ページが表示され、ヘッダからアプリへ進める

### Requirement: アプリへの導線
紹介ページはアプリ(管理画面)へ進む導線を、最初の画面(スクロール前)と末尾の少なくとも 2 箇所に持つ SHALL。導線には登録不要・無料で使い始められることを添える。

#### Scenario: 最初の画面から進む
- **WHEN** ユーザーが最初の画面の CTA を選ぶ
- **THEN** 管理画面が開く

### Requirement: サンプル問題用紙 PDF を固定 URL で配る
サンプル問題用紙 PDF はサービス本体の固定 URL で配信される SHALL。紹介ページはその PDF をダウンロードする導線と、アプリでアップロードして試す手順の説明を持つ SHALL。配信する PDF は、アプリが試用として判定するサンプルと同一内容である SHALL。

#### Scenario: サンプルをダウンロードする
- **WHEN** ユーザーが紹介ページの「サンプル PDF をダウンロード」を選ぶ
- **THEN** サンプル問題用紙 PDF がダウンロードされる

#### Scenario: サンプルで試す
- **WHEN** ユーザーがダウンロードしたサンプル PDF をアプリの「PDF から自動作成」でアップロードする
- **THEN** アプリはそれをサンプルの試用として扱う(初回アンケートを消費しない)

### Requirement: 入力と出力を並べて見せる
紹介ページは、サンプル問題用紙(入力)の見た目と、それから作られた解答用紙(出力)の見た目を並べて表示する SHALL。ユーザーが自分の問題用紙と似ているかを判断できるようにする。

#### Scenario: サンプルの前後を見る
- **WHEN** ユーザーが紹介ページのサンプルの節を見る
- **THEN** 問題用紙の 1 ページ目の画像と、できあがった解答用紙の画像が並んでおり、どちらが入力でどちらが出力かが分かる

### Requirement: デモ動画を最初の画面で見せる
紹介ページの最初の画面には、サービスの操作を示す短い無音の動画が置かれ、ユーザー操作なしで再生される SHALL。動きを減らす設定(prefers-reduced-motion)のユーザーには自動再生せず静止画とし、手動で再生できる SHALL。

#### Scenario: 通常の閲覧
- **WHEN** ユーザーが紹介ページを開く
- **THEN** 最初の画面の動画が無音で自動再生される

#### Scenario: 動きを減らす設定
- **WHEN** 動きを減らす設定のユーザーが紹介ページを開く
- **THEN** 動画は自動再生されず静止画が表示され、再生操作で再生できる

### Requirement: 正直な注記と安心情報を含む
紹介ページは次を明記する SHALL: AI の読み取りは完璧ではなく初期値であること・自信のない箇所は画面で要確認として示されること・人が直して仕上げる前提であること・無料であること・問題用紙 PDF はサーバーに保存しないこと・生徒の個人情報が不要であること。

#### Scenario: 注記を確認する
- **WHEN** ユーザーが紹介ページを最後まで読む
- **THEN** 上記の各項目が本文に含まれている

### Requirement: 検索エンジン・SNS 向けメタ情報
ルート URL の HTML には、ページ固有の `title`・`meta description`・canonical URL・OGP(`og:title` `og:description` `og:image` `og:url` `og:type`)・Twitter カード(`summary_large_image`)・JSON-LD(`SoftwareApplication` と `FAQPage`)が含まれる SHALL。`og:image` は 1200×630 の静止画で、絶対 URL で参照される SHALL。

#### Scenario: OGP を取得する
- **WHEN** SNS のクローラがルート URL を取得する
- **THEN** タイトル・説明・絶対 URL の画像が OGP から取れる

#### Scenario: 構造化データを取得する
- **WHEN** 検索エンジンがルート URL の HTML を解析する
- **THEN** `SoftwareApplication`(名称・カテゴリ・無料である旨・URL)と `FAQPage`(本文の FAQ と同じ質問と回答)の JSON-LD が取れる

### Requirement: robots.txt と sitemap.xml
`/robots.txt` と `/sitemap.xml` は実体のあるファイルとして返される SHALL(アプリの HTML にフォールバックしない)。robots.txt は sitemap の絶対 URL を含み、個別テストのエディタ URL(`/tests/`)と API(`/api/`)のクロールを禁止する SHALL。sitemap には紹介ページ・利用規約・プライバシーポリシーの URL を含む SHALL。

#### Scenario: robots.txt を取得する
- **WHEN** クローラが `/robots.txt` を取得する
- **THEN** テキストとして robots.txt が返り、`Sitemap:` 行と `/tests/` `/api/` の Disallow が含まれる

#### Scenario: sitemap.xml を取得する
- **WHEN** クローラが `/sitemap.xml` を取得する
- **THEN** XML として返り、`/` `/terms` `/privacy` の絶対 URL が含まれる

### Requirement: 記事への相互リンク
紹介ページは、先生向けの紹介記事(note)と技術解説記事(Qiita)へのリンクを持つ SHALL。

#### Scenario: 記事へ進む
- **WHEN** ユーザーが紹介ページの記事リンクを選ぶ
- **THEN** 該当記事が新しいタブで開く

### Requirement: 導線の計測
紹介ページからアプリへ進む CTA と、サンプル PDF のダウンロードは、既存の計測基盤のイベントとして記録される SHALL。

#### Scenario: CTA を押す
- **WHEN** ユーザーがアプリへの CTA またはサンプル PDF のダウンロードを選ぶ
- **THEN** それぞれ区別できるイベント名で記録される
