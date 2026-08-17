import { describe, it, expect } from "vitest";
import { getAnonId } from "../../src/metrics/anonId";

// localStorage の最小代替(vitest は node 環境のため実物が無い)
const fakeStorage = () => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe("anonId", () => {
  it("初回に UUID を生成して保存する", () => {
    const s = fakeStorage();
    const id = getAnonId(s);

    expect(id).toMatch(UUID_RE);
    expect(s.map.get("kaito-tsukurukun:anonId")).toBe(id);
  });

  it("2 回目以降は同じ値を返す(同じブラウザは同じ主体)", () => {
    const s = fakeStorage();
    expect(getAnonId(s)).toBe(getAnonId(s));
  });

  it("別のブラウザ(別のストレージ)には別の値が生成される", () => {
    expect(getAnonId(fakeStorage())).not.toBe(getAnonId(fakeStorage()));
  });

  it("壊れた値が入っていたら作り直す(DB の uuid 列に渡さない)", () => {
    const s = fakeStorage();
    s.map.set("kaito-tsukurukun:anonId", "not-a-uuid");

    const id = getAnonId(s);
    expect(id).toMatch(UUID_RE);
    expect(s.map.get("kaito-tsukurukun:anonId")).toBe(id);
  });

  it("保存できない環境でも例外にせず、セッション中は同じ値を返す", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    const first = getAnonId(broken);
    expect(first).toMatch(UUID_RE);
    expect(getAnonId(broken)).toBe(first);
  });
});
