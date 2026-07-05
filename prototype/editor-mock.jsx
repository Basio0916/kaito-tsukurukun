import { useState, useMemo } from "react";

// ---------- 定数 ----------
const PAPERS = { A4: { w: 297, h: 210 }, B4: { w: 364, h: 257 }, A3: { w: 420, h: 297 } };
const MM = 2.0;
const TYPES = {
  choice: "記号", kanji: "漢字(自由枠)", term: "語句",
  extraction: "マス目(抜き出し)", description: "マス目(記述)",
  endpoints: "端点(始〜終)", composition: "作文(原稿用紙)",
};
let _id = 100;
const nid = () => `q${_id++}`;
const B = 1.5; // 罫線幅(px)

// ---------- データモデル(親子構造) ----------
// Q = { id, label, children?: Q[], block?: {type,n,suffix,count,colLen,low} }
const q = (label, block) => ({ id: nid(), label, children: [], block });
const parent = (label, children) => ({ id: nid(), label, children });

const INITIAL = () => [
  { label: "一", questions: [
    parent("問一", [
      q("①", { type: "kanji", n: 4, suffix: "", count: 1 }),
      q("②", { type: "kanji", n: 4, suffix: "", count: 1 }),
    ]),
    q("問二", { type: "choice", n: 0, suffix: "", count: 1 }),
  ]},
];

const AI_RESULT = () => [
  { label: "一", questions: [
    parent("問一", "①②③④⑤⑥".split("").map((c) => q(c, { type: "kanji", n: 4, suffix: "", count: 1 }))),
  ]},
  { label: "二", questions: [
    q("問一", { type: "choice", n: 0, suffix: "", count: 3 }),
    parent("問二", [
      q("①", { type: "term", n: 4, suffix: "", count: 1 }),
      q("②", { type: "term", n: 4, suffix: "", count: 1 }),
    ]),
    q("問三", { type: "choice", n: 0, suffix: "", count: 6 }),
  ]},
  { label: "三", questions: [
    q("問一", { type: "endpoints", nStart: 5, nEnd: 3, suffix: "", count: 1, kanten: "thinking" }),
    parent("問二", [
      q("(1)", { type: "extraction", n: 13, suffix: "", count: 1, low: true, kanten: "thinking" }),
      q("(2)", { type: "extraction", n: 8, suffix: "", count: 1 }),
    ]),
    q("問三", { type: "description", n: 22, suffix: "べからず。", count: 1, kanten: "thinking" }),
  ]},
  { label: "四", questions: [
    q("問一", { type: "choice", n: 0, suffix: "", count: 7 }),
    q("問二", { type: "description", n: 20, suffix: "から。", count: 1, low: true, kanten: "thinking" }),
    q("問三", { type: "description", n: 50, suffix: "", count: 1, kanten: "thinking" }),
  ]},
  { label: "五", questions: [
    q("問一", { type: "term", n: 6, suffix: "", count: 1 }),
    q("問二", { type: "composition", n: 100, colLen: 20, suffix: "", count: 1, kanten: "thinking" }),
  ]},
];

// ---------- ツリー操作 ----------
const mapQ = (qs, fn) => qs.map((x) => fn({ ...x, children: mapQ(x.children || [], fn) }));
const filterQ = (qs, pred) => qs.filter(pred).map((x) => ({ ...x, children: filterQ(x.children || [], pred) }));
const findQ = (qs, id) => {
  for (const x of qs) {
    if (x.id === id) return x;
    const f = findQ(x.children || [], id);
    if (f) return f;
  }
  return null;
};

