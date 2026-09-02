import { describe, it, expect } from "vitest";
import { layoutSheet } from "../../src/engine/layout";
import { importExtraction } from "../../src/model/importExtraction";
import { defaultBlock } from "../../src/model/types";
import type { EditorDoc, LayoutConfig, QNode } from "../../src/model/types";
import type { ExtractionResult } from "../../src/model/schema";
import case01 from "../../eval/case01/extraction.json";

const config: LayoutConfig = {
  paperSize: "B4", cellSizeMm: 10, showRubricBoxes: true,
  rubricCategories: ["知・技", "思・表"],
};
// 手計算しやすい素朴なスケール
const S = { cell: 10, furniture: 10, line: 1, label: 5, sectionGap: 10, rubricH: 7, titleW: 12, nameW: 16 };

const miniDoc: EditorDoc = {
  version: 1, title: "T",
  sections: [{ id: "s1", label: "一", questions: [
    { id: "q1", label: "問一", children: [],
      block: { ...defaultBlock(), type: "choice", count: 2, kanten: "knowledge" } },
  ]}],
};

describe("layoutSheet 最小ケース(choice 2マス)の手計算検証", () => {
  const L = layoutSheet(miniDoc, config, S);
  // piece 内部高 = label(5) + 2セル(20) = 25。col 融合外形高 = 25 + 2*line = 27。
  // F7: 縦線は sectionHead 枠(高さ 7)と融合し y=0 から始まる連続1本になる。
  const reg = L.regions.find((r) => r.blockId === "q1")!.rects[0];
  it("piece の縦線2本は sectionHead 枠と融合した連続線として piece 全高を跨ぐ", () => {
    const spans = (s: { y: number; len: number }) => s.y <= reg.y && s.y + s.len >= reg.y + reg.h;
    const v = L.segments.filter(
      (s) => s.kind === "v" && s.x >= reg.x && s.x <= reg.x + reg.w && spans(s),
    );
    expect(v.length).toBe(2);
    // 右縦線と左縦線の x 差 = line + cell = 11
    expect(Math.abs(v[0].x - v[1].x)).toBe(11);
  });
  it("上枠・ラベル下線・底線の横線は正規化スナップ後 len=W(12)で右辺 X から張られる", () => {
    // F7: emitter は len=cell+line で出すが、正規化層が左端を左 v 外縁へスナップし len=W(12)。
    // piece 外形範囲(y ∈ [reg.y, reg.y+reg.h])に絞って上枠・ラベル下線・底線の3本を数える。
    const HW = S.cell + 2 * S.line;
    const h = L.segments.filter(
      (s) => s.kind === "h" && s.style === "solid" && s.len === HW &&
        s.y >= reg.y && s.y <= reg.y + reg.h,
    );
    expect(h.length).toBe(3);
  });
  it("セル区切りの点線は1本(2マスの間)", () => {
    expect(L.segments.filter((s) => s.style === "dashed").length).toBe(1);
  });
  it("知技ラベルは網掛けされる", () => {
    expect(L.shades.length).toBeGreaterThanOrEqual(1);
  });
  it("HitRegion が blockId q1 で1つ", () => {
    expect(L.regions.map((r) => r.blockId)).toContain("q1");
  });
});

