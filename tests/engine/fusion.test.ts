import { describe, it, expect } from "vitest";
import { layoutSheet } from "../../src/engine/layout";
import { defaultBlock } from "../../src/model/types";
import type { EditorDoc, LayoutConfig } from "../../src/model/types";

const config: LayoutConfig = {
  paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true,
  rubricCategories: ["知・技", "思・表"],
};
// 手計算しやすい素朴なスケール(pieceGap/unitGap は F6 で撤廃)
const S = { cell: 10, furniture: 10, line: 1, label: 5, sectionGap: 10, rubricH: 7, titleW: 12, nameW: 16 };

// --- Item A: 角の直交重ね(実線の横線が外形全幅を張る) ---
describe("Item A: 実線の横線は外形全幅(W)を張り、角で縦線と直交重ねする", () => {
  const doc: EditorDoc = {
    version: 1, title: "T",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "q1", label: "問一", children: [],
        block: { ...defaultBlock(), type: "choice", count: 2, kanten: "knowledge" } },
    ]}],
  };
  const L = layoutSheet(doc, config, S);
  const reg = L.regions.find((r) => r.blockId === "q1")!.rects[0];
  // F7: emitter は len=cell+line で出すが、正規化層が左端を左 v の左外縁へスナップし
  // len=W(12)へ揃える(単一 unit なので右角も左角も自分で閉じる)。
  const HW = S.cell + 2 * S.line; // 12(正規化スナップ後)
  it("上枠の実線横線は x=外形右辺・len=W(12)へ正規化され、左右の角で縦線と直交重ねする", () => {
    const top = L.segments.filter(
      (s) => s.kind === "h" && s.style === "solid" && s.y === reg.y && s.x === reg.x && s.len === HW,
    );
    expect(top.length).toBe(1);
    // 右縦線(x=reg.x)が reg.y を跨ぐ = 角で直交重ね。F7 で v は sectionHead 枠と融合し
    // y=0 から始まるため、開始一致ではなく「reg.y を y 区間が跨ぐ」で判定する。
    const rightV = L.segments.find(
      (s) => s.kind === "v" && s.x === reg.x && s.y <= reg.y && s.y + s.len >= reg.y,
    );
    expect(rightV).toBeTruthy();
  });
  it("点線区切りは縦線間(x=X+line・len=cell)のまま", () => {
    const dash = L.segments.filter((s) => s.style === "dashed");
    expect(dash.length).toBe(1);
    expect(dash[0].x).toBe(reg.x + S.line);
    expect(dash[0].len).toBe(S.cell);
  });
});

// --- Item B: 縦の一体化(col unit 内 piece 融合) ---
describe("Item B: col unit の隣接 piece は境界 h 線を1本共有し、縦線は融合全高1対", () => {
  const doc: EditorDoc = {
    version: 1, title: "T",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "p1", label: "問一", children: [],
        block: { ...defaultBlock(), type: "choice", count: 2, kanten: "knowledge" } },
      { id: "p2", label: "問二", children: [],
        block: { ...defaultBlock(), type: "choice", count: 2, kanten: "knowledge" } },
    ]}],
  };
  const L = layoutSheet(doc, config, S);
  const r1 = L.regions.find((r) => r.blockId === "p1")!.rects[0];
  const r2 = L.regions.find((r) => r.blockId === "p2")!.rects[0];
  it("2 piece は隙間なく連結する(下の piece の上端 = 上の piece の下端)", () => {
    expect(r2.y).toBe(r1.y + r1.h);
  });
  // 正規化スナップ後の h 線長 = W(12)。
  const HW = S.cell + 2 * S.line;
  it("境界 y(=r1 下端)に実線の横線はちょうど1本(上の piece が所有・下は上線を出さない)", () => {
    const boundaryY = r1.y + r1.h;
    const at = L.segments.filter(
      (s) => s.kind === "h" && s.style === "solid" && s.y === boundaryY && s.x === r1.x && s.len === HW,
    );
    expect(at.length).toBe(1);
  });
  it("縦線は両 piece を貫く連続1対のみ(短い piece 単体高の縦線は残らない)", () => {
    // F7: 縦線は sectionHead 枠とも融合し y=0 から col 底まで1本になる。右縦線=r1.x、
    // 左縦線=r1.x+w-line。両縦線とも [r1.y, r2.y+r2.h] 全域を跨ぐ連続線であることを検証する。
    const inRange = (s: { x: number }) => s.x >= r1.x && s.x <= r1.x + r1.w;
    const spansBoth = (s: { y: number; len: number }) => s.y <= r1.y && s.y + s.len >= r2.y + r2.h;
    const v = L.segments.filter((s) => s.kind === "v" && inRange(s) && spansBoth(s));
    expect(v.length).toBe(2); // 右縦線・左縦線の1対
    // 短い縦線(piece 単体外形高 = r.h+line)が境界内に残っていない
    const strayLens = [r1.h + S.line, r2.h + S.line];
    const stray = L.segments.filter(
      (s) => s.kind === "v" && strayLens.includes(s.len) && inRange(s) &&
        s.y >= r1.y && s.y < r2.y + r2.h,
    );
    expect(stray.length).toBe(0);
  });
});