// 親子ツリー → 末端リーフ列。各リーフに祖先ラベル(ancestors)とグループ開始フラグを付与。
// 祖先ラベルの表示可否はパッキング時に決まる(グループ先頭 or 列の先頭で再掲)
function flattenLeaves(questions) {
  const out = [];
  const walk = (node, ancestors, isFirst) => {
    if (node.children && node.children.length) {
      node.children.forEach((c, i) => walk(c, [...ancestors, node.label], isFirst && i === 0));
    } else if (node.block) {
      out.push({ q: node, ancestors, isGroupStart: isFirst });
    }
  };
  questions.forEach((n) => walk(n, [], true));
  return out;
}

// ---------- パッキング ----------
function blockCells(b) {
  if (b.type === "choice") return b.count;
  if (b.type === "kanji") return b.n || 4;
  if (b.type === "endpoints") return (b.nStart ?? b.n ?? 3) + (b.nEnd ?? b.n ?? 3) + 2;
  return (b.n || 0) + (b.suffix || "").length;
}
// units: {kind:"col", pieces:[leaf]} | {kind:"span", leaf, chunks:[n,...]}
function packSection(questions, H) {
  const leaves = flattenLeaves(questions);
  const units = [];
  let cur = [], used = 0;
  const flush = () => { if (cur.length) { units.push({ kind: "col", pieces: cur }); cur = []; used = 0; } };
  for (const leaf of leaves) {
    const b = leaf.q.block;
    const cells = blockCells(b);
    const anc = leaf.ancestors;
    const isComp = b.type === "composition";
    // まず現在列に置く前提で表示ラベルを決める:
    // 列の先頭なら祖先を再掲、途中ならグループ開始時のみ祖先を表示
    let pre = used === 0 ? anc : (leaf.isGroupStart ? anc : []);
    let total = pre.length + 1 + cells;
    if (!isComp && total <= H - used) {
      cur.push({ q: leaf.q, pre });
      used += total;
    } else {
      // 新しい列の先頭に送る → 祖先ラベルを必ず再掲
      pre = anc;
      total = pre.length + 1 + cells;
      if (!isComp && total <= H) {
        flush();
        cur.push({ q: leaf.q, pre });
        used = total;
      } else {
        flush();
        const labels = pre.length + 1;
        const chunkSize = isComp ? Math.min(b.colLen || 20, H - labels) : H - labels;
        const chunks = [];
        let remain = cells;
        while (remain > 0) { const t = Math.min(chunkSize, remain); chunks.push(t); remain -= t; }
        units.push({ kind: "span", leaf: { q: leaf.q, pre }, chunks });
      }
    }
  }
  flush();
  return units;
}
// 幅計算(px): 通常列 = cell+2B。またぎ = (cell+2B) + (n-1)*(cell+B)
const colW = (cell) => cell + 2 * B;
const spanW = (cell, n) => colW(cell) + (n - 1) * (cell + B);
const unitW = (u, cell) => (u.kind === "col" ? colW(cell) : spanW(cell, u.chunks.length));

// ---------- セル描画 ----------
const cellStyle = (cell, last, dashed = true) => ({
  width: cell, height: cell,
  borderBottom: last ? "none" : dashed ? "1px dashed #999" : "none",
  display: "flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box",
});
const labelStyle = (cell) => ({
  height: Math.round(cell * 0.62), fontSize: Math.max(9, cell * 0.42), background: "#fff",
  borderBottom: "1px solid #1f1d1a", display: "flex", alignItems: "center",
  justifyContent: "center", boxSizing: "border-box", fontFamily: "serif",
});