describe("自由枠(box)の prefix/suffix 固定印字(F14-4)", () => {
  // 生徒記入部分 n=4・suffix「べからず。」(5文字)の box。
  // 枠の上端に prefix・下端に suffix を printed テキストで置き、内側区切り(点線)は引かない。
  const boxDoc: EditorDoc = {
    version: 1, title: "B",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "qb", label: "問一", children: [],
        block: { ...defaultBlock(), type: "box", n: 4, prefix: "", suffix: "べからず。", kanten: "thinking" } },
    ]}],
  };
  const L = layoutSheet(boxDoc, config, S);
  const reg = L.regions.find((r) => r.blockId === "qb")!.rects[0];
  const bodyTop = reg.y + S.line + S.label; // 上枠 line + ラベル帯 label の下

  it("suffix の各文字が printed テキストとして出る", () => {
    const printed = L.texts.filter((t) => t.kind === "printed");
    const contents = printed.map((t) => t.content).join("");
    expect(contents).toBe("べからず。");
  });
  it("suffix は枠の下端(生徒記入部分の下)に置かれる", () => {
    const printed = L.texts.filter((t) => t.kind === "printed").sort((a, b) => a.y - b.y);
    // 5文字の suffix。先頭の suffix 文字は n(4)マスの直後 = bodyTop + 4*cell。
    expect(printed[0].y).toBe(bodyTop + 4 * S.cell);
    // 連続配置(1文字=1マス)
    for (let i = 1; i < printed.length; i++) {
      expect(printed[i].y).toBe(printed[i - 1].y + S.cell);
    }
  });
  it("box は内側の区切り線(点線)を引かない", () => {
    expect(L.segments.filter((s) => s.style === "dashed").length).toBe(0);
  });
  it("印字は縦書きで出す(句読点・括弧が縦書き字形になるように)", () => {
    const printed = L.texts.filter((t) => t.kind === "printed");
    expect(printed.every((t) => t.vertical)).toBe(true);
  });
  it("固定文字の字の高さ(em)は printSize から決まり、大は中より大きい", () => {
    const printed = L.texts.filter((t) => t.kind === "printed");
    const emM = Math.round(S.cell * 0.55);
    expect(printed.every((t) => t.em === emM)).toBe(true);
    const large: EditorDoc = {
      ...boxDoc,
      sections: [{ id: "s1", label: "一", questions: [
        { id: "qb", label: "問一", children: [],
          block: { ...boxDoc.sections[0].questions[0].block!, printSize: "l" } },
      ]}],
    };
    const L2 = layoutSheet(large, config, S);
    const printed2 = L2.texts.filter((t) => t.kind === "printed");
    expect(printed2.length).toBe(printed.length);
    expect(printed2.every((t) => t.em === Math.round(S.cell * 0.55 * 1.25))).toBe(true);
  });
});

