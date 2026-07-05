import { importExtraction } from "../model/importExtraction";
import { layoutSheet } from "../engine/layout";
import { screenScale } from "../engine/scale";
import type { LayoutConfig } from "../model/types";
import case01 from "../../eval/case01/extraction.json";

export function buildCase01() {
  const doc = importExtraction(case01 as never);
  const config: LayoutConfig = {
    paperSize: "B4",
    cellSizeMm: 10,
    showRubricBoxes: true,
    rubricCategories: ["知・技", "思・表"],
  };
  const scale = screenScale(config.cellSizeMm);
  const layout = layoutSheet(doc, config, scale);
  (window as unknown as Record<string, unknown>).__sheetLayout = layout;
  (window as unknown as Record<string, unknown>).__scale = scale;
  return { doc, config, scale, layout };
}
