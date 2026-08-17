import { importExtraction } from "../model/importExtraction";
import { layoutSheet } from "../engine/layout";
import { printScale, PX_PER_MM } from "../engine/scale";
import type { LayoutConfig } from "../model/types";
import case01 from "../../eval/case01/extraction.json";

// F10: 画面レイアウトは印刷と同一の printScale(1unit=0.05mm)。ink-check は
// __sheetLayout/__scale に加え __pxPerMm(unit→px 係数の元)を読み、px = unit × 0.05 × pxPerMm
// で座標変換する。fixture ルートの zoom は 1(決定的)に固定し、エディタ既定ズームとは独立。
export const FIXTURE_ZOOM = 1;

export function buildCase01() {
  const doc = importExtraction(case01 as never);
  const config: LayoutConfig = {
    paperSize: "B4",
    cellSizeMm: 10,
    showRubricBoxes: true,
    rubricCategories: ["知・技", "思・判・表"],
  };
  const scale = printScale(config.cellSizeMm);
  const layout = layoutSheet(doc, config, scale);
  const pxPerMm = PX_PER_MM * FIXTURE_ZOOM;
  const w = window as unknown as Record<string, unknown>;
  w.__sheetLayout = layout;
  w.__scale = scale;
  w.__pxPerMm = pxPerMm;
  return { doc, config, scale, layout, pxPerMm };
}