describe("観点表(rubric)の疎なマス描画と網掛け", () => {
  // 3列: 知識のみ / 思考のみ / 混在(2 piece・別観点) を別 section で作り、
  // それぞれ単一 col unit になるようにする(H=21 に十分収まる小さいブロック)。
  const rubricDoc: EditorDoc = {
    version: 1, title: "R",
    sections: [
      { id: "sK", label: "一", questions: [
        { id: "qK", label: "問一", children: [],
          block: { ...defaultBlock(), type: "choice", count: 2, kanten: "knowledge" } },
      ]},
      { id: "sT", label: "二", questions: [
        { id: "qT", label: "問二", children: [],
          block: { ...defaultBlock(), type: "choice", count: 2, kanten: "thinking" } },
      ]},
      { id: "sM", label: "三", questions: [
        { id: "qM1", label: "問三", children: [],
          block: { ...defaultBlock(), type: "choice", count: 2, kanten: "knowledge" } },
        { id: "qM2", label: "問四", children: [],
          block: { ...defaultBlock(), type: "choice", count: 2, kanten: "thinking" } },
      ]},
    ],
  };
  const L = layoutSheet(rubricDoc, config, S);
  const cellW = S.cell;
  const rubricH = S.rubricH;
  // 各 section は unit を1つずつ持つ。unit の右辺 x は HitRegion(col の外形 rect)から取る。
  const xK = L.regions.find((r) => r.blockId === "qK")!.rects[0].x;
  const xT = L.regions.find((r) => r.blockId === "qT")!.rects[0].x;
  const xM = L.regions.find((r) => r.blockId === "qM1")!.rects[0].x;
  // rubricY は3 unit で共通。row0 の上線 y の最小値(=rubricY)を段組みの y から求める。
  // rubric 帯の横線は解答列域より下にあるので、それらの y の最小を rubricY とする。
  const contentBottom = S.label + 2 + L.meta.H * S.cell; // ざっくり列域下端の下限
  const rubricHs = L.segments.filter((s) => s.kind === "h" && s.y > contentBottom);
  const rubricY = Math.min(...rubricHs.map((s) => s.y));

  // ある unit(右辺 x, 幅 cellW)の row(0|1)に閉じた矩形マスがあるか。
  // 上辺・下辺の h 線分と、左右の v 線分が矩形範囲を覆っていることを確認する。
  const cellExists = (x: number, row: 0 | 1): boolean => {
    const top = rubricY + row * rubricH;
    const bottom = top + rubricH;
    const bodyX = x + S.line;
    const hasH = (y: number) =>
      L.segments.some((s) => s.kind === "h" && s.style === "solid" && s.y === y &&
        s.x <= bodyX && s.x + s.len >= bodyX + cellW);
    // 左右の縦線(x=右辺, x=右辺+line+cell)がこの row の範囲を覆う
    const hasV = (vx: number) =>
      L.segments.some((s) => s.kind === "v" && s.style === "solid" && s.x === vx &&
        s.y <= top && s.y + s.len >= bottom);
    return hasH(top) && hasH(bottom) && hasV(x) && hasV(x + S.line + S.cell);
  };
  const shadeAt = (x: number, row: 0 | 1): boolean => {
    const top = rubricY + row * rubricH;
    return L.shades.some((r) => Math.abs(r.x - (x + S.line)) < 1 && Math.abs(r.y - top) < 1);
  };

  it("row0(知技)は知識を含む列(K・混在)だけに閉じた網掛けマスを出す", () => {
    expect(cellExists(xK, 0)).toBe(true);
    expect(cellExists(xM, 0)).toBe(true);
    expect(cellExists(xT, 0)).toBe(false); // 思考のみは row0 マスなし
    expect(shadeAt(xK, 0)).toBe(true);
    expect(shadeAt(xM, 0)).toBe(true);
  });
  it("row1(思表)は思考を含む列(T・混在)だけに閉じた非網掛けマスを出す", () => {
    expect(cellExists(xT, 1)).toBe(true);
    expect(cellExists(xM, 1)).toBe(true);
    expect(cellExists(xK, 1)).toBe(false); // 知識のみは row1 マスなし
    expect(shadeAt(xT, 1)).toBe(false);
    expect(shadeAt(xM, 1)).toBe(false);
  });
  it("線分の重複がない(疎マス化後も所有者は1つ)", () => {
    const keys = L.segments.map((s) => `${s.kind}:${s.x}:${s.y}:${s.len}:${s.style}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("端点抜き出しの 終 マーカー上線(要件§5.3: 境界線はマーカー側が所有)", () => {
  const epDoc: EditorDoc = {
    version: 1, title: "E",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "qe", label: "問一", children: [],
        block: { ...defaultBlock(), type: "endpoints", nStart: 3, nEnd: 2, kanten: "thinking" } },
    ]}],
  };
  const L = layoutSheet(epDoc, config, S);
  // piece の frameTop は HitRegion の外形 rect の y。
  const frameTop = L.regions.find((r) => r.blockId === "qe")!.rects[0].y;
  // labels は [問一] の1つ(section 直下・祖先なし)。
  const labels = 1;
  const bodyTop = frameTop + S.line + labels * S.label; // セル run 開始 y
  // run 順: 始marker(label) → 始cells(3*cell) → 終marker …
  const owariMarkerY = bodyTop + S.label + 3 * S.cell;
  // F6 Item A: 実線横線は右辺 X から角重ね。単一 unit(最右かつ最左)なので
  // 最左延長 +line が付き len=W(12)。regionX = 列の右辺。
  const regionX = L.regions.find((r) => r.blockId === "qe")!.rects[0].x;
  const HW = S.cell + 2 * S.line;

  it("終 マーカー帯の上端に実線の横線がある(始セル群との境界)", () => {
    const seg = L.segments.find(
      (s) => s.kind === "h" && s.style === "solid" && s.y === owariMarkerY &&
        s.x === regionX && s.len === HW,
    );
    expect(seg, `終マーカー上線 y=${owariMarkerY} x=${regionX} が無い`).toBeTruthy();
  });
  it("始 マーカーは piece 先頭なので上線を重複して出さない(ラベル下線が受ける)", () => {
    // 始マーカー帯の上端 = bodyTop。ここに来る solid 横線はラベル下線(len=HW)1本のみ。
    const at = L.segments.filter(
      (s) => s.kind === "h" && s.style === "solid" && s.y === bodyTop && s.x === regionX && s.len === HW,
    );
    expect(at.length).toBe(1);
  });
});

describe("自由枠(box)のカラムまたぎ時の prefix/suffix(F14-4)", () => {
  // H=21。box n=25・prefix「はじめ」(3)・suffix「べからず。」(5)= 33文字ぶんの高さ。
  // labels=1 なので chunkSize = H-1 = 20。chunks=[20,13]。またぎになる。
  // prefix は全体先頭(第1チャンクの先頭)、suffix は全体末尾(最終チャンクの末尾)に付く。
  const spanBoxDoc: EditorDoc = {
    version: 1, title: "SB",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "qsb", label: "問一", children: [],
        block: { ...defaultBlock(), type: "box", n: 25, prefix: "はじめ", suffix: "べからず。", kanten: "thinking" } },
    ]}],
  };
  const L = layoutSheet(spanBoxDoc, config, S);
  const printed = L.texts.filter((t) => t.kind === "printed");
  it("span になり、prefix と suffix の全文字が printed で出る", () => {
    // またぎで span unit(rects が帯 + 各列)になっていること
    const reg = L.regions.find((r) => r.blockId === "qsb")!;
    expect(reg.rects.length).toBeGreaterThan(2);
    const contents = printed.map((t) => t.content).sort().join("");
    expect(contents).toBe([..."はじめべからず。"].sort().join(""));
  });
  it("prefix は先頭列(右端の列)の先頭に付く", () => {
    // 座標系は右端からの距離(左向きに増加)。右端=第1チャンクの列は x が最小。
    const minX = Math.min(...printed.map((t) => t.x));
    const rightCol = printed.filter((t) => t.x === minX).sort((a, b) => a.y - b.y);
    expect(rightCol.slice(0, 3).map((t) => t.content).join("")).toBe("はじめ");
  });
  it("suffix は最終列(左端の列)の末尾に付く", () => {
    // 左端=最終チャンクの列は x が最大。
    const maxX = Math.max(...printed.map((t) => t.x));
    const leftCol = printed.filter((t) => t.x === maxX).sort((a, b) => a.y - b.y);
    expect(leftCol.slice(-5).map((t) => t.content).join("")).toBe("べからず。");
  });
  it("box は内側の区切り線(点線)を引かない(またぎでも)", () => {
    expect(L.segments.filter((s) => s.style === "dashed").length).toBe(0);
  });
});

describe("カラムまたぎの最終列に後続ブロックを続ける(tail)", () => {
  // H=21。問一 cells 25 → chunks=[20,5]。最終列(左端)は 帯1 + 5 = 6 ぶんしか使わない
  // ので、問二(ラベル1+1マス)は改列せずその下に続く。
  const doc: EditorDoc = {
    version: 1, title: "T",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "a", label: "問一", children: [],
        block: { ...defaultBlock(), type: "cells", n: 25, kanten: "thinking" } },
      { id: "b", label: "問二", children: [],
        block: { ...defaultBlock(), type: "choice", count: 1, kanten: "knowledge" } },
    ]}],
  };
  const L = layoutSheet(doc, config, S);
  const spanRects = L.regions.find((r) => r.blockId === "a")!.rects;
  const lastCol = spanRects[spanRects.length - 1]; // 最終チャンク(左端の列)
  const tail = L.regions.find((r) => r.blockId === "b")!.rects[0];

  it("後続ブロックは新しい列を起こさず、またぎ最終列の真下に置かれる", () => {
    expect(tail.x).toBe(lastCol.x);          // 同じ列(右辺一致)
    expect(tail.w).toBe(lastCol.w);
    expect(tail.y).toBe(lastCol.y + lastCol.h - S.line); // 本体の底線を境界として共有
  });
  it("最終列の縦線2本は tail の下端まで伸びる", () => {
    const bottom = tail.y + tail.h;
    const covers = (v: { y: number; len: number }) => v.y <= tail.y && v.y + v.len >= bottom;
    const v = L.segments.filter(
      (s) => s.kind === "v" && s.style === "solid" &&
        s.x >= tail.x && s.x <= tail.x + tail.w && covers(s),
    );
    expect(v.length).toBe(2);
  });
  it("tail のラベル・マスが描かれ、観点表には両方の観点が出る", () => {
    expect(L.texts.some((t) => t.kind === "label" && t.content === "問二" && t.y >= tail.y)).toBe(true);
    // 知(問二)と思(問一)の混在列 → 観点表は2行ともマスを持つ
    const rubricRows = new Set(L.shades.map((r) => r.y));
    expect(rubricRows.size).toBeGreaterThan(0);
  });
  it("h 線の端点は v 線の外縁に一致する(またぎ + tail の角が閉じる)", () => {
    const solidV = L.segments.filter((s) => s.kind === "v" && s.style === "solid");
    const bad: string[] = [];
    for (const h of L.segments.filter((s) => s.kind === "h" && s.style === "solid")) {
      const crossers = solidV.filter((v) => v.y <= h.y && v.y + v.len >= h.y);
      const rE = h.x, lE = h.x + h.len;
      const rNear = crossers.filter((v) => Math.abs(v.x - rE) <= S.line);
      if (rNear.length && !rNear.some((v) => v.x === rE)) bad.push(`右端 x=${rE} y=${h.y}`);
      const lNear = crossers.filter((v) => Math.abs(v.x + S.line - lE) <= S.line);
      if (lNear.length && !lNear.some((v) => v.x + S.line === lE)) bad.push(`左端 x=${lE} y=${h.y}`);
    }
    expect(bad, `v 外縁に一致しない h 端点:\n${bad.join("\n")}`).toEqual([]);
  });
});

describe("またぎのラベル帯は col と同じ縦積み(「問四 （２）」とマージしない)", () => {
  // H=21。ラベル帯は1行 0.5 マスなので（２）は 0.5(祖先)+0.5(自)+21 = 22 で
  // ちょうど col に入らず span になる。帯2行(1マス)+境界罫線(0.1マス)を引くので
  // chunkSize = floor(21-1.1) = 19 → 19,2 の2列に割る。
  const doc: EditorDoc = {
    version: 1, title: "T",
    sections: [{ id: "s1", label: "四", questions: [
      { id: "p", label: "問四", children: [
        { id: "c1", label: "（１）", children: [],
          block: { ...defaultBlock(), type: "cells", n: 1, kanten: "knowledge" } },
        { id: "c2", label: "（２）", children: [],
          block: { ...defaultBlock(), type: "cells", n: 21, kanten: "thinking" } },
      ] },
    ]}],
  };
  const L = layoutSheet(doc, config, S);
  const band = L.regions.find((r) => r.blockId === "c2")!.rects[0];
  const bandTexts = L.texts
    .filter((t) => t.kind === "label" && t.blockId === "c2")
    .sort((a, b) => a.y - b.y);

  it("帯は2行に分かれ、マージした1行にはしない", () => {
    expect(bandTexts.map((t) => t.content)).toEqual(["問四", "（２）"]);
  });
  it("2行ぶんの高さが帯に確保される(文字が帯からはみ出さない)", () => {
    // 帯 rect = 上枠line + 2*label + 底線line = 1 + 10 + 1 = 12
    expect(band.h).toBe(2 * S.line + 2 * S.label);
    expect(bandTexts[0].y).toBe(band.y + S.line);
    expect(bandTexts[1].y).toBe(band.y + S.line + S.label);
    // 本体(マス)は帯底線の下から始まる
    const body = L.regions.find((r) => r.blockId === "c2")!.rects[1];
    expect(body.y).toBe(band.y + band.h - S.line);
  });
  it("帯が2行になったぶん容量が減り、19+2 の2列に割れる", () => {
    const rects = L.regions.find((r) => r.blockId === "c2")!.rects;
    const cells = rects.slice(1).map((r) => (r.h - 2 * S.line) / S.cell);
    expect(cells).toEqual([19, 2]);
  });
});

describe("配点の数字(showPoints)", () => {
  // 問一(親)配下に ①3点 / ②未設定。作文は列をまたぐ(ラベルは群の上に1つ)。
  const pointsDoc: EditorDoc = {
    version: 1, title: "P",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "p", label: "問一", children: [
        { id: "c1", label: "①", children: [],
          block: { ...defaultBlock(), type: "choice", count: 1, kanten: "knowledge", points: 3 } },
        { id: "c2", label: "②", children: [],
          block: { ...defaultBlock(), type: "choice", count: 1, kanten: "knowledge", points: null } },
      ] },
      { id: "w", label: "問二", children: [],
        block: { ...defaultBlock(), type: "cells", n: 40, kanten: "thinking", points: 10 } },
    ]}],
  };
  const on = layoutSheet(pointsDoc, { ...config, showPoints: true }, S);
  const off = layoutSheet(pointsDoc, config, S);
  const pointsOf = (l: typeof on) => l.texts.filter((t) => t.kind === "points");

  it("配点は ① のラベルセルに出て、親の 問一 のラベルには出ない", () => {
    const p3 = pointsOf(on).find((t) => t.content === "3")!;
    expect(p3).toBeTruthy();
    // 「①」ラベルのセルに重なる(祖先ラベル「問一」のセルではない)。右端の罫線に
    // くっつかないよう、右側だけわずかに内側へ寄せる。
    const own = on.texts.find((t) => t.kind === "label" && t.content === "①")!;
    const ancestor = on.texts.find((t) => t.kind === "label" && t.content === "問一")!;
    expect(p3.y).toBe(own.y);
    expect(p3.h).toBe(own.h);
    expect(p3.x).toBeGreaterThan(own.x);              // 右端から少し内側
    expect(p3.x + p3.w).toBe(own.x + own.w);          // 左端はセルの内寸左端のまま
    expect(p3.align).toBe("end");                      // 右寄せ
    expect(p3.y).not.toBe(ancestor.y);
  });
  it("またぎのブロックは群ラベルに 1 つだけ出る", () => {
    const spanRects = on.regions.find((r) => r.blockId === "w")!.rects;
    expect(spanRects.length).toBeGreaterThan(2); // またぎになっている
    expect(pointsOf(on).filter((t) => t.content === "10")).toHaveLength(1);
  });
  it("配点が未設定のブロックには何も出ない", () => {
    // 出るのは ①(3) と 問二(10) の 2 つだけ。② は未設定なので出ない。
    expect(pointsOf(on).map((t) => t.content).sort()).toEqual(["10", "3"]);
  });
  it("オフなら配点は 1 つも出ない(他の描画は変わらない)", () => {
    expect(pointsOf(off)).toHaveLength(0);
    expect(off.segments).toEqual(on.segments);
  });
});

describe("layoutSheet 不変条件(case01)", () => {
  const doc = importExtraction(case01 as unknown as ExtractionResult);
  const L = layoutSheet(doc, config, S);
  it("全座標・全長さが整数", () => {
    for (const s of L.segments) {
      for (const v of [s.x, s.y, s.len]) expect(Number.isInteger(v)).toBe(true);
    }
  });
  it("同一の線分が2本存在しない(所有者は1つ)", () => {
    const keys = L.segments.map((s) => `${s.kind}:${s.x}:${s.y}:${s.len}:${s.style}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
  // --- F7 不変条件: 正規化後の端点整合(欠陥①②の再発防止ピン) ---
  it("全 solid h の各端点は、交差する solid v の外縁と一致する(不足も過剰もない)", () => {
    const solidV = L.segments.filter((s) => s.kind === "v" && s.style === "solid");
    const solidH = L.segments.filter((s) => s.kind === "h" && s.style === "solid");
    const bad: string[] = [];
    for (const h of solidH) {
      const crossers = solidV.filter((v) => v.y <= h.y && v.y + v.len >= h.y);
      const rE = h.x;
      const lE = h.x + h.len;
      // 右端近傍(±line)に交差 v があるなら、その右外縁(v.x)にちょうど一致すること。
      const rNear = crossers.filter((v) => Math.abs(v.x - rE) <= S.line);
      if (rNear.length && !rNear.some((v) => v.x === rE)) bad.push(`右端 x=${rE} y=${h.y}`);
      // 左端近傍(±line)に交差 v があるなら、その左外縁(v.x+line)にちょうど一致すること。
      const lNear = crossers.filter((v) => Math.abs(v.x + S.line - lE) <= S.line);
      if (lNear.length && !lNear.some((v) => v.x + S.line === lE)) bad.push(`左端 x=${lE} y=${h.y}`);
    }
    expect(bad, `v 外縁に一致しない h 端点:\n${bad.join("\n")}`).toEqual([]);
  });
  // --- F7 不変条件: 網掛けが線に接する(欠陥④の再発防止ピン) ---
  it("全ラベル/観点 shade 矩形の左右辺が solid v 線に接する(はみ出しなし)", () => {
    const solidV = L.segments.filter((s) => s.kind === "v" && s.style === "solid");
    const bad: string[] = [];
    for (const r of L.shades) {
      // shade 右辺 r.x の外側 line(右 v の右外縁=r.x-line)に、y 区間を覆う solid v がある。
      const rV = solidV.some((v) => v.x === r.x - S.line && v.y <= r.y && v.y + v.len >= r.y + r.h);
      // shade 左辺 r.x+r.w(左 v の右外縁=左 v.x)に、y 区間を覆う solid v がある。
      const lV = solidV.some((v) => v.x === r.x + r.w && v.y <= r.y && v.y + v.len >= r.y + r.h);
      if (!rV || !lV) bad.push(`shade x=${r.x} y=${r.y} w=${r.w} h=${r.h} (rV=${rV} lV=${lV})`);
    }
    expect(bad, `線に接していない shade:\n${bad.join("\n")}`).toEqual([]);
  });
  it("全リーフブロックに HitRegion がある", () => {
    const leafIds: string[] = [];
    const walk = (qs: QNode[]) => qs.forEach((q) => { if (q.block) leafIds.push(q.id); walk(q.children); });
    doc.sections.forEach((s) => walk(s.questions));
    expect(new Set(L.regions.map((r) => r.blockId))).toEqual(new Set(leafIds));
  });
  it("スナップショット(全線分リスト)", () => {
    // id はランダムのため座標系のみを固定化して比較する
    const stable = {
      segments: L.segments, shades: L.shades, meta: L.meta,
      texts: L.texts.map(({ blockId, ...t }) => t),
    };
    expect(stable).toMatchSnapshot();
  });
});

describe("自由枠の枠幅(widthFactor)", () => {
  const wideDoc: EditorDoc = {
    version: 1, title: "W",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "qw", label: "問一", children: [],
        block: { ...defaultBlock(), type: "box", n: 4, widthFactor: 2 } },
      { id: "qn", label: "問二", children: [],
        block: { ...defaultBlock(), n: 3 } },
    ]}],
  };
  const L = layoutSheet(wideDoc, config, S);
  const wide = L.regions.find((r) => r.blockId === "qw")!.rects[0];
  const normal = L.regions.find((r) => r.blockId === "qn")!.rects[0];

  it("2倍幅の自由枠の列はマス2つぶんの幅になり、通常列は従来どおり", () => {
    expect(wide.w).toBe(2 * S.cell + 2 * S.line);
    expect(normal.w).toBe(S.cell + 2 * S.line);
  });
  it("広い列の左に通常列が隙間なく続く(継ぎ目の縦線を共有)", () => {
    expect(normal.x).toBe(wide.x + wide.w - S.line);
  });
  it("広い列の縦線は左右とも列高ぶん引かれ、横線は列幅いっぱいまで届く", () => {
    const vs = L.segments.filter((g) => g.kind === "v" && g.style === "solid");
    expect(vs.some((g) => g.x === wide.x)).toBe(true);
    expect(vs.some((g) => g.x === wide.x + wide.w - S.line)).toBe(true);
    // 上枠・ラベル下線は隣の列と y が揃って 1 本に畳まれるので、高さの違う底線で見る。
    const bottom = L.segments.find((g) => g.kind === "h" && g.y === wide.y + wide.h && g.x === wide.x)!;
    expect(bottom.x + bottom.len).toBe(wide.x + wide.w);
  });
});

