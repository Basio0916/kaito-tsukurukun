import { describe, it, expect } from "vitest";
import { normalizeSegments } from "../../src/engine/layout";
import type { Seg } from "../../src/engine/layout";

const LINE = 1;
const h = (x: number, y: number, len: number, style: Seg["style"] = "solid"): Seg =>
  ({ kind: "h", x, y, len, style });
const v = (x: number, y: number, len: number, style: Seg["style"] = "solid"): Seg =>
  ({ kind: "v", x, y, len, style });

describe("normalizeSegments: 同方向マージ(union)", () => {
  it("同 y・区間重複の 2 h線は 1 本に union される", () => {
    const out = normalizeSegments([h(0, 10, 12), h(6, 10, 12)], LINE);
    const hs = out.filter((s) => s.kind === "h");
    expect(hs.length).toBe(1);
    expect(hs[0]).toMatchObject({ x: 0, y: 10, len: 18 }); // [0,12] ∪ [6,18] = [0,18]
  });
  it("同 y・隣接(端が接する)区間の 2 h線も結合される", () => {
    const out = normalizeSegments([h(0, 10, 6), h(6, 10, 6)], LINE);
    const hs = out.filter((s) => s.kind === "h");
    expect(hs.length).toBe(1);
    expect(hs[0]).toMatchObject({ x: 0, y: 10, len: 12 }); // [0,6]∪[6,12]=[0,12]
  });
  it("同 x・区間重複の 2 v線も 1 本に union される", () => {
    const out = normalizeSegments([v(5, 0, 20), v(5, 10, 20)], LINE);
    const vs = out.filter((s) => s.kind === "v");
    expect(vs.length).toBe(1);
    expect(vs[0]).toMatchObject({ x: 5, y: 0, len: 30 }); // [0,20]∪[10,30]=[0,30]
  });
  it("離れた区間(隣接しない)は結合されず 2 本のまま", () => {
    const out = normalizeSegments([h(0, 10, 6), h(20, 10, 6)], LINE);
    expect(out.filter((s) => s.kind === "h").length).toBe(2);
  });
  it("異なる y の h線は別グループ(マージされない)", () => {
    const out = normalizeSegments([h(0, 10, 6), h(0, 11, 6)], LINE);
    expect(out.filter((s) => s.kind === "h").length).toBe(2);
  });
});

describe("normalizeSegments: h端点スナップ", () => {
  // 右縦線 x=0(外縁=0)、左縦線 x=11(左外縁=12)を跨ぐ y=10 の v を用意。
  const cross = [v(0, 0, 30), v(11, 0, 30)];
  it("不足端点→延長: 右端が v の右外縁(v.x)へ伸びる", () => {
    // h 右端 x=1(v.x=0 まで line ぶん足りない)→ 0 に延長。左端 11(v左外縁12まで1不足)→12。
    const out = normalizeSegments([h(1, 10, 10), ...cross], LINE);
    const hh = out.find((s) => s.kind === "h")!;
    expect(hh.x).toBe(0);            // 右端が v.x=0 に一致
    expect(hh.x + hh.len).toBe(12);  // 左端は v(11) の左外縁 12 に一致
  });
  it("過剰端点→クリップ: 右端が v の外縁を超えていたら詰められる", () => {
    // h 右端 x=-1(v.x=0 を line ぶん超過)→ 0 にクリップ。
    const out = normalizeSegments([h(-1, 10, 13), ...cross], LINE);
    const hh = out.find((s) => s.kind === "h")!;
    expect(hh.x).toBe(0);
    expect(hh.x + hh.len).toBe(12);
  });
  it("交差する v が無い端はそのまま", () => {
    // y=100 には跨ぐ v が無い(v は y[0,30])。端点は動かない。
    const out = normalizeSegments([h(2, 100, 8)], LINE);
    const hh = out.find((s) => s.kind === "h")!;
    expect(hh.x).toBe(2);
    expect(hh.len).toBe(8);
  });
});

describe("normalizeSegments: dashed は正規化対象外", () => {
  it("dashed h は端点スナップもマージもされず素通りする", () => {
    const cross = [v(0, 0, 30), v(11, 0, 30)];
    const out = normalizeSegments([h(2, 10, 8, "dashed"), ...cross], LINE);
    const dashed = out.find((s) => s.style === "dashed")!;
    expect(dashed).toMatchObject({ kind: "h", x: 2, y: 10, len: 8 });
  });
  it("dashed 同士は重複していても union されない", () => {
    const out = normalizeSegments(
      [h(0, 10, 12, "dashed"), h(6, 10, 12, "dashed")], LINE,
    );
    expect(out.filter((s) => s.style === "dashed").length).toBe(2);
  });
});

describe("normalizeSegments: 不変条件", () => {
  it("全座標・全長さが整数を保つ", () => {
    const out = normalizeSegments(
      [h(2, 10, 8), v(0, 0, 30), v(11, 0, 30), h(6, 10, 6)], LINE,
    );
    for (const s of out) for (const n of [s.x, s.y, s.len]) expect(Number.isInteger(n)).toBe(true);
  });
});
