import type { SheetLayout } from "../src/engine/layout";
import type { Scale } from "../src/engine/scale";

declare global {
  interface Window {
    __sheetLayout?: SheetLayout;
    __scale?: Scale;
    __pxPerMm?: number;
  }
}

export {};
