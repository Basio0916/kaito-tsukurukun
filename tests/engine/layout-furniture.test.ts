import { describe, it, expect } from "vitest";
import { layoutSheet } from "../../src/engine/layout";
import { importExtraction } from "../../src/model/importExtraction";
import { defaultNameText } from "../../src/model/normalize";
import { defaultBlock } from "../../src/model/types";
import type { EditorDoc, LayoutConfig } from "../../src/model/types";
import type { ExtractionResult } from "../../src/model/schema";
import case01 from "../../eval/case01/extraction.json";

const S = { cell: 10, furniture: 10, line: 1, label: 5, sectionGap: 10, rubricH: 7, titleW: 12, nameW: 16 };
const cfg = (rubric: boolean): LayoutConfig => ({
  paperSize: "B4" as const, cellSizeMm: 10, showRubricBoxes: rubric,
  rubricCategories: ["知・技", "思・表"],
});
const doc = importExtraction(case01 as unknown as ExtractionResult);

describe("周辺部", () => {
  const L = layoutSheet(doc, cfg(true), S);
  it("タイトル・氏名欄・計・観点ラベルが所定数出る", () => {
    const kinds = L.texts.map((t) => t.kind);
    expect(kinds.filter((k) => k === "title").length).toBe(1);
    // 氏名欄はフリーテキスト 1 本(項目ごとに分けない)
    expect(kinds.filter((k) => k === "nameBox").length).toBe(1);
    expect(kinds.filter((k) => k === "total").length).toBe(1);
    expect(kinds.filter((k) => k === "rubricLabel").length).toBe(2);
  });
  it("大問ヘッダが section 数ぶん出る", () => {
    expect(L.texts.filter((t) => t.kind === "sectionHead").length).toBe(doc.sections.length);
  });
  it("観点表の行の y は全 section で揃う", () => {
    // 観点表の横線(2行分+共有下線=3水準)の y 値の種類は3つ以下。
    // 観点表は紙面下端アンカーなので、その上端(sheetH - 2*rubricH - line)から下を見る。
    const rubricY = L.meta.sheetH - 2 * S.rubricH - S.line;
    const rubricH = L.segments.filter((s) => s.kind === "h" && s.y >= rubricY);
    const ys = new Set(rubricH.map((s) => s.y));
    expect(ys.size).toBeLessThanOrEqual(3);
  });
  it("観点欄オフなら観点系の出力が消え、Hが増える", () => {
    const off = layoutSheet(doc, cfg(false), S);
    expect(off.texts.filter((t) => t.kind === "rubricLabel").length).toBe(0);
    expect(off.meta.H).toBeGreaterThan(L.meta.H);
    // 計ボックスは観点欄オフでも残る(1個)
    expect(off.texts.filter((t) => t.kind === "total").length).toBe(1);
    // オフ時は計ボックスの底辺をタイトル列域下端(contentH)に合わせる。
    // contentH = sectionHeadH + line + H*cell(= 解答列域の実インク下端)。
    const sectionHeadH = 2 * S.line + S.label;
    const contentH = sectionHeadH + S.line + off.meta.H * S.cell;
    const totH = Math.round(S.cell * 1.8);
    // 底枠 h 線(計ボックス下辺): y = totY + totH - line = contentH に一致する。
    const total = off.texts.find((t) => t.kind === "total")!;
    const totY = total.y - S.line; // 「計」ラベルは totY + line に置かれる
    expect(totY + totH - S.line).toBe(contentH);
  });
  it("線分の重複なし(周辺部込みで再確認)", () => {
    const keys = L.segments.map((s) => `${s.kind}:${s.x}:${s.y}:${s.len}:${s.style}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("氏名欄のフリーテキスト", () => {
  // 1 文字の高さ = nameW × 0.38 × 行送り 1.4。既定 nameW=16 なら 9。
  const charH = Math.round(S.nameW * 0.38 * 1.4);
  const topPad = Math.round(charH * 0.5); // 上枠との間の余白(半角 1 文字ぶん)
  const nameDoc = (nameText: string): EditorDoc => ({ ...doc, nameText });

  it("文字列がそのまま 1 本の縦書きテキストとして出る", () => {
    const L = layoutSheet(nameDoc("教室名　　コース　　氏名　　"), cfg(true), S);
    const boxes = L.texts.filter((t) => t.kind === "nameBox");
    expect(boxes).toHaveLength(1);
    expect(boxes[0].content).toBe("教室名　　コース　　氏名　　");
    expect(boxes[0].vertical).toBe(true);
  });

  it("スペースが記入スペースとして空く(枠の高さが文字数どおりに伸びる)", () => {
    const short = layoutSheet(nameDoc("氏名"), cfg(true), S);
    const long = layoutSheet(nameDoc("氏名　　　　　　　　"), cfg(true), S); // +8 マス
    // 枠の高さ = 上枠 + 上余白 + 文字数 * 1 文字の高さ + 底線
    const frameH = (l: typeof short) => {
      const box = l.texts.find((t) => t.kind === "nameBox")!;
      return box.y + box.h + S.line;
    };
    expect(frameH(short)).toBe(2 * S.line + topPad + 2 * charH);
    expect(frameH(long) - frameH(short)).toBe(8 * charH);
  });

  it("先頭の文字は上枠から半角 1 文字ぶん空ける", () => {
    const L = layoutSheet(nameDoc(defaultNameText()), cfg(true), S);
    expect(L.texts.find((t) => t.kind === "nameBox")!.y).toBe(S.line + topPad);
  });

  it("項目間の区切り線は引かない(枠は上下 h 2 本・左右 v 2 本だけ)", () => {
    const L = layoutSheet(nameDoc(defaultNameText()), cfg(true), S);
    const box = L.texts.find((t) => t.kind === "nameBox")!;
    const top = box.y - S.line;      // 上枠の y
    const bottom = box.y + box.h;    // 底線の y
    // 枠の内側(上枠と底線の間)を横切る h 線は 1 本も無い。
    const inside = L.segments.filter(
      (s) => s.kind === "h" && s.y > top && s.y < bottom &&
        s.x < S.titleW + S.nameW && s.x + s.len > S.titleW,
    );
    expect(inside).toHaveLength(0);
  });

  it("長すぎる氏名欄は文字も枠も列域下端でクリップする", () => {
    const L = layoutSheet(nameDoc("あ".repeat(200)), cfg(true), S);
    const box = L.texts.find((t) => t.kind === "nameBox")!;
    const contentH = 2 * S.line + S.label + S.line + L.meta.H * S.cell;
    expect(box.y + box.h + S.line).toBeLessThanOrEqual(contentH);
  });

  it("氏名欄を変えても、氏名欄の帯の外の座標は変わらない", () => {
    const a = layoutSheet(nameDoc(defaultNameText()), cfg(true), S);
    const b = layoutSheet(nameDoc("教室名　　コース　　氏名　　　　"), cfg(true), S);
    // 氏名欄の帯(x が [titleW, titleW+nameW])に掛かる線分だけを除いて比較する。
    const outside = (l: typeof a) =>
      l.segments
        .filter((s) => !(s.x < S.titleW + S.nameW && s.x + (s.kind === "h" ? s.len : S.line) > S.titleW))
        .map((s) => `${s.kind}:${s.x}:${s.y}:${s.len}:${s.style}`)
        .sort();
    expect(outside(b)).toEqual(outside(a));
  });

  it("氏名欄が空なら枠ごと出さない", () => {
    const L = layoutSheet(nameDoc(""), cfg(true), S);
    expect(L.texts.filter((t) => t.kind === "nameBox")).toHaveLength(0);
  });
});

describe("タイトル・氏名欄の文字サイズ", () => {
  const sized = (titleSize: "s" | "m" | "l", nameSize: "s" | "m" | "l") =>
    layoutSheet({ ...doc, nameText: defaultNameText() }, { ...cfg(true), titleSize, nameSize }, S);
  const base = sized("m", "m");

  // 右帯の幅 = 最右 unit の右辺(= titleW + nameW)。
  const bandW = (l: ReturnType<typeof sized>) =>
    Math.min(...l.regions.flatMap((r) => r.rects.map((x) => x.x)));
  // 紙面に収まる列数 = (紙の内側幅 − 右帯の幅) / 1 列ぶんの幅。
  const capacity = (l: ReturnType<typeof sized>) =>
    Math.floor((l.meta.sheetW - bandW(l)) / (S.cell + S.line));

  it("大にすると帯が広がり、収まる列数が減る", () => {
    const big = sized("l", "l");
    expect(big.texts.find((t) => t.kind === "title")!.w).toBe(Math.round(S.titleW * 1.25));
    expect(capacity(big)).toBeLessThan(capacity(base));
    // 内容の列数(= 必要な列数)は変わらないので、はみ出しが増える
    expect(big.meta.totalColumns).toBe(base.meta.totalColumns);
    expect(big.meta.overflow.byUnits).toBeGreaterThan(base.meta.overflow.byUnits);
    // マス寸・列高は変わらない(実寸固定・容量可変)
    expect(big.meta.H).toBe(base.meta.H);
  });

  it("小にすると帯が狭まり、収まる列数は減らない", () => {
    const small = sized("s", "s");
    expect(small.texts.find((t) => t.kind === "title")!.w).toBe(Math.round(S.titleW * 0.8));
    expect(bandW(small)).toBeLessThan(bandW(base));
    expect(capacity(small)).toBeGreaterThanOrEqual(capacity(base));
  });

  it("小・小でも「計」ボックスが解答欄に食い込まない(帯の幅で頭打ち)", () => {
    const small = sized("s", "s");
    const band = bandW(small); // = titleW + nameW
    // 既定(2.4c = 24)より帯(0.8*12 + 0.8*16 = 23)が狭いので、箱は帯の幅に収まる
    expect(band).toBeLessThan(Math.round(S.cell * 2.4));
    // 「計」ボックスの上枠 h 線(底線は観点表の上線と同じ y なので正規化で繋がる)
    const total = small.texts.find((t) => t.kind === "total")!;
    const totY = total.y - S.line;
    const top = small.segments.find((s) => s.kind === "h" && s.x === 0 && s.y === totY)!;
    expect(top).toBeTruthy();
    expect(top.len).toBeLessThanOrEqual(band);
    // 中(既定)では従来どおり 2.4c のまま
    expect(base.segments.find((s) => s.kind === "h" && s.x === 0 &&
      s.y === base.texts.find((t) => t.kind === "total")!.y - S.line)!.len)
      .toBe(Math.round(S.cell * 2.4));
  });

  it("既定値(中)では帯幅は Scale のまま", () => {
    expect(base.texts.find((t) => t.kind === "title")!.w).toBe(S.titleW);
    expect(base.texts.find((t) => t.kind === "nameBox")!.w).toBe(S.nameW - 2 * S.line);
  });
});

// 大問一: 知 10 点 + 思 7 点、大問二: 思 12 点のみ、大問三: 配点なし。
const bandDoc: EditorDoc = {
  version: 1, title: "T", nameText: defaultNameText(),
  sections: [
    { id: "s1", label: "一", questions: [
      { id: "a", label: "問一", children: [],
        block: { ...defaultBlock(), type: "choice", count: 1, kanten: "knowledge", points: 10 } },
      { id: "b", label: "問二", children: [],
        block: { ...defaultBlock(), type: "choice", count: 1, kanten: "thinking", points: 7 } },
    ] },
    { id: "s2", label: "二", questions: [
      { id: "c", label: "問一", children: [],
        block: { ...defaultBlock(), type: "choice", count: 1, kanten: "thinking", points: 12 } },
    ] },
    { id: "s3", label: "三", questions: [
      { id: "d", label: "問一", children: [],
        block: { ...defaultBlock(), type: "choice", count: 1, kanten: "knowledge", points: null } },
    ] },
  ],
};

describe("下帯の大問ごとモード", () => {
  const L = layoutSheet(bandDoc, { ...cfg(true), rubricBandMode: "sections" }, S);
  const cols = layoutSheet(bandDoc, cfg(true), S);
  const dens = L.texts.filter((t) => t.kind === "rubricDenominator");
  // 各大問の右辺は、その大問の最初のブロックの HitRegion から取れる。
  const xOf = (blockId: string) => L.regions.find((r) => r.blockId === blockId)!.rects[0].x;
  // 観点表の上端 = 解答列域の下端より下にある h 線の最小 y。
  const contentH = 2 * S.line + S.label + S.line + L.meta.H * S.cell;
  const rubricTop = Math.min(
    ...L.segments.filter((s) => s.kind === "h" && s.y >= contentH).map((s) => s.y),
  );

  it("大問にある観点の行だけマスを出す(無い観点の行は出さない)", () => {
    const rowOf = (y: number) => Math.round((y - rubricTop) / S.rubricH);
    // 大問一: 知(row0)と思(row1)の 2 行、大問二: 思(row1)だけ
    expect(dens.filter((t) => t.x >= xOf("a") && t.x < xOf("c")).map((t) => rowOf(t.y)).sort())
      .toEqual([0, 1]);
    expect(dens.filter((t) => t.x >= xOf("c") && t.x < xOf("d")).map((t) => rowOf(t.y)))
      .toEqual([1]);
  });

  it("分母はその大問・その観点の配点合計", () => {
    expect(dens.map((t) => t.content).sort()).toEqual(["/10", "/12", "/7"]);
  });

  it("配点が 1 つも入っていない大問の分母は空欄(マスは出る)", () => {
    // 大問三は分母テキストを持たない
    expect(dens.filter((t) => t.x >= xOf("d"))).toHaveLength(0);
    // マス自体は出る(大問三の幅に閉じた矩形の上辺が存在する)
    expect(L.segments.some((s) => s.kind === "h" && s.y === rubricTop && s.x === xOf("d"))).toBe(true);
  });

  it("大問ごとモードでも氏名欄の下の観点ラベルを出す(どの行がどの観点か分かる)", () => {
    expect(L.texts.filter((t) => t.kind === "rubricLabel")).toHaveLength(2);
    expect(cols.texts.filter((t) => t.kind === "rubricLabel")).toHaveLength(2);
  });

  it("マスは大問の幅いっぱいではなく、左端の 2 列分(1 列しか無ければ 1 列分)", () => {
    const colW = 2 * S.line + S.cell;
    const twoColW = colW + S.line + S.cell;
    // 大問一は改行で 2 列、大問二は 1 列。
    const wide: EditorDoc = {
      version: 1, title: "T", nameText: defaultNameText(),
      sections: [
        { id: "s1", label: "一", questions: [
          { id: "a", label: "問一", children: [],
            block: { ...defaultBlock(), type: "choice", count: 1, kanten: "knowledge", points: 5 } },
          { id: "br", label: "改行", children: [], block: { ...defaultBlock(), type: "break" } },
          { id: "b", label: "問二", children: [],
            block: { ...defaultBlock(), type: "choice", count: 1, kanten: "knowledge", points: 5 } },
        ] },
        { id: "s2", label: "二", questions: [
          { id: "c", label: "問一", children: [],
            block: { ...defaultBlock(), type: "choice", count: 1, kanten: "knowledge", points: 5 } },
        ] },
      ],
    };
    const W = layoutSheet(wide, { ...cfg(true), rubricBandMode: "sections" }, S);
    const contentH2 = 2 * S.line + S.label + S.line + W.meta.H * S.cell;
    const top = Math.min(
      ...W.segments.filter((s) => s.kind === "h" && s.y >= contentH2).map((s) => s.y),
    );
    // 各大問の左端(= その大問で一番大きい x + w)に右辺を合わせたマスの幅を見る
    const leftOf = (ids: string[]) =>
      Math.max(...ids.map((id) => {
        const r = W.regions.find((x) => x.blockId === id)!.rects[0];
        return r.x + r.w;
      }));
    const widthAt = (left: number) =>
      W.segments.find((s) => s.kind === "h" && s.y === top && s.x + s.len === left)!.len;

    expect(widthAt(leftOf(["a", "b"]))).toBe(twoColW); // 2 列ある大問 → 2 列分
    expect(widthAt(leftOf(["c"]))).toBe(colW);         // 1 列だけの大問 → 1 列分
  });

  it("線分の重複なし(束ねたマスでも所有者は 1 つ)", () => {
    const keys = L.segments.map((s) => `${s.kind}:${s.x}:${s.y}:${s.len}:${s.style}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("計の分母と観点別合計欄", () => {
  it("配点が 1 つでも入っていれば「計」に分母が出る", () => {
    const L = layoutSheet(bandDoc, cfg(true), S);
    const dens = L.texts.filter((t) => t.kind === "denominator");
    expect(dens.map((t) => t.content)).toEqual(["/29"]); // 10 + 7 + 12
  });

  it("配点がすべて未入力なら「計」は空のまま", () => {
    const L = layoutSheet(doc, cfg(true), S); // case01 は配点未入力
    expect(L.texts.filter((t) => t.kind === "denominator")).toHaveLength(0);
    expect(L.texts.filter((t) => t.kind === "total")).toHaveLength(1);
  });

  it("観点別合計欄は「計」の上に観点数ぶん縦に積まれ、観点ごとの合計を分母にする", () => {
    const L = layoutSheet(bandDoc, { ...cfg(true), showKantenTotals: true }, S);
    const labels = L.texts.filter((t) => t.kind === "kantenTotal").sort((a, b) => a.y - b.y);
    expect(labels.map((t) => t.content)).toEqual(["知・技", "思・表"]);
    // 「計」より上に積まれる
    const total = L.texts.find((t) => t.kind === "total")!;
    expect(labels[labels.length - 1].y).toBeLessThan(total.y);
    // 分母は 計(/29)+ 観点別(知 /10・思 /19)の 3 つ
    const dens = L.texts.filter((t) => t.kind === "denominator").sort((a, b) => a.y - b.y);
    expect(dens.map((t) => t.content)).toEqual(["/10", "/19", "/29"]);
  });

  it("配点が 1 つも無い観点の合計欄は分母が空欄(欄自体は出る)", () => {
    // 思・表 だけに配点がある紙面
    const onlyThinking: EditorDoc = {
      version: 1, title: "T", nameText: defaultNameText(),
      sections: [{ id: "s1", label: "一", questions: [
        { id: "a", label: "問一", children: [],
          block: { ...defaultBlock(), type: "choice", count: 1, kanten: "thinking", points: 8 } },
        { id: "b", label: "問二", children: [],
          block: { ...defaultBlock(), type: "choice", count: 1, kanten: "knowledge", points: null } },
      ] }],
    };
    const L = layoutSheet(onlyThinking, { ...cfg(true), showKantenTotals: true }, S);
    expect(L.texts.filter((t) => t.kind === "kantenTotal")).toHaveLength(2);
    // 計(/8)と 思・表(/8)だけ。知・技 は空欄。
    expect(L.texts.filter((t) => t.kind === "denominator").map((t) => t.content)).toEqual(["/8", "/8"]);
  });

  it("観点別合計欄を出すとタイトルの高さがそのぶん縮む", () => {
    const on = layoutSheet(bandDoc, { ...cfg(true), showKantenTotals: true }, S);
    const off = layoutSheet(bandDoc, cfg(true), S);
    expect(on.texts.find((t) => t.kind === "title")!.h)
      .toBeLessThan(off.texts.find((t) => t.kind === "title")!.h);
  });

  it("観点別合計欄でも線分の重複はない(縦に積んだ箱の境界は 1 本)", () => {
    const L = layoutSheet(bandDoc, { ...cfg(true), showKantenTotals: true }, S);
    const keys = L.segments.map((s) => `${s.kind}:${s.x}:${s.y}:${s.len}:${s.style}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