function CellRun({ b, cells, cell, isLastChunk }) {
  const suffix = b.suffix || "";
  const items = [];
  if (b.type === "kanji") {
    items.push(<div key="free" style={{ width: cell, height: cell * cells }} />);
  } else if (b.type === "endpoints") {
    const ns = b.nStart ?? b.n ?? 3;
    const ne = b.nEnd ?? b.n ?? 3;
    items.push(<div key="s" style={{ ...labelStyle(cell), width: cell, fontSize: cell * 0.38 }}>始</div>);
    for (let i = 0; i < ns; i++) items.push(<div key={"a" + i} style={cellStyle(cell, i === ns - 1)} />);
    items.push(<div key="e" style={{ ...labelStyle(cell), width: cell, fontSize: cell * 0.38, borderTop: "1px solid #1f1d1a" }}>終</div>);
    for (let i = 0; i < ne; i++) items.push(<div key={"b" + i} style={cellStyle(cell, i === ne - 1)} />);
  } else {
    const printedFrom = isLastChunk ? cells - suffix.length : cells + 1;
    for (let i = 0; i < cells; i++) {
      const ch = i >= printedFrom ? suffix[i - printedFrom] : "";
      items.push(
        <div key={i} style={cellStyle(cell, i === cells - 1)}>
          {ch && <span style={{ fontSize: cell * 0.55, fontFamily: "serif" }}>{ch}</span>}
        </div>
      );
    }
  }
  return <>{items}</>;
}

// 観点表のマス: 本文と同じ線分描画方式(縦線 k=0..n を座標指定、横線は上下)
// 2行目は上線を描かず、1行目の下線を共有する(重ね塗りなし)
function RubricCells({ unit, cell, drawTop, shaded }) {
  const n = unit.kind === "col" ? 1 : unit.chunks.length;
  const wU = unitW(unit, cell);
  const h = Math.round(cell * 0.7);
  const ink = "#1f1d1a";
  return (
    <div style={{ position: "relative", width: wU, height: h }}>
      {/* 網掛け(セルの中面)。線より先に描き、線は上に載る */}
      {shaded && Array.from({ length: n }, (_, k) => (
        <div key={"s" + k} style={{ position: "absolute", top: 0, right: k * (cell + B) + B, width: cell, height: h, background: "#d0d0d0" }} />
      ))}
      {drawTop && <div style={{ position: "absolute", top: 0, right: 0, width: wU, height: B, background: ink }} />}
      <div style={{ position: "absolute", top: h - B, right: 0, width: wU, height: B, background: ink }} />
      {Array.from({ length: n + 1 }, (_, k) => (
        <div key={k} style={{ position: "absolute", top: 0, right: k * (cell + B), width: B, height: h, background: ink }} />
      ))}
    </div>
  );
}

// 列の観点(先頭設問の観点で代表。混在列の扱いはPhase 0で要確認)
function unitKanten(u) {
  const b = u.kind === "col" ? u.pieces[0]?.q.block : u.leaf.q.block;
  return (b && b.kanten) || "knowledge";
}

