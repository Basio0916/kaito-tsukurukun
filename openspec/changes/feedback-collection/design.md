## Context

動機は proposal.md - Why。設計に効く現状は次の 3 点。

- 印刷は `window` の `beforeprint` / `afterprint` を購読して計測している(`App.tsx`)。ツールバーの印刷ボタンでも Cmd+P でも同じ経路を通るので、カードの起点はここに相乗りできる。
- サーバー側は Vercel 関数 1 本(`api/extract.ts`)で、DB・認証は持っていない。`docs/deploy.md` にデプロイ手順がある。
- `test-library` により、エディタは常に 1 件のテスト(`SavedTest`)の上で動く。テスト単位の状態を持つ場所がある。

## Goals / Non-Goals

**Goals:**
- 印刷直後に、負担の小さいフォームで質のフィードバックを取り、消えない場所に残す。
- Supabase を最小の面(テーブル 1 つ・insert のみ)で導入し、`accounts-and-sync` が同じプロジェクトを引き継げるようにする。
- 季節利用の谷間でバックエンドが止まらないようにする。

**Non-Goals:**
- フィードバックを閲覧・集計する管理画面(Supabase ダッシュボードで読む)。
- 送信者の識別・ログイン(`accounts-and-sync`。`user_id` 列だけ先に nullable で用意する)。
- 評価スコア(星・NPS)。所要時間の選択式 1 問・自由記述 2 問・連絡同意チェックに絞る。
- 作成時間の自動計測(テストの createdAt→印刷までの実時間)。作りかけで放置した時間と区別できず、自己申告の方が実態に近い。
- スパム対策の本格実装(長さ制限と 1 テスト 1 回の抑制のみ)。

## Decisions

### D1. クライアントから Supabase に直接 insert する(Vercel 関数を挟まない)
anon キーはクライアント公開前提の設計で、RLS を「anon は `feedback` に insert のみ可・select 不可」にすれば読み出しはできない。関数を挟むと隠せるのはスキーマ程度で、検証は DB の CHECK 制約(各欄の最大長)で代替できる。`accounts-and-sync` でテスト CRUD も同じ方式(クライアント直 + RLS)にする予定なので、ここで型を揃える。
代替: `/api/feedback` 関数 + service role キー → 却下(関数を増やす割に得るものが少ない)。

### D2. テーブルは `feedback` 1 つ。列: `id, user_id(null 可), test_id(null 可), trigger('after_print'|'manual'), minutes(text, null 可), usability(text), pain(text), contact_ok(boolean), user_agent, app_version, created_at`
`user_id` は `accounts-and-sync` が埋める前提で先に置く(後から NOT NULL にはしない。ゲスト送信を残すため)。`test_id` はテストの id をそのまま(ローカル id も UUID なので移送後も一致)。`usability` / `pain` は各 2000 文字の CHECK。空送信は弾く(`minutes` / `usability` / `pain` のいずれか 1 つは必須。`contact_ok` だけの送信は受けない)。

### D11. 作成時間は選択式で聞く。区分は 5 分以下 / 5〜15 分 / 15〜30 分 / 30 分〜1 時間 / 1 時間以上
「Excel で 1 時間 → つくるくんで 5 分」という価値仮説を数字で確かめるための質問。分単位の自由入力は答えるのが面倒で、答えても精度は上がらない(体感の丸め)。区分は仮説の両端(5 分以下 / 1 時間以上)を必ず拾える粒度にする。
DB には表示文言ではなく安定したコード(`lte5` / `5to15` / `15to30` / `30to60` / `gt60`)で入れ、CHECK で縛る。文言を変えても過去データと突き合わせられる。
カードの先頭に置く: 1 クリックで答えられる質問を最初に出すと、そこで離脱しても最低限の定量データが残る。

### D12. 連絡先は自由記述をやめ、「アカウントへの連絡を許可する」チェックにする
メールアドレスの手入力は、書く側の心理的ハードルが高く、こちらも個人情報を預かる責任が増える。`accounts-and-sync` でアカウント(メールアドレス)を持つので、連絡経路はそれに一本化し、フィードバック側は同意の有無(`contact_ok`)だけを持つ。誰かは `user_id` で分かる。
未ログインで送られた場合、`user_id` が無いため実際には連絡できない。チェック自体は受け付けて記録し(後でアカウントを作る人もいる)、`accounts-and-sync` で「未ログイン時はチェックの代わりにアカウント作成の案内を出す」を足す。

