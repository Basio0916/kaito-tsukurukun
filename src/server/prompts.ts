// 抽出プロンプトの正本(プロバイダ非依存)。
// 文言は docs/extraction-prompt.md 由来。プロンプトの物理配置(キャッシュ境界・ブロック順序)は
// 各 Extractor(extractors.ts)の責務で、ここは文字列の定義だけを持つ。

// docs/schema-v0.4.md レイヤー1型定義(フェーズ2プロンプトの {SCHEMA_DEF} に埋め込む正文)
const SCHEMA_DEF = `interface Section {
  label: string;                 // "一", "二" (漢数字のまま保持)
  passageType: "評論・説明文"|"小説・随筆"|"詩歌"|"古文"|"漢文"|"言語知識"|null;
  questions: Question[];
}
interface Question {
  label: string;                 // "問一", "(1)", "①", "A"
  children: Question[];          // 再帰。深さ制限なし
  answerField: AnswerField | null; // childrenを持つ場合はnull
  confidence: number;            // 0-1
}
interface AnswerField {
  type: "choice"|"extraction"|"description"|"composition"|"kanji_reading"|"kanji_writing"|"term"|"fill_in"|"ordering";
  kanten: "knowledge"|"thinking"|null;
  charLimit: { min: number|null; max: number|null; approximate: boolean; includesPunctuation: boolean|null } | null;
  extractionFormat: { style: "full"|"endpoints"; endpointCharCount: { start: number|null; end: number|null } | null } | null;
  fixedParts: { prefix: string|null; suffix: string|null } | null;
  answerCount: number;           // 既定 1
  points: number|null;
  note: string|null;
  confidence: number;            // 0-1
}`;

// 共通システムプロンプト(全コールでバイト同一 — プレフィックスキャッシュの前提)。
// extraction-prompt.md のフェーズ2正文から、コール間で変わる部分(対象大問の指定)だけを
// user 側の指示に移し、役割説明 + 型定義 + 抽出ルールをここに集約した。
// フェーズ1でも矛盾しないよう、抽出ルールは「詳細を抽出する際」の規範として同居させている。
//
// 「中学」はここだけ意図的に残している(2026-08-16)。表示上は中学・高校を対象にしたが、
// 現在の抽出精度は中学の問題用紙(eval/case01)でしか検証しておらず、プロンプトを変えると
// 精度が動く上に、良くなったか悪くなったかを測る材料が無い。高校の問題用紙で実際に
// 精度不足が出た時点で、その実物を eval に加えてから直す。
export const SHARED_SYSTEM = `あなたは中学国語の定期テスト問題用紙を解析し、解答用紙生成のための論理構造を抽出するシステムです。
添付の問題用紙(PDF)について、この後の指示で求められた範囲のJSONのみを出力してください。

Section の型定義:
${SCHEMA_DEF}

抽出ルール(設問の詳細を抽出する際に適用):
- 問題文に明記された情報のみを抽出する。推測でフィールドを埋めない
- 字数指定(「三十字以内」等)は charLimit に変換。「程度」は approximate: true
- 「最初と最後の◯字を抜き出せ」型は extractionFormat.style = "endpoints"
- 「『〜べからず』となるように」等の固定文字指定は fixedParts に格納
- 各 answerField で kanten(観点)を出力する。知識・技能(漢字/文法/語彙/記号の知識問題)は "knowledge"、思考・判断・表現(読解/記述/作文)は "thinking"。判断に迷えば null
- 紙面で①②③…等の番号が振られた小問は、必ず questions の children として1つずつ個別に列挙する。answerCount による圧縮は、1つの設問に対して解答欄が複数ある場合(例: 記号で2つ選べ)に限る
- 自信がない箇所は confidence を下げる(0.7未満は要人間確認)
- 出力は整形なしの最小JSON。null・空配列・既定値フィールドは省略する
- マークダウンのコードフェンスや説明文は一切含めない`;

