import { describe, it, expect } from "vitest";
import { clearDraft, loadDraft, pickNewer, saveDraft, type Draft } from "../../src/model/draft";
import { defaultBlock, defaultLayoutConfig } from "../../src/model/types";
import type { EditorDoc, SavedTest } from "../../src/model/types";
import type { StorageLike } from "../../src/model/localTestStore";

class FakeStorage implements StorageLike {
  map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

const docOf = (title: string): EditorDoc => ({
  version: 1,
  title,
  gradeLabel: "三年",
  sections: [
    { id: "s1", label: "一", questions: [{ id: "a", label: "問一", children: [], block: defaultBlock() }] },
  ],
});

const draftOf = (title: string, updatedAt: string): Draft => ({
  doc: docOf(title),
  config: defaultLayoutConfig(),
  updatedAt,
});

const savedOf = (title: string, updatedAt: string): SavedTest => ({
  id: "t1",
  doc: docOf(title),
  config: defaultLayoutConfig(),
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt,
});

describe("draft", () => {
  it("保存した下書きを読み戻せる", () => {
    const s = new FakeStorage();
    saveDraft("t1", draftOf("未送信", "2026-09-01T10:00:00.000Z"), s);

    expect(loadDraft("t1", s)?.doc.title).toBe("未送信");
    expect(s.getItem("kaito-tsukurukun:draft:t1")).not.toBeNull();
  });

  it("下書きが無い・壊れている場合は null", () => {
    const s = new FakeStorage();
    expect(loadDraft("t1", s)).toBeNull();
    s.setItem("kaito-tsukurukun:draft:t1", "{ not json");
    expect(loadDraft("t1", s)).toBeNull();
  });

  it("clearDraft で消える(送信に成功したら残さない)", () => {
    const s = new FakeStorage();
    saveDraft("t1", draftOf("x", "2026-09-01T10:00:00.000Z"), s);
    clearDraft("t1", s);
    expect(loadDraft("t1", s)).toBeNull();
  });
});

describe("pickNewer", () => {
  it("下書きの方が新しければ下書きを採用する", () => {
    const r = pickNewer(
      savedOf("保存済み", "2026-09-01T09:00:00.000Z"),
      draftOf("未送信", "2026-09-01T10:00:00.000Z"),
    );
    expect(r.doc.title).toBe("未送信");
    expect(r.fromDraft).toBe(true);
  });

  it("保存済みの方が新しければ保存済みを採用する(別の端末で編集した場合)", () => {
    const r = pickNewer(
      savedOf("保存済み", "2026-09-01T11:00:00.000Z"),
      draftOf("古い未送信", "2026-09-01T10:00:00.000Z"),
    );
    expect(r.doc.title).toBe("保存済み");
    expect(r.fromDraft).toBe(false);
  });

  it("下書きが無ければ保存済みをそのまま使う", () => {
    const r = pickNewer(savedOf("保存済み", "2026-09-01T09:00:00.000Z"), null);
    expect(r.doc.title).toBe("保存済み");
    expect(r.fromDraft).toBe(false);
  });
});
