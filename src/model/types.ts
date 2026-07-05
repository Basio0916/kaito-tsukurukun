export type BlockType =
  | "choice" | "kanji" | "term" | "extraction"
  | "description" | "endpoints" | "composition"
  | "break"; // 改行(改列): pack が消費し、次ブロックを新しい列の先頭へ送る
export type Kanten = "knowledge" | "thinking";

export interface Block {
  type: BlockType;
  n: number;                // 字数。kanji は高さ(字数換算・既定4)。choice では未使用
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
export const defaultBlock = (): Block => ({
  type: "extraction", n: 10, prefix: "", suffix: "", count: 1,
  kanten: "thinking", low: false, reviewed: false,
});
