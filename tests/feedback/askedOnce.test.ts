import { describe, it, expect } from "vitest";
import { hasAskedFeedback, markFeedbackAsked } from "../../src/feedback/askedOnce";

// localStorage の最小代替(vitest は node 環境のため実物が無い)
const fakeStorage = () => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
};

describe("askedOnce", () => {
  it("初回は未記録", () => {
    expect(hasAskedFeedback(fakeStorage())).toBe(false);
  });

  it("記録すると以後は聞いた扱いになる(テストを何件作っても変わらない)", () => {
    const s = fakeStorage();
    markFeedbackAsked("2026-09-01T10:00:00.000Z", s);

    expect(hasAskedFeedback(s)).toBe(true);
    expect(s.map.get("kaito-tsukurukun:feedbackAskedAt")).toBe("2026-09-01T10:00:00.000Z");
  });

  it("保存できない環境でも例外にしない(カード表示は妨げない)", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(hasAskedFeedback(broken)).toBe(false);
    expect(() => markFeedbackAsked("2026-09-01T10:00:00.000Z", broken)).not.toThrow();
  });
});
