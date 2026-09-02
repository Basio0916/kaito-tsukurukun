import { useMemo } from "react";
import type { EditorDoc, LayoutConfig } from "../model/types";
import { PAPERS } from "../model/types";
import { layoutSheet } from "../engine/layout";
import { printScale } from "../engine/scale";
import { SheetView } from "./SheetView";
import "./print.css";

// @page size は CSS の名前付き用紙(B4 等)を使わない。
// CSS の "B4" は ISO B4(250×353mm)で、国語解答用紙で使う JIS B4(257×364mm)と
// 寸法が違うため、PAPERS の実寸(mm)を landscape 向き(横×縦)で直接指定する。
const pageSizeMm = (p: LayoutConfig["paperSize"]): string => {
  const { w, h } = PAPERS[p]; // w>h の横向き実寸
  return `${w}mm ${h}mm`;
};

type Props = { doc: EditorDoc; config: LayoutConfig; forceVisible?: boolean; showAnswers?: boolean };

// 印刷ビュー。design-decisions §3・§6 に従い、画面プレビュー(px)の拡縮ではなく
// printScale(1unit=0.05mm)で layoutSheet を呼び直して mm 実寸で描く。
// → マスは常に 10.000mm。通常時 display:none、@media print でのみ表示。
// forceVisible は印刷インク照合テストの固定ルート専用(編集UIを介さず常時表示する)。
// showAnswers: 模範解答入り(正解シート)。文字色は渡さない=黒(スキャン前提で濃さを最大にする)。
export function PrintSheet({ doc, config, forceVisible = false, showAnswers = false }: Props) {
  const scale = useMemo(() => printScale(config.cellSizeMm), [config.cellSizeMm]);
  const layout = useMemo(
    () => layoutSheet(doc, config, scale, { showAnswers }),
    [doc, config, scale, showAnswers],
  );

  return (
    <div className="print-sheet" style={forceVisible ? { display: "block" } : undefined}>
      {/* @page margin:0 で紙全面をキャンバスにし、8mm 余白は print.css の
          .print-sheet padding で確保する(Item A: @page margin 指定時に内容が
          余白帯へ溢れて紙端でクリップされる症状を実測。機序は未特定だが
          padding 方式で解消することを実測確認済み。詳細は print.css を参照)。 */}
      <style>{`@page { size: ${pageSizeMm(config.paperSize)}; margin: 0; }`}</style>
      <SheetView
        layout={layout}
        line={scale.line}
        toUnit={(v) => `${v * 0.05}mm`}
        showLow={false}
      />
    </div>
  );
}