// フェーズ1の指示(extraction-prompt.md フェーズ1正文から、共通systemへ移した役割行を除く逐語)
export const PHASE1_INSTRUCTION = `この問題用紙の全体構成だけを把握し、次の形式の最小JSONのみを出力してください(コードフェンス・説明禁止)。

{"meta":{"title":string|null,"grade":string|null},"sections":[{"label":string,"passageType":string|null}]}

- sections は紙面の出現順(ページ順)で列挙する。番号順への並べ替えはしない(紙面が 一,二,三,五,五,四 の順なら出力もその順)
- label は大問番号を原文の表記(漢数字等)のまま
- passageType は "評論・説明文"|"小説・随筆"|"詩歌"|"古文"|"漢文"|"言語知識"|null
- 設問の詳細はこの段階では不要`;

// 1コール抽出の指示(Gemini 等、出力上限が大きいモデル向け。フェーズ分割せず全大問を一括出力)。
// フェーズ1の出現順ルールを引き継ぐ。ラベル重複問題は全出力なので構造的に発生しない。
export const SINGLE_CALL_INSTRUCTION = `この問題用紙の全体を対象に、次の形式の最小JSONのみを出力してください(コードフェンス・説明禁止)。

{"meta":{"title":string|null,"grade":string|null},"sections":[Section, ...]}

- sections は紙面の出現順(ページ順)で列挙する。番号順への並べ替えはしない(紙面が 一,二,三,五,五,四 の順なら出力もその順)
- 大問ラベルが重複していても原文の表記(漢数字等)のまま出力する
- 各 Section はシステム指示の型定義に完全準拠し、設問(children)と answerField を漏れなく抽出する`;

// フェーズ2の指示対象。フェーズ1のアウトライン要素(label, passageType)に加え、
// 出現順(index=0始まり)と全大問ラベル列(labels)を呼び出し側から渡す。
// ラベルが重複する問題用紙でも「出現順N番目」で一意に対象を指定できるようにする。
export interface Phase2Target {
  label: string;
  passageType: string | null;
  index: number; // 0始まり(アウトライン内の出現順)
  labels: string[]; // 全大問ラベルを出現順に列挙(重複は原文のまま)
}

// フェーズ2の指示(型定義・抽出ルールは共通systemに集約済み。可変なのは対象大問のみ)。
// 大問ラベルが重複する実例(作問側の番号被り)があるため、ラベル単独ではなく
// 「出現順N番目」で一意に対象を指定する。指示文には全大問の出現順・ラベルを列挙し、
// 重複があっても原文のまま扱う旨を明記する。
export function phase2Instruction(target: Phase2Target): string {
  const { label, passageType, index, labels } = target;
  const ordinal = index + 1; // 1始まりの出現順
  const outline = labels
    .map((l, i) => `${i + 1}番目「${l}」`)
    .join("、");
  const passageDesc = passageType ? `、passageType「${passageType}」` : "";
  return [
    `この問題用紙には大問が出現順に ${labels.length} 個あります: ${outline}(ラベルが重複していても原文のまま列挙しています)。`,
    `このうち、出現順 ${ordinal} 番目の大問(ラベル「${label}」${passageDesc})だけを対象に、システムプロンプトの型定義に準拠した Section オブジェクト1個のJSONのみを出力してください。`,
    `label は原文表記(漢数字等)のままにし、他の大問は無視してください。`,
    `説明や断り書き(ラベルが重複している等の指摘を含む)は一切出力せず、JSONのみを返してください。`,
  ].join("");
}

/** コードフェンス除去・前後テキスト除去の寛容パース。失敗時は null。 */
export function lenientParse(text: string): unknown | null {
  const stripped = text.replace(/```(?:json)?/gi, "").trim();
  const candidates = [stripped];
  // 前後に説明文がある場合、最初の { から最後の } までを抜き出す
  const first = stripped.indexOf("{");
  const last = stripped.lastIndexOf("}");
  if (first !== -1 && last > first) candidates.push(stripped.slice(first, last + 1));
  for (const c of candidates) {
    try {
      return JSON.parse(c);
    } catch {
      /* 次の候補へ */
    }
  }
  return null;
}
