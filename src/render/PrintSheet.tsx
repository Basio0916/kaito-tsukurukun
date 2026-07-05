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

type Props = { doc: EditorDoc; config: LayoutConfig };

// 印刷ビュー。design-decisions §3・§6 に従い、画面プレビュー(px)の拡縮ではなく
// printScale(1unit=0.05mm)で layoutSheet を呼び直して mm 実寸で描く。
// → マスは常に 10.000mm。通常時 display:none、@media print でのみ表示。
export function PrintSheet({ doc, config }: Props) {
  const scale = useMemo(() => printScale(config.cellSizeMm), [config.cellSizeMm]);
  const layout = useMemo(() => layoutSheet(doc, config, scale), [doc, config, scale]);

  return (
    <div className="print-sheet">
      <style>{`@page { size: ${pageSizeMm(config.paperSize)}; margin: 8mm; }`}</style>
      <SheetView
        layout={layout}
        line={scale.line}
        toUnit={(v) => `${v * 0.05}mm`}
        showLow={false}
      />
    </div>
  );
}
