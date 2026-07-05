import { describe, it, expect } from "vitest";
import { exportJson, parseJson } from "../../src/model/persist";
import { defaultBlock } from "../../src/model/types";
import type { EditorDoc } from "../../src/model/types";

const doc: EditorDoc = { version: 1, title: "T", sections: [
  { id: "s1", label: "一", questions: [
    { id: "a", label: "問一", children: [], block: defaultBlock() }] }] };

describe("persist", () => {
  it("export → parse で往復同値", () => {
    expect(parseJson(exportJson(doc))).toEqual(doc);
  });
  it("version 不一致・壊れたJSONは例外", () => {
    expect(() => parseJson(`{"version":99}`)).toThrow();
    expect(() => parseJson("not json")).toThrow();
  });
});
