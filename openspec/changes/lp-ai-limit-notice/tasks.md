## 1. 紹介ページの文言

- [x] 1.1 `index.html` の FAQ「無料ですか?アカウント登録は必要ですか?」の回答(本文 `<details class="faq">`)を、proposal の順序(約束→予告→逃げ道)の文に書き換える。金額は書かない
- [x] 1.2 `index.html` の JSON-LD `FAQPage` の同じ質問の `acceptedAnswer.text` を、1.1 と同じ文にする(改行は空白に畳む)
- [x] 1.3 `index.html` の「安心して使えるように」trust-list の「無料」項を、約束+予告の 1 行に書き換える
- [x] 1.4 `<head>` の description 群・JSON-LD `SoftwareApplication` の `offers`・CTA・footer に変更が入っていないことを diff で確認する

## 2. 言い切り「無料。」の弱め(2026-08-18 追加)

- [x] 2.1 `index.html` の `meta description` / `og:description` / `twitter:description` の「無料。」を「無料で使えます。」に変える
- [x] 2.2 hero の fine と final CTA の「登録不要・無料。」を「登録不要・無料で使えます。」に変える
- [x] 2.3 footer の「…先生のための無料ツール。」を「…先生のためのツール。無料で使えます。」に変える
- [x] 2.4 CTA ボタン「無料で使ってみる」と JSON-LD `offers.price: 0` が変わっていないことを確認する

## 3. 検証

- [x] 3.1 `e2e/lp.spec.ts` の静的本文チェックに、予告文言(「無料でお使いいただける回数に上限を設ける予定」)と約束文言(「今後も変わりません」)の `toContain` を追加する
- [x] 3.2 `npx playwright test e2e/lp.spec.ts` を通す(既存の「JSON-LD の FAQ と画面の FAQ の質問が一致する」も含めて全件 green)
- [x] 3.3 ブラウザで `/` を開き、FAQ を展開して文言・改行・読みやすさを目視確認する(dev サーバー上で FAQ 展開後の innerText・trust-list 文言・段落の描画寸法・横はみ出しなしを確認。Browser ペインのスクリーンショット取得が固着したため、目視の代わりに DOM 計測で確認)