// --- Item C: 横の一体化(section 内 隣接 unit 融合) ---
describe("Item C: section 内の隣接 unit は継ぎ目 v 線を1本共有(高い方の高さ)", () => {
  // 高さの違う 2 unit を横並びにする。1列に両方は収まらない大きさ(H=21)。
  // a=18マス(1+18=19≤21)、b=8マス(19+9>21 で改列)→ 別 col unit・高さ違い。
  const doc: EditorDoc = {
    version: 1, title: "T",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "a", label: "問一", children: [],
        block: { ...defaultBlock(), type: "choice", count: 18, kanten: "knowledge" } },
      { id: "b", label: "問二", children: [],
        block: { ...defaultBlock(), type: "choice", count: 8, kanten: "knowledge" } },
    ]}],
  };
  const L = layoutSheet(doc, config, S);
  const ra = L.regions.find((r) => r.blockId === "a")!.rects[0];
  const rb = L.regions.find((r) => r.blockId === "b")!.rects[0];
  // 単一 piece col の融合外形高 = region.h(innerH+line) + 上枠 line。
  const fusedH = (r: { h: number }) => r.h + S.line;
  it("2 unit は隙間なく連結する(左 unit の右辺 = 右 unit の左辺)", () => {
    expect(rb.x).toBe(ra.x + ra.w - S.line);
  });
  it("継ぎ目 x に実線の縦線はちょうど1本、高さ=両隣の高い方", () => {
    const seamX = rb.x; // 共有辺 = a の左辺 = b の右辺
    const maxH = Math.max(fusedH(ra), fusedH(rb));
    const seam = L.segments.filter(
      (s) => s.kind === "v" && s.style === "solid" && s.x === seamX && s.y === ra.y && s.len === maxH,
    );
    expect(seam.length).toBe(1);
  });
});

// --- Item C(span 参加): col|span の継ぎ目も v 1本・高さ max ---
describe("Item C: col と span の継ぎ目 v 線も1本共有(span の右端 edge 高さ)", () => {
  // a=choice 5(col, 1+5=6≤21)、b=extraction n=25(1+25=26>21 → span, chunks=[20,5])。
  const doc: EditorDoc = {
    version: 1, title: "T",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "a", label: "問一", children: [],
        block: { ...defaultBlock(), type: "choice", count: 5, kanten: "knowledge" } },
      { id: "b", label: "問二", children: [],
        block: { ...defaultBlock(), type: "cells", n: 25, kanten: "thinking" } },
    ]}],
  };
  const L = layoutSheet(doc, config, S);
  const ra = L.regions.find((r) => r.blockId === "a")!.rects[0];
  const rbBand = L.regions.find((r) => r.blockId === "b")!.rects[0]; // span 帯 rect
  it("span は col と隙間なく連結する(span の右辺 = col の左縦線位置)", () => {
    expect(rbBand.x).toBe(ra.x + ra.w - S.line);
  });
  it("継ぎ目 x の実線縦線は1本だけ、高さ=max(col 融合全高, span 右端 edge 全高)", () => {
    const seamX = rbBand.x;
    // col 融合全高 = region.h + 上枠 line。span 右端 edge 全高 = F7 で帯底線と本体 top を
    // 融合したため 3*line + label + 20*cell(境界 line を共有し従来より line ぶん低い)。
    const colH = ra.h + S.line;
    const spanEdge0H = 3 * S.line + S.label + 20 * S.cell;
    const maxH = Math.max(colH, spanEdge0H);
    const seam = L.segments.filter(
      (s) => s.kind === "v" && s.style === "solid" && s.x === seamX && s.y === ra.y,
    );
    expect(seam.length).toBe(1);
    expect(seam[0].len).toBe(maxH);
  });
});

// --- Item D: 観点表の隣接セル融合 ---
describe("Item D: 隣接する観点マスは境界 v を1本共有する", () => {
  // 同 section に横並びの 2 unit(両方 knowledge のみ)→ row0 に隣接する2マス。
  // 1列に両方が収まらない大きさにして別 col unit へ分ける(H=21)。
  const doc: EditorDoc = {
    version: 1, title: "T",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "a", label: "問一", children: [],
        block: { ...defaultBlock(), type: "choice", count: 15, kanten: "knowledge" } },
      { id: "b", label: "問二", children: [],
        block: { ...defaultBlock(), type: "choice", count: 15, kanten: "knowledge" } },
    ]}],
  };
  const L = layoutSheet(doc, config, S);
  const ra = L.regions.find((r) => r.blockId === "a")!.rects[0];
  const rb = L.regions.find((r) => r.blockId === "b")!.rects[0];
  const contentBottom = S.label + 2 + L.meta.H * S.cell;
  const rubricHs = L.segments.filter((s) => s.kind === "h" && s.y > contentBottom);
  const rubricY = Math.min(...rubricHs.map((s) => s.y));
  it("隣接マスの境界 v(共有辺)は1本だけ", () => {
    // a(右)の左辺 = b(左)の右辺 = 共有 seam
    expect(rb.x).toBe(ra.x + ra.w - S.line);
    const seamX = rb.x;
    const v = L.segments.filter(
      (s) => s.kind === "v" && s.style === "solid" && s.x === seamX &&
        s.y >= rubricY && s.y < rubricY + S.rubricH + 1,
    );
    expect(v.length).toBe(1);
  });
});
