# 構造抽出スキーマ設計(v0.4)

## 設計原則

1. **2層分離**: AIは問題用紙から「論理構造」のみを抽出する。マス目の寸法・段組・配置などの「物理レイアウト」は、論理構造+ユーザー設定から決定的ロジックで導出する。
2. **AI出力は最小限**: AIに推測させる項目が増えるほど精度が落ちる。レイアウトヒントになりうる情報(字数指定など)は問題文に明記されたものだけを拾う。
3. **不確実性の明示**: 各抽出項目に confidence を持たせ、編集UIで低信頼箇所をハイライトする(「AIが9割、人が1割直す」体験の基盤)。

---

## レイヤー1: 論理構造(AI抽出の出力)

```typescript
interface ExtractionResult {
  meta: {
    title: string | null;        // 例: "1学期期末テスト"
    grade: string | null;        // 例: "中2"
    overallConfidence: number;   // 0-1
  };
  sections: Section[];
}

// 大問
interface Section {
  label: string;                 // "一", "二" (漢数字のまま保持)
  passageType:                   // レイアウト初期値のヒント(任意)
    | "評論・説明文"
    | "小説・随筆"
    | "詩歌"
    | "古文"
    | "漢文"
    | "言語知識"                  // 漢字・文法・語彙の大問
    | null;
  questions: Question[];
}

// 設問(問一、(1)、①、A など)
interface Question {
  label: string;                 // "問一", "(1)", "①", "A"
  children: Question[];          // 再帰。深さ制限なし(実例: 大問一→問1→①→A の4層)
  answerField: AnswerField | null; // childrenを持つ場合はnull
  confidence: number;            // この設問の構造認識の信頼度
}

// 解答欄の論理仕様
interface AnswerField {
  type:
    | "choice"          // 記号選択(ア〜エ等)
    | "extraction"      // 本文からの抜き出し
    | "description"     // 記述(自分の言葉で)
    | "composition"     // 作文(原稿用紙形式。段落・改行を伴う長文)
    | "kanji_reading"   // 漢字の読み(ひらがな解答)
    | "kanji_writing"   // 漢字の書き(漢字解答)
    | "term"            // 語句・短答(品詞名、作者名など)
    | "fill_in"         // 空欄補充
    | "ordering";       // 並べ替え(記号列)
  kanten: "knowledge" | "thinking" | null; // 観点。知技/思表をAIが推定。null可
  charLimit: {                   // 字数指定。問題文に明記がある場合のみ
    min: number | null;          // 「二十字以上」→ min: 20
    max: number | null;          // 「三十字以内」→ max: 30
    approximate: boolean;        // 「五十字程度」→ true
    includesPunctuation: boolean | null; // 「句読点を含む/含まない」。明記なしは null
  } | null;
  extractionFormat: {            // type が "extraction" の場合のみ
    style: "full" | "endpoints"; // endpoints = 「最初と最後の三字を抜き出せ」型
    endpointCharCount: {         // 非対称あり(例: 最初の五字と最後の三字)
      start: number | null;
      end: number | null;
    } | null;
  } | null;
  fixedParts: {                  // 解答欄に印字済みの固定文字列
    prefix: string | null;       // 例: 書き出し指定
    suffix: string | null;       // 例: "べからず", "から。", "こと。"
  } | null;                      // charLimit は生徒記入部分の字数を指す前提
  answerCount: number;           // 「二つ選べ」→ 2(既定: 1)
  points: number | null;         // 配点。明記時のみ(採点連携の布石)
  note: string | null;           // 構造化できない注記の受け皿
  confidence: number;
}
```

## レイヤー2: 物理レイアウト(決定的ロジックで導出)

AIは関与しない。論理構造 → レイアウトのルールテーブル(例):

エディタのブロックタイプ(内部名 / UI 表示名)は見た目ベースの 5+1 種: `choice`(記号) / `cells`(マス目) / `box`(自由枠) / `endpoints`(端点) / `composition`(作文) / `break`(改行)。抽出タイプ(AI が出す意味タイプ)からの対応は下表のとおり。

| 抽出 type + 条件 | エディタのブロックタイプ / 欄スタイル |
|---|---|
| extraction (style: full) / description + charLimit あり | `cells`(マス目。縦書き、1行20字で折返し) |
| **extraction (style: full) / description + charLimit なし** | **`box`(自由枠。内側区切りなし・高さ字数換算・既定8)** |
| extraction (style: endpoints) / start・end 両方あり | `endpoints`(端点ボックス×2。各 endpointCharCount 字)。連結表記は LayoutConfig |
| extraction (style: endpoints) / 片方だけ(「最初の五字」型) | `cells`(マス目。指定された側の字数) |
| composition | `composition`(原稿用紙グリッド。行字数は15/20/25から選択・既定20。行数 = 総字数 ÷ 行字数 切上げ) |
| kanji_reading / kanji_writing | `box`(自由枠。内側区切りなし・高さ字数換算・既定4) |
| term | `box`(自由枠。内側区切りなし・高さ字数換算・既定4) |
| fill_in | `cells`(マス目。既定1字) |
| choice / ordering | `choice`(小型の正方形枠) |

補足: カラムまたぎ時は列を隙間なく連結し、問ラベルは群全体の上に1つ(横結合)。`fixedParts` がある場合、固定文字列はマス目内に印字し(1字1マス)、生徒記入分のマスを空欄として前後に配置する。

```typescript
interface LayoutConfig {        // ユーザーが調整する側
  paperSize: "B4" | "A3" | "A4";
  writingMode: "vertical" | "horizontal";
  columns: number;              // 段組
  cellSize: number;             // マス目の一辺(mm)
  showPoints: boolean;          // 配点表示
  nameFieldPosition: "right" | "top";
  endpointNotation: "tilde" | "shiju"; // 端点抜き出しの表記: ◯◯◯〜◯◯◯ / 始◯◯◯終◯◯◯
}
```

---

## 未決定事項(レビュー対象)

1. **type語彙の網羅性** ← 最優先で妻レビュー。候補漏れ例: 文法の組合せ問題、漢文の訓点・書き下し、表現技法
2. composition の原稿用紙ルール詳細(段落字下げ・改行を許すか、1行の字数は20字固定か)
3. fixedParts ありの場合の charLimit の解釈(生徒記入分のみと仮定中。問題文の書き方として総字数を指すケースがないか確認)

## 決定事項

- 2層分離(論理構造=AI / 物理レイアウト=決定的ロジック)で進める
- Question は再帰構造(4層実例あり: 大問→問→①→A)
- 作文は composition として extraction/description から独立
- 端点抜き出しは extractionFormat.style="endpoints"、字数は start/end 非対称対応
- 解答欄内の固定印字(「べからず」等)は AnswerField.fixedParts(prefix/suffix)で表現
- 句読点の扱いは charLimit.includesPunctuation として構造化
- 配点は nullable で保持、v1 では表示機能に昇格させない
- v0.4: kanten(観点)を追加。AIが推定、nullはimport時にタイプ別フォールバック(design-decisions.md §1)

## eval指標(案)

- 設問数の完全一致率(大問・設問・枝問の各レベル)
- answerField.type の正解率
- charLimit の正解率(指定がある設問のみ)
- 正解データ: 妻の過去テスト5〜10セットから手作業でJSON化
