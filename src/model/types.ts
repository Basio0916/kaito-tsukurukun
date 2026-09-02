export type BlockType =
  | "choice"      // 記号: 解答数 count ぶんの正方形枠
  | "cells"       // マス目: 字数 n・prefix/suffix・count。内側点線区切りあり
  | "box"         // 自由枠: 高さ n(マス数換算・既定8)。内側区切りなし。マスなし記述もこれ
  | "endpoints"   // 端点: 始 nStart・終 nEnd
  | "composition" // 作文: 総字数 n・行字数 colLen
  | "break";      // 改行(改列): pack が消費し、次ブロックを新しい列の先頭へ送る
export type Kanten = "knowledge" | "thinking";
/** 自由枠の幅の段階(標準 / 広め / 2倍)。 */
export type WidthFactor = 1 | 1.5 | 2;

export interface Block {
  type: BlockType;
  n: number;                // 字数。box は高さ(字数換算・既定8)。choice では未使用
  nStart?: number;          // endpoints: 始めの字数
  nEnd?: number;            // endpoints: 終わりの字数
  prefix: string;           // 固定印字(書き出し)
  suffix: string;           // 固定印字(末尾。例: べからず。)
  printSize?: SizeStep;     // 固定印字の文字サイズ(書き出し・末尾で共通)。既定 "m"
  widthFactor?: WidthFactor; // box: 枠の幅(マス幅の倍率)。既定 1。列は同じ幅のブロックだけで組む
  count: number;            // choice: 解答数
  colLen?: 15 | 20 | 25;    // composition の行字数
  kanten: Kanten;
  low: boolean;             // AI confidence<0.85 の投影
  reviewed: boolean;        // エディタで「確認済み」にした
  points?: number | null;   // 配点。非負の数(小数 2 桁まで)。null/undefined=未設定。改行は持たない。親は子の合計
  answer?: Answer;          // 模範解答(生徒記入部分だけ)。種類ごとに使う欄が違い、種類を切り替えても消さない。欠損=未入力
}

/**
 * 模範解答。生徒が記入する部分だけを持ち、書き出し・末尾の固定印字は含めない。
 * text=マス目・自由枠・作文 / start・end=端点抜き出し / marks=記号枠(解答数ぶん、各 1 文字)。
 * marks の長さは count に同期させない(描画・集計側で count に合わせて読む)。
 */
export interface Answer { text: string; start: string; end: string; marks: string[]; }
export const emptyAnswer = (): Answer => ({ text: "", start: "", end: "", marks: [] });

export interface QNode { id: string; label: string; children: QNode[]; block?: Block; }
export interface SectionNode { id: string; label: string; questions: QNode[]; }
export interface EditorDoc {
  version: 1;
  title: string;
  gradeLabel?: string;   // 旧。読み込みで nameText に吸収し、以後は書かない
  nameText?: string;     // 氏名欄のフリーテキスト。欠損は gradeLabel から組み立てる
  sections: SectionNode[];
}

/** 文字サイズの段階。中(m)が現行。 */
export type SizeStep = "s" | "m" | "l";

export interface LayoutConfig {
  paperSize: "A3" | "B4" | "A4";
  cellSizeMm: number;              // 既定10
  showRubricBoxes: boolean;
  rubricCategories: string[];      // 既定 ["知・技", "思・判・表"]
  // 以下は紙面の体裁の設定(すべて省略可能。欠損は normalize.ts が既定値で補う)。
  showPoints?: boolean;                     // 配点の数字を印字する。既定 false
  rubricBandMode?: "columns" | "sections";  // 下帯。showRubricBoxes=true のときだけ意味を持つ
  showKantenTotals?: boolean;               // 「計」の上の観点別合計欄。既定 false
  titleSize?: SizeStep;                     // 既定 "m"
  nameSize?: SizeStep;                      // 既定 "m"
}
export const PAPERS = { A4: { w: 297, h: 210 }, B4: { w: 364, h: 257 }, A3: { w: 420, h: 297 } } as const;
export const defaultLayoutConfig = (): LayoutConfig => ({
  paperSize: "B4",
  cellSizeMm: 10,
  showRubricBoxes: true,
  rubricCategories: ["知・技", "思・判・表"],
  showPoints: false,
  rubricBandMode: "columns",
  showKantenTotals: false,
  titleSize: "m",
  nameSize: "m",
});

// 保存単位「テスト」。設問ツリー(doc)と紙面設定(config)を一体で持つ。
// 一覧に出すタイトル・学年は doc から導出する(二重管理しない)。
export interface SavedTest {
  id: string;
  doc: EditorDoc;
  config: LayoutConfig;
  createdAt: string; // ISO8601
  updatedAt: string; // ISO8601
}
export interface TestSummary {
  id: string;
  title: string;
  gradeLabel: string;
  updatedAt: string;
}
export const defaultBlock = (): Block => ({
  type: "cells", n: 10, prefix: "", suffix: "", count: 1,
  kanten: "thinking", low: false, reviewed: false, points: null, answer: emptyAnswer(),
});
