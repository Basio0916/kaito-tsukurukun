import type { TextItem } from "../engine/layout";

// 文字矩形(TextItem)から字の大きさ(engine 単位)を決める規則。画面(SheetView)と
// Excel 出力(render/xlsx)が同じ規則を使い、「同じ紙面」に見えるようにする。

// ラベルセルに重ねる配点だけは、ラベル文字と食い合わないよう矩形の高さの 1/3 に落とす。
// 分母(下帯・計・観点別合計)は矩形の高さで大きさを決め、どれも同じ大きさに揃える。
const POINTS_RATIO = 0.35;
const TEXT_RATIO = 0.55;

// 折り返さない字サイズを見積もるための「1 行の長さ」(em 単位)。分母は半角数字なので
// 全角 1 文字ぶんで数えると過剰に縮み、枠の幅ごとに字サイズが変わってしまう。
export const advanceEm = (text: string): number =>
  [...text].reduce((n, ch) => n + (ch.charCodeAt(0) < 0x100 ? 0.5 : 1), 0);

/**
 * 字の高さ(engine 単位、整数)。
 * - 印字・模範解答はエンジンが決めた em をそのまま使う(矩形を詰めても字は変えない)。
 * - 縦書きは幅基準。ただし氏名欄は w=cell*1.6 と広く、w*0.6 だと大きすぎる(mock は 11px 相当)
 *   ので氏名欄だけ w*0.38 に落とす。
 * - 横書きは矩形の高さ基準だが、文字数ぶんの幅が無ければそこまで縮めて 1 行に収める
 *   (「思・判・表」のような長いラベルを折り返さない)。
 */
export function fontSizeUnits(t: TextItem): number {
  const isAnswer = t.kind === "answer" || t.kind === "answerFree";
  return Math.round(
    (t.kind === "printed" || isAnswer) && t.em != null
      ? t.em
      : t.vertical
        ? t.w * (t.kind === "nameBox" ? 0.38 : 0.6)
        : Math.min(
            t.h * (t.kind === "points" ? POINTS_RATIO : TEXT_RATIO),
            t.w / Math.max(1, advanceEm(t.content)),
          ),
  );
}
