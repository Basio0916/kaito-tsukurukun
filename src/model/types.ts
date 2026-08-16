export type BlockType =
  | "choice"      // 記号: 解答数 count ぶんの正方形枠
  | "cells"       // マス目: 字数 n・prefix/suffix・count。内側点線区切りあり
  | "box"         // 自由枠: 高さ n(マス数換算・既定8)。内側区切りなし。マスなし記述もこれ
  | "endpoints"   // 端点: 始 nStart・終 nEnd
  | "composition" // 作文: 総字数 n・行字数 colLen
  | "break";      // 改行(改列): pack が消費し、次ブロックを新しい列の先頭へ送る
export type Kanten = "knowledge" | "thinking";

export interface Block {
  type: BlockType;
  n: number;                // 字数。box は高さ(字数換算・既定8)。choice では未使用
  nStart?: number;          // endpoints: 始めの字数
  nEnd?: number;            // endpoints: 終わりの字数
  prefix: string;           // 固定印字(書き出し)
  suffix: string;           // 固定印字(末尾。例: べからず。)
  count: number;            // choice: 解答数
  colLen?: 15 | 20 | 25;    // composition の行字数
  kanten: Kanten;
  low: boolean;             // AI confidence<0.85 の投影
  reviewed: boolean;        // エディタで「確認済み」にした
}

export interface QNode { id: string; label: string; children: QNode[]; block?: Block; }
export interface SectionNode { id: string; label: string; questions: QNode[]; }
export interface EditorDoc { version: 1; title: string; gradeLabel?: string; sections: SectionNode[]; }

export interface LayoutConfig {
  paperSize: "A3" | "B4" | "A4";
  cellSizeMm: number;              // 既定10
  showRubricBoxes: boolean;
  rubricCategories: string[];      // 既定 ["知・技", "思・表"]
}
export const PAPERS = { A4: { w: 297, h: 210 }, B4: { w: 364, h: 257 }, A3: { w: 420, h: 297 } } as const;
export const defaultLayoutConfig = (): LayoutConfig => ({
  paperSize: "B4",
  cellSizeMm: 10,
  showRubricBoxes: true,
  rubricCategories: ["知・技", "思・表"],
});

// 保存単位「テスト」。設問ツリー(doc)と紙面設定(config)を一体で持つ。
// 一覧に出すタイトル・学年は doc から導出する(二重管理しない)。
export interface SavedTest {
  id: string;
  doc: EditorDoc;
  config: LayoutConfig;
  createdAt: string; // ISO8601
  updatedAt: string; // ISO8601
  // フィードバックカードを出した時刻。1 テストにつき 1 回だけ出すための記録。
  // 複製では引き継がない(複製先では改めて 1 回聞く)。
  feedbackAskedAt?: string;
}
export interface TestSummary {
  id: string;
  title: string;
  gradeLabel: string;
  updatedAt: string;
}
export const defaultBlock = (): Block => ({
  type: "cells", n: 10, prefix: "", suffix: "", count: 1,
  kanten: "thinking", low: false, reviewed: false,
});