describe("自由枠の小さい印字は 0.5 マス送りで詰める", () => {
  const mk = (printSize: "s" | "m"): EditorDoc => ({
    version: 1, title: "P",
    sections: [{ id: "s1", label: "一", questions: [
      { id: "qp", label: "問一", children: [],
        block: { ...defaultBlock(), type: "box", n: 4, prefix: "例", suffix: "こと。", printSize } },
    ]}],
  });
  const Ls = layoutSheet(mk("s"), config, S);
  const Lm = layoutSheet(mk("m"), config, S);
  const half = S.cell / 2;

  it("印字テキストの高さと送りが 0.5 マスになる", () => {
    const printed = Ls.texts.filter((t) => t.kind === "printed").sort((a, b) => a.y - b.y);
    expect(printed.map((t) => t.content).join("")).toBe("例こと。");
    expect(printed.every((t) => t.h === half)).toBe(true);
    // suffix の 3 文字は連続して 0.5 マス刻み
    expect(printed[2].y - printed[1].y).toBe(half);
    expect(printed[3].y - printed[2].y).toBe(half);
    // prefix(0.5) のあとに生徒マス 4 つ(4 マス)が続き、その下に suffix
    expect(printed[1].y - printed[0].y).toBe(half + 4 * S.cell);
  });
  it("枠の高さは印字ぶんが半分になる(中より 2 マス低い)", () => {
    const hs = Ls.regions.find((r) => r.blockId === "qp")!.rects[0].h;
    const hm = Lm.regions.find((r) => r.blockId === "qp")!.rects[0].h;
    expect(hm - hs).toBe(4 * half);
  });
});