### D3. 表示は「1 テストにつき 1 回」。判定はテストの記録の `feedbackAskedAt`
印刷は同じテストで何度も行われる(試し刷り・修正後の再印刷)ので、印刷ごとに出すと嫌われる。表示した時点で `feedbackAskedAt` を書く(送信でも閉じるでも同じ)。テストを複製すると `feedbackAskedAt` は引き継がない(新しいテストとして 1 回聞く)。
代替: ユーザーごとに 1 回 → 却下(2 枚目のテストで別の気づきが出るし、この段階ではユーザーの識別が無い)。

### D4. カードは非ブロッキング。印刷ダイアログが閉じた後にエディタ右下へ出し、送信 / 閉じる のどちらでも消える
`afterprint` は「印刷した」ではなく「ダイアログが閉じた」なので、キャンセルでも出る。それでよしとする(作業の区切りには違いない)。モーダルにしない(印刷後に PDF を確認したい人の邪魔をしない)。

テストの読み込み中(エディタが「読み込み中…」を表示している間)に `afterprint` が来た場合は何もしない。この状態ではカードを描画する枝に入らないため、記録だけ進むと「聞かずに聞いた扱い」になり、以後そのテストでは二度と出なくなる(e2e 作成中に踏んだ)。

### D5. 常設「ご意見」ボタンは同じフォームを `trigger: 'manual'` で開く。回数制限なし
能動的に言いたい人の逃げ道。管理画面のヘッダとエディタのツールバー右端に置く。

### D6. 送信失敗はカード内に「送信できませんでした」を出して内容を保持し、再送できるようにする。閉じたら諦める
学校の回線事情で失敗し得る。ローカルにキューを持って後で再送する仕組みは作らない(複雑さに見合わない)。

### D7. 休止防止は Vercel Cron(週 1 回)で `api/health.ts` を叩き、そこから `feedback` に軽い select を投げる
Supabase の休止判定は API アクセスの有無なので、select 1 件で足りる。Vercel Hobby プランの Cron は日 1 回以上の頻度は組めないが、週 1 で十分。`api/health.ts` は service role ではなく anon で叩く…と RLS で select 不可のため失敗する。したがって health 用に `select count(*)` を許す RLS を足すのではなく、**health 関数はサーバー側の service role キーで読む**。service role キーはサーバー環境変数のみ(`ANTHROPIC_API_KEY` と同じ扱い、`docs/deploy.md` に追記)。

### D8. 計測イベントは既存の `@vercel/analytics` `track` に相乗り。イベント名は snake_case で統一
`test_created` / `test_reopened`(管理画面から既存テストを開いた) / `test_duplicated` / `feedback_shown` / `feedback_submitted` / `feedback_dismissed`。プロパティは `trigger` 程度にとどめ、自由記述は絶対に載せない。

### D9. フォーム上に「送信内容はサービス改善のために保存します。個人情報や生徒の情報は書かないでください」を常時表示
利用規約・プライバシーポリシーは `accounts-and-sync` で用意するため、この段階では 1 文の注意書きで代替する。

## Risks / Trade-offs

- [anon キーで誰でも insert できる] → 長さ CHECK と select 不可の RLS。荒らされたら関数経由に切り替える(D1 の代替)。
- [afterprint がキャンセルでも発火する] → 許容(D4)。
- [Supabase 無料枠が休止する] → D7 の Cron。加えて `docs/deploy.md` のチェックリストに「Cron が動いているか」を入れる。
- [service role キーの取り扱いが増える] → サーバー環境変数のみ。クライアントバンドルに入らないことを e2e ではなくビルド成果物の grep で確認する。
- [フィードバックに個人情報が書かれる] → D9 の注意書き。ポリシー整備は `accounts-and-sync`。

## Migration Plan

1. Supabase プロジェクト作成 → `supabase/migrations` を適用 → Vercel に環境変数(anon 2 つは Vite 公開、service role はサーバーのみ)を登録 → デプロイ。
2. Cron が初回実行されるまで待たず、デプロイ直後に `api/health.ts` を手で叩いて疎通を確認する。
3. ロールバックはアプリを前バージョンに戻すだけ。テーブルは残してよい。

## Open Questions

- カードの文言(見出し・質問文の言い回し)。妻さんに読んでもらって決める。spec・タスクには影響しない。