function Unit({ unit, cell, sel, onSelect }) {
  const line = (id) => `${B}px solid ${sel === id ? "#9b1c1c" : "#1f1d1a"}`;
  const lineColor = (id) => (sel === id ? "#9b1c1c" : "#1f1d1a");
  const clickable = (id, low, node, extra = {}) => (
    <div
      onClick={(e) => { e.stopPropagation(); onSelect(id); }}
      style={{ cursor: "pointer", background: "#fff",
        outline: low ? "2px solid #c43c3c" : "none", outlineOffset: 1,
        boxShadow: sel === id ? "0 0 0 3px rgba(155,28,28,.15)" : "none", ...extra }}
    >{node}</div>
  );

  if (unit.kind === "col") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 3, width: colW(cell) }}>
        {unit.pieces.map((leaf) =>
          clickable(leaf.q.id, leaf.q.block.low, (
            <>
              {leaf.pre.map((p, i) => (
                <div key={i} style={{ ...labelStyle(cell), fontWeight: 600 }}>{p}</div>
              ))}
              <div style={{ ...labelStyle(cell), background: leaf.q.block.kanten === "thinking" ? "#fff" : "#d0d0d0" }}>{leaf.q.label}</div>
              <CellRun b={leaf.q.block} cells={blockCells(leaf.q.block)} cell={cell} isLastChunk />
            </>
          ), { border: line(leaf.q.id), key: leaf.q.id })
        )}
      </div>
    );
  }
  // span: ラベル帯1つ + 各列は絶対配置(右端から ci*(cell+B) の位置)。
  // 全列が4辺フルの枠を持ち、隣接部は線幅Bぶん正確に重なる=方向非依存で欠け・二重線なし
  const { leaf, chunks } = unit;
  const bandText = [...leaf.pre, leaf.q.label].join(" ");
  const w = spanW(cell, chunks.length);
  const maxCells = Math.max(...chunks);
  return clickable(leaf.q.id, leaf.q.block.low, (
    <>
      <div style={{ ...labelStyle(cell), width: w, border: line(leaf.q.id), fontWeight: leaf.pre.length ? 600 : 400, background: leaf.q.block.kanten === "thinking" ? "#fff" : "#d0d0d0" }}>{bandText}</div>
      <div style={{ position: "relative", width: w, height: maxCells * cell + B }}>
        {/* 列の中身(枠線なし・座標指定) */}
        {chunks.map((n, ci) => (
          <div key={"c" + ci} style={{ position: "absolute", top: 0, right: ci * (cell + B) + B, width: cell }}>
            <CellRun b={leaf.q.block} cells={n} cell={cell} isLastChunk={ci === chunks.length - 1} />
          </div>
        ))}
        {/* 縦線: 各線分を独立要素として描画(k=0..n)。隣接列の高い方まで伸ばす */}
        {Array.from({ length: chunks.length + 1 }, (_, k) => {
          const hCells = k === 0 ? chunks[0] : k === chunks.length ? chunks[k - 1] : Math.max(chunks[k - 1], chunks[k]);
          return (
            <div key={"v" + k} style={{
              position: "absolute", top: 0, right: k * (cell + B),
              width: B, height: hCells * cell + B, background: lineColor(leaf.q.id),
            }} />
          );
        })}
        {/* 底線: 列ごとに自分の高さで打ち切る */}
        {chunks.map((n, ci) => (
          <div key={"b" + ci} style={{
            position: "absolute", top: n * cell, right: ci * (cell + B),
            width: cell + 2 * B, height: B, background: lineColor(leaf.q.id),
          }} />
        ))}
      </div>
    </>
  ));
}

// ---------- 構成ツリー(左ペイン) ----------
function TreeNode({ node, depth, sel, onSelect }) {
  if (node.children && node.children.length) {
    return (
      <div>
        <div onClick={() => onSelect(node.id)}
          style={{ fontSize: 12, fontWeight: 600, padding: "3px 6px", paddingLeft: 6 + depth * 12, color: "#444",
            cursor: "pointer", background: sel === node.id ? "#f1e2e2" : "transparent", borderRadius: 4 }}>
          {node.label} <span style={{ color: "#aaa", fontWeight: 400 }}>(親)</span>
        </div>
        {node.children.map((c) => <TreeNode key={c.id} node={c} depth={depth + 1} sel={sel} onSelect={onSelect} />)}
      </div>
    );
  }
  const b = node.block;
  return (
    <div onClick={() => onSelect(node.id)}
      style={{ display: "flex", justifyContent: "space-between", padding: "4px 6px", paddingLeft: 6 + depth * 12,
        fontSize: 12, cursor: "pointer", background: sel === node.id ? "#f1e2e2" : "transparent", borderRadius: 4,
        borderLeft: b.low ? "3px solid #c43c3c" : "3px solid transparent" }}>
      <span>{node.label}</span>
      <span style={{ color: "#999" }}>{b.kanten === "thinking" ? "思 " : ""}{TYPES[b.type]}{b.n ? ` ${b.n}` : ""}{b.type === "choice" ? ` ×${b.count}` : ""}</span>
    </div>
  );
}

