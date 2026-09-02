import type { Answer, EditorDoc, LayoutConfig, QNode, SavedTest, SectionNode, SizeStep } from "./types";
import { defaultLayoutConfig, emptyAnswer, PAPERS } from "./types";

// 保存データの読み込み口。設定は省略可能フィールドで足していくので、欠損・不正値を
// 既定値で補う処理をここ 1 か所に閉じ込める(local / remote / draft / 旧単一スロットの
// 4 経路が同じ関数を通る。呼び忘れが一番の事故なので、書き込み側は素通しのまま)。

/** 学年ラベルが無い旧データ・新規作成で使う既定の学年。 */
export const DEFAULT_GRADE_LABEL = "一年";

// 学年に続く既定の並び。全角スペースが記入スペース(1 文字分)で、
// 組の前に 2・号の前に 3・氏名の前に 1・氏名の後ろに 8 マスぶん空ける。
// (コメント・テンプレートリテラルの全角スペースは lint に掛かるので文字列定数で持つ)
const NAME_TEXT_TAIL = "　　組　　　号　氏名　　　　　　　　";

/** 氏名欄の既定の文字列(学年 + 上記の並び)。 */
export const defaultNameText = (gradeLabel: string = DEFAULT_GRADE_LABEL): string =>
  gradeLabel + NAME_TEXT_TAIL;

const asObject = (raw: unknown): Record<string, unknown> =>
  typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);

// 観点名の言い換え。観点名を編集する UI は無いので保存値は必ず既定由来で、
// 旧い既定「思・表」は「思・判・表」(思考・判断・表現)へ読み替えてよい。
const KANTEN_RENAMES: Record<string, string> = { "思・表": "思・判・表" };
const renameKanten = (cat: string): string => KANTEN_RENAMES[cat] ?? cat;

const SIZES: readonly SizeStep[] = ["s", "m", "l"];
const PAPER_SIZES = Object.keys(PAPERS) as Array<LayoutConfig["paperSize"]>;

/** 紙面設定を既定値で補う。未知のキーは落とし、不正値は既定に倒す。 */
export function normalizeLayoutConfig(raw: unknown): LayoutConfig {
  const d = defaultLayoutConfig();
  const c = asObject(raw);
  const cats = Array.isArray(c.rubricCategories)
    ? c.rubricCategories.filter((x): x is string => typeof x === "string").map(renameKanten)
    : [];
  return {
    paperSize: oneOf(c.paperSize, PAPER_SIZES, d.paperSize),
    cellSizeMm:
      typeof c.cellSizeMm === "number" && Number.isFinite(c.cellSizeMm) && c.cellSizeMm > 0
        ? c.cellSizeMm
        : d.cellSizeMm,
    showRubricBoxes: bool(c.showRubricBoxes, d.showRubricBoxes),
    rubricCategories: cats.length ? cats : d.rubricCategories,
    showPoints: bool(c.showPoints, d.showPoints!),
    rubricBandMode: oneOf(c.rubricBandMode, ["columns", "sections"] as const, d.rubricBandMode!),
    showKantenTotals: bool(c.showKantenTotals, d.showKantenTotals!),
    titleSize: oneOf(c.titleSize, SIZES, d.titleSize!),
    nameSize: oneOf(c.nameSize, SIZES, d.nameSize!),
  };
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** 模範解答を既定値で補う。欠損・不正値は未入力(空)に倒す。 */
export function normalizeAnswer(raw: unknown): Answer {
  const a = asObject(raw);
  const d = emptyAnswer();
  return {
    text: str(a.text) || d.text,
    start: str(a.start) || d.start,
    end: str(a.end) || d.end,
    marks: Array.isArray(a.marks) ? a.marks.map(str) : d.marks,
  };
}

// 設問ツリーを再帰して、解答欄ブロックの模範解答を補う(改行ブロックは持たせない)。
const normalizeQuestions = (qs: QNode[]): QNode[] =>
  qs.map((q) => ({
    ...q,
    children: Array.isArray(q.children) ? normalizeQuestions(q.children) : [],
    block:
      q.block && q.block.type !== "break" ? { ...q.block, answer: normalizeAnswer(q.block.answer) } : q.block,
  }));

/**
 * 設問ツリーを既定値で補う。氏名欄の文字列が無い(導入前の)データは、
 * 学年ラベルから既定の形を組み立てる。gradeLabel はそのまま残す(読むだけ)。
 */
export function normalizeDoc(raw: unknown): EditorDoc {
  const d = asObject(raw);
  const gradeLabel = typeof d.gradeLabel === "string" ? d.gradeLabel : undefined;
  return {
    ...(d as Partial<EditorDoc>),
    version: 1,
    title: typeof d.title === "string" ? d.title : "",
    sections: Array.isArray(d.sections)
      ? (d.sections as SectionNode[]).map((s) => ({
          ...s,
          questions: Array.isArray(s.questions) ? normalizeQuestions(s.questions) : [],
        }))
      : [],
    nameText:
      typeof d.nameText === "string"
        ? d.nameText
        : defaultNameText(gradeLabel || DEFAULT_GRADE_LABEL),
  };
}

/** 保存レコード 1 件を読み込み時に正規化する。 */
export function hydrateSavedTest(t: SavedTest): SavedTest {
  return { ...t, doc: normalizeDoc(t.doc), config: normalizeLayoutConfig(t.config) };
}