// ---------- 本体 ----------
export default function AnswerSheetEditor() {
  const [paper, setPaper] = useState("B4");
  const [cellMm, setCellMm] = useState(10);
  const [rubric, setRubric] = useState(true);
  const [title, setTitle] = useState("前期中間テスト(三年国語)");
  const [sections, setSections] = useState(INITIAL());
  const [sel, setSel] = useState(null);
  const [aiState, setAiState] = useState("idle");

  const p = PAPERS[paper];
  const cell = cellMm * MM;
  const margin = 8 * MM;
  const headBand = 10 * MM;
  const rubricRows = rubric ? cell * 0.7 * 2 + 10 : 0;
  const H = Math.max(4, Math.floor((p.h * MM - margin * 2 - headBand - rubricRows) / cell));
  const innerW = p.w * MM - margin * 2 - 100;

  const packed = useMemo(
    () => sections.map((s) => {
      const units = packSection(s.questions, H);
      return { ...s, units };
    }),
    [sections, H]
  );
  const usedW = packed.reduce((a, s) => a + s.units.reduce((x, u) => x + unitW(u, cell) + 4, 0) + 14, 0);
  const overflow = usedW > innerW;

  const update = (id, patch) =>
    setSections(sections.map((s) => ({ ...s, questions: mapQ(s.questions, (x) => x.id === id ? { ...x, ...("label" in patch ? { label: patch.label } : {}), block: x.block ? { ...x.block, ...patch.block } : x.block } : x) })));
  const removeLeaf = (id) =>
    setSections(sections
      .map((s) => ({ ...s, questions: filterQ(s.questions, (x) => x.id !== id) }))
      .map((s) => ({ ...s, questions: s.questions.filter((x) => x.block || (x.children && x.children.length)) }))
      .filter((s) => s.questions.length));
  const addBlock = (si) => {
    const nq = q("問", { type: "extraction", n: 10, suffix: "", count: 1 });
    setSections(sections.map((s, i) => (i === si ? { ...s, questions: [...s.questions, nq] } : s)));
    setSel(nq.id);
  };
  const addSection = () => {
    const lab = "一二三四五六七八九"[sections.length] || "十";
    setSections([...sections, { label: lab, questions: [] }]);
  };
  const CHILD_LABELS = "①②③④⑤⑥⑦⑧⑨⑩";
  const defaultBlock = () => ({ type: "extraction", n: 10, suffix: "", count: 1 });
  // 選択中の親ノードに子を追加
  const addChild = (id) =>
    setSections(sections.map((s) => ({
      ...s,
      questions: mapQ(s.questions, (x) =>
        x.id === id
          ? { ...x, children: [...(x.children || []), q(CHILD_LABELS[(x.children || []).length] || "問", defaultBlock())] }
          : x),
    })));
  // 選択中のリーフを親化: 現在の解答欄を①に移し、②を新規追加
  const makeParent = (id) =>
    setSections(sections.map((s) => ({
      ...s,
      questions: mapQ(s.questions, (x) =>
        x.id === id && x.block
          ? { ...x, block: undefined, children: [q("①", x.block), q("②", defaultBlock())] }
          : x),
    })));
  const runAI = () => {
    setAiState("running");
    setTimeout(() => { setSections(AI_RESULT()); setAiState("done"); }, 1200);
  };
  const selNode = sections.map((s) => findQ(s.questions, sel)).find(Boolean);
  const selBlock = selNode?.block;

  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column", fontFamily: "'Hiragino Sans','Yu Gothic',sans-serif", color: "#1f1d1a", background: "#efede7" }}>
      {/* ツールバー */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", background: "#faf9f6", borderBottom: "1px solid #ddd8cc", flexWrap: "wrap" }}>
        <div style={{ fontFamily: "'Hiragino Mincho ProN','Yu Mincho',serif", fontWeight: 600, fontSize: 15, letterSpacing: ".12em" }}>解答用紙をつくる</div>
        <input value={title} onChange={(e) => setTitle(e.target.value)}
          style={{ flex: 1, maxWidth: 300, border: "1px solid #ccc6b8", borderRadius: 5, padding: "5px 9px", fontSize: 13, background: "#fff" }} />
        <label style={lbl}>用紙
          <select value={paper} onChange={(e) => setPaper(e.target.value)} style={selStyle}>
            {Object.keys(PAPERS).map((k) => <option key={k}>{k}</option>)}
          </select>
        </label>
        <label style={lbl}>マス
          <select value={cellMm} onChange={(e) => setCellMm(+e.target.value)} style={selStyle}>
            {[8, 9, 10, 11, 12].map((v) => <option key={v} value={v}>{v}mm</option>)}
          </select>
        </label>
        <label style={{ ...lbl, display: "flex", alignItems: "center", gap: 5 }}>
          <input type="checkbox" checked={rubric} onChange={(e) => setRubric(e.target.checked)} />観点欄
        </label>
        <button onClick={runAI} disabled={aiState === "running"}
          style={{ background: aiState === "running" ? "#c9a5a5" : "#9b1c1c", color: "#fff", border: "none", borderRadius: 6, padding: "7px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
          {aiState === "running" ? "抽出中…" : "PDFから自動作成"}
        </button>
        <button style={{ background: "#fff", border: "1px solid #ccc6b8", borderRadius: 6, padding: "7px 14px", fontSize: 13, cursor: "pointer" }}>印刷</button>
      </div>

      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        {/* 左: 構成(親子ツリー) */}
        <div style={{ width: 220, background: "#faf9f6", borderRight: "1px solid #ddd8cc", overflowY: "auto", padding: "10px 10px 20px" }}>
          <div style={{ fontSize: 11, color: "#999", marginBottom: 6 }}>構成</div>
          {sections.map((s, si) => (
            <div key={si} style={{ marginBottom: 10 }}>
              <div style={{ fontFamily: "serif", fontSize: 14, fontWeight: 600, borderBottom: "1px solid #ddd8cc", padding: "2px 0" }}>大問{s.label}</div>
              {s.questions.map((n) => <TreeNode key={n.id} node={n} depth={0} sel={sel} onSelect={setSel} />)}
              <button onClick={() => addBlock(si)}
                style={{ marginTop: 3, fontSize: 11, background: "none", border: "1px dashed #bbb4a2", borderRadius: 4, padding: "3px 8px", cursor: "pointer", color: "#777", width: "100%" }}>
                ＋ ブロックを追加
              </button>
            </div>
          ))}
          <button onClick={addSection}
            style={{ fontSize: 12, background: "#fff", border: "1px solid #ccc6b8", borderRadius: 5, padding: "5px 10px", cursor: "pointer", width: "100%" }}>
            ＋ 大問を追加
          </button>
        </div>

        {/* 中央: 紙 */}
        <div style={{ flex: 1, overflow: "auto", display: "flex", flexDirection: "column", alignItems: "center", padding: 20 }} onClick={() => setSel(null)}>
          {overflow && (
            <div style={{ marginBottom: 10, fontSize: 12, color: "#8a1f1f", background: "#fdf0f0", border: "1px solid #e7c2c2", borderRadius: 6, padding: "6px 12px" }}>
              {paper}に収まりません。用紙を大きくするか、内容を調整してください。
            </div>
          )}
          <div style={{ fontSize: 11, color: "#999", marginBottom: 6 }}>{paper}・{p.w}×{p.h}mm ・ 1マス{cellMm}mm ・ 列高{H}マス ・ 網掛け=知識・技能</div>
          <div style={{
            width: p.w * MM, height: p.h * MM, background: "#fff", boxShadow: "0 2px 14px rgba(0,0,0,.14)",
            border: overflow ? "2px dashed #c43c3c" : "1px solid #d5d0c4",
            padding: margin, boxSizing: "border-box", display: "flex", flexDirection: "row-reverse", gap: 8, flexShrink: 0,
          }}>
            <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ writingMode: "vertical-rl", fontFamily: "serif", fontSize: 13, letterSpacing: ".14em" }}>{title}</div>
              {rubric && (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                  <div style={{ fontSize: 10, fontFamily: "serif" }}>計</div>
                  <div style={{ width: cell * 2.4, height: cell * 1.8, border: "2px solid #1f1d1a" }} />
                </div>
              )}
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
              <div style={{ writingMode: "vertical-rl", border: `${B}px solid #1f1d1a`, fontFamily: "serif", fontSize: 11, padding: "8px 4px", letterSpacing: ".4em", height: "62%" }}>三年　組　号　氏名</div>
              {rubric && (
                <div style={{ marginTop: "auto", paddingBottom: 2 }}>
                  <div style={{ height: Math.round(cell * 0.7), fontSize: 9, color: "#555", display: "flex", alignItems: "center" }}>知・技</div>
                  <div style={{ height: Math.round(cell * 0.7), fontSize: 9, color: "#555", display: "flex", alignItems: "center", marginTop: -B }}>思・表</div>
                </div>
              )}
            </div>
            {packed.map((s, si) => (
              <div key={si} style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ border: `${B}px solid #1f1d1a`, textAlign: "center", fontFamily: "serif", fontSize: 12, padding: "1px 0" }}>{s.label}</div>
                <div style={{ display: "flex", flexDirection: "row-reverse", gap: 4, paddingTop: 4, flex: 1, alignItems: "flex-start" }}>
                  {s.units.map((u, ui) => <Unit key={ui} unit={u} cell={cell} sel={sel} onSelect={setSel} />)}
                </div>
                {rubric && (
                  <div style={{ marginTop: "auto", paddingTop: 6 }}>
                    {[0, 1].map((ri) => (
                      <div key={ri} style={{ display: "flex", flexDirection: "row-reverse", gap: 4, marginTop: ri ? -B : 0 }}>
                        {s.units.map((u, ui) => <RubricCells key={ui} unit={u} cell={cell} drawTop={ri === 0} shaded={ri === 0 && unitKanten(u) === "knowledge"} />)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* 右: 詳細 */}
        <div style={{ width: 230, background: "#faf9f6", borderLeft: "1px solid #ddd8cc", padding: 12, overflowY: "auto" }}>
          <div style={{ fontSize: 11, color: "#999", marginBottom: 8 }}>ブロックの詳細</div>
          {!selNode ? (
            <div style={{ fontSize: 12, color: "#999", lineHeight: 1.7 }}>紙面または左の一覧からブロックを選ぶと、ここで編集できます。</div>
          ) : !selBlock ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 12 }}>
              <div style={{ fontSize: 11, color: "#999" }}>親の問(子ブロックをまとめる)</div>
              <label>問ラベル
                <input value={selNode.label} onChange={(e) => update(sel, { label: e.target.value })} style={inp} />
              </label>
              <button onClick={() => addChild(sel)}
                style={{ background: "#fff", border: "1px solid #ccc6b8", borderRadius: 5, padding: "6px", cursor: "pointer", fontSize: 12 }}>
                ＋ 子ブロックを追加
              </button>
              <button onClick={() => { removeLeaf(sel); setSel(null); }}
                style={{ background: "none", border: "1px solid #d8b1b1", color: "#9b1c1c", borderRadius: 5, padding: "6px", cursor: "pointer", fontSize: 12 }}>
                この問を削除(子ごと)
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 12 }}>
              {selBlock.low && (
                <div style={{ background: "#fdf0f0", border: "1px solid #e7c2c2", borderRadius: 5, padding: "6px 8px", color: "#8a1f1f", fontSize: 11 }}>
                  AIの確信度が低い項目です。内容を確認してください。
                </div>
              )}
              <label>問ラベル
                <input value={selNode.label} onChange={(e) => update(sel, { label: e.target.value })} style={inp} />
              </label>
              <label>解答欄の種類
                <select value={selBlock.type} onChange={(e) => update(sel, { block: { type: e.target.value } })} style={inp}>
                  {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label>観点(知識・技能は網掛け表示)
                <select value={selBlock.kanten || "knowledge"} onChange={(e) => update(sel, { block: { kanten: e.target.value } })} style={inp}>
                  <option value="knowledge">知識・技能</option>
                  <option value="thinking">思考・判断・表現</option>
                </select>
              </label>
              {selBlock.type === "kanji" && (
                <label>枠の高さ(字数換算・既定4)
                  <input type="number" min="1" value={selBlock.n} onChange={(e) => update(sel, { block: { n: +e.target.value || 4 } })} style={inp} />
                </label>
              )}
              {["extraction", "description", "term"].includes(selBlock.type) && (
                <label>字数
                  <input type="number" min="1" value={selBlock.n} onChange={(e) => update(sel, { block: { n: +e.target.value || 1 } })} style={inp} />
                </label>
              )}
              {selBlock.type === "endpoints" && (
                <>
                  <label>始めの字数
                    <input type="number" min="1" value={selBlock.nStart ?? selBlock.n ?? 3} onChange={(e) => update(sel, { block: { nStart: +e.target.value || 1 } })} style={inp} />
                  </label>
                  <label>終わりの字数
                    <input type="number" min="1" value={selBlock.nEnd ?? selBlock.n ?? 3} onChange={(e) => update(sel, { block: { nEnd: +e.target.value || 1 } })} style={inp} />
                  </label>
                </>
              )}
              {selBlock.type === "composition" && (
                <>
                  <label>総字数
                    <input type="number" min="1" value={selBlock.n} onChange={(e) => update(sel, { block: { n: +e.target.value || 1 } })} style={inp} />
                  </label>
                  <label>1行の字数(段落区切り)
                    <select value={selBlock.colLen || 20} onChange={(e) => update(sel, { block: { colLen: +e.target.value } })} style={inp}>
                      {[15, 20, 25].map((v) => <option key={v} value={v}>{v}字</option>)}
                    </select>
                  </label>
                </>
              )}
              {selBlock.type === "choice" && (
                <label>解答数
                  <input type="number" min="1" value={selBlock.count} onChange={(e) => update(sel, { block: { count: +e.target.value || 1 } })} style={inp} />
                </label>
              )}
              {["extraction", "description"].includes(selBlock.type) && (
                <label>末尾の固定文字(例: べからず。)
                  <input value={selBlock.suffix} onChange={(e) => update(sel, { block: { suffix: e.target.value } })} style={inp} />
                </label>
              )}
              {selBlock.low && (
                <button onClick={() => update(sel, { block: { low: false } })}
                  style={{ background: "#fff", border: "1px solid #ccc6b8", borderRadius: 5, padding: "6px", cursor: "pointer", fontSize: 12 }}>
                  確認済みにする
                </button>
              )}
              <button onClick={() => makeParent(sel)}
                style={{ background: "#fff", border: "1px solid #ccc6b8", borderRadius: 5, padding: "6px", cursor: "pointer", fontSize: 12 }}>
                子ブロックに分割(①②…)
              </button>
              <button onClick={() => { removeLeaf(sel); setSel(null); }}
                style={{ background: "none", border: "1px solid #d8b1b1", color: "#9b1c1c", borderRadius: 5, padding: "6px", cursor: "pointer", fontSize: 12 }}>
                このブロックを削除
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
const lbl = { fontSize: 12, color: "#666" };
const selStyle = { marginLeft: 6, padding: "4px 6px", fontSize: 13, border: "1px solid #ccc6b8", borderRadius: 5 };
const inp = { display: "block", width: "100%", marginTop: 3, border: "1px solid #ccc6b8", borderRadius: 5, padding: "5px 8px", fontSize: 13, background: "#fff", boxSizing: "border-box" };
