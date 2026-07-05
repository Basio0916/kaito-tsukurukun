import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { EditorDoc, LayoutConfig } from "../model/types";
import { PAPERS } from "../model/types";
import { docReducer } from "./reducer";
import { findQ, newId } from "../model/tree";
import { layoutSheet } from "../engine/layout";
import { printScale, PX_PER_MM, DIMS } from "../engine/scale";
import { importExtraction } from "../model/importExtraction";
import { loadLocal, saveLocal } from "../model/persist";
import { SheetView } from "../render/SheetView";
import { PrintSheet } from "../render/PrintSheet";
import { Toolbar } from "./Toolbar";
import { TreePane } from "./TreePane";
import { DetailPane } from "./DetailPane";
import case01 from "../../eval/case01/extraction.json";

// 表示ズームのクランプ(0.5〜2.0、0.1刻み)。ズームのロジックは App に集約する。
const clampZoom = (z: number) => Math.min(2, Math.max(0.5, Math.round(z * 10) / 10));

// mock の INITIAL 相当。schema-v0.3 準拠の Block を作る。
const initialDoc = (): EditorDoc => ({
  version: 1,
  title: "前期中間テスト(三年国語)",
  sections: [
    {
      id: newId(),
      label: "一",
      questions: [
        {
          id: newId(),
          label: "問一",
          children: [
            {
              id: newId(),
              label: "①",
              children: [],
              block: { type: "kanji", n: 4, prefix: "", suffix: "", count: 1, kanten: "knowledge", low: false, reviewed: false },
            },
            {
              id: newId(),
              label: "②",
              children: [],
              block: { type: "kanji", n: 4, prefix: "", suffix: "", count: 1, kanten: "knowledge", low: false, reviewed: false },
            },
          ],
        },
        {
          id: newId(),
          label: "問二",
          children: [],
          block: { type: "choice", n: 0, prefix: "", suffix: "", count: 1, kanten: "knowledge", low: false, reviewed: false },
        },
      ],
    },
  ],
});

export default function App() {
  const [doc, dispatch] = useReducer(docReducer, undefined, () => loadLocal() ?? initialDoc());
  const [sel, setSel] = useState<string | null>(null);
  const [config, setConfig] = useState<LayoutConfig>({
    paperSize: "B4",
    cellSizeMm: 10,
    showRubricBoxes: true,
    rubricCategories: ["知・技", "思・表"],
  });
  const [aiState, setAiState] = useState<"idle" | "running" | "done">("idle");
  // 既定ズームは 0.5(A3 ≈ 420mm × 3.78px/mm × 0.5 ≈ 794px)で中央ペインに全紙が
  // 余裕を持って収まる。zoom=1.0 は実寸(96px/inch のリファレンスディスプレイ)。
  const [zoom, setZoom] = useState(0.5);

  // 表示専用ズーム(要件§5.1)。ctrl/cmd+ホイールで±0.1。
  // React の onWheel は passive で preventDefault が効かないため、ネイティブに非passiveで張る。
  const centerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = centerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setZoom((z) => clampZoom(z + (e.deltaY < 0 ? 0.1 : -0.1)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // F10: 画面も印刷と同一の printScale(1unit=0.05mm)でレイアウトする(WYSIWYG)。
  // 表示は unit → px 変換(unit × 0.05mm × PX_PER_MM × zoom)で SVG 外形に px を与える。
  const scale = useMemo(() => printScale(config.cellSizeMm), [config.cellSizeMm]);
  const layout = useMemo(() => layoutSheet(doc, config, scale), [doc, config, scale]);

  const paper = PAPERS[config.paperSize];
  const overflow = layout.meta.overflow.exceeded;

  // unit → 画面 px。0.05mm/unit × PX_PER_MM × zoom。
  const toPx = (v: number) => `${v * 0.05 * PX_PER_MM * zoom}px`;
  // 余白込みの全紙カード寸法(paper mm × PX_PER_MM × zoom)。
  const cardW = paper.w * PX_PER_MM * zoom;
  const cardH = paper.h * PX_PER_MM * zoom;
  // シート内容域はカード内で marginMm ぶんインセットする(印刷の .print-sheet padding と一致)。
  const marginPx = DIMS.marginMm * PX_PER_MM * zoom;

  const selNode = useMemo(
    () => (sel ? doc.sections.map((s) => findQ(s.questions, sel)).find(Boolean) ?? null : null),
    [doc, sel],
  );

  const setConfigPatch = (patch: Partial<LayoutConfig>) => setConfig((c) => ({ ...c, ...patch }));

  // doc 変更を 500ms デバウンスして localStorage に自動保存する。
  useEffect(() => {
    const t = setTimeout(() => saveLocal(doc), 500);
    return () => clearTimeout(t);
  }, [doc]);

  // ブロック追加後、新規ブロックを自動選択する(mock: addBlock 後の setSel(nq.id))。
  // reducer が id を生成するため、追加対象 section を控えて反映後に末尾を選ぶ。
  const pendingSelectSection = useRef<number | null>(null);
  useEffect(() => {
    const si = pendingSelectSection.current;
    if (si === null) return;
    pendingSelectSection.current = null;
    const qs = doc.sections[si]?.questions;
    if (qs && qs.length) setSel(qs[qs.length - 1].id);
  }, [doc]);
  const addBlock = (si: number) => {
    pendingSelectSection.current = si;
    dispatch({ type: "addBlock", sectionIndex: si });
  };
  const addBreak = (si: number) => {
    pendingSelectSection.current = si;
    dispatch({ type: "addBreak", sectionIndex: si });
  };

  // 「PDFから自動作成」: AI 未接続のため case01 を importExtraction → loadDoc。mock の 1.2s running 演出を踏襲。
  const runAI = () => {
    setAiState("running");
    setTimeout(() => {
      dispatch({ type: "loadDoc", doc: importExtraction(case01 as never) });
      setAiState("done");
    }, 1200);
  };

  return (
    <>
    <div
      className="editor-chrome"
      style={{
        height: "100vh",
        display: "flex",
        flexDirection: "column",
        fontFamily: "'Hiragino Sans','Yu Gothic',sans-serif",
        color: "#1f1d1a",
        background: "#efede7",
      }}
    >
      <Toolbar
        title={doc.title}
        onTitle={(t) => dispatch({ type: "setTitle", title: t })}
        config={config}
        onConfig={setConfigPatch}
        aiState={aiState}
        onRunAI={runAI}
        doc={doc}
        onLoadDoc={(d) => dispatch({ type: "loadDoc", doc: d })}
        onPrint={() => window.print()}
        zoom={zoom}
        onZoomStep={(d) => setZoom((z) => clampZoom(z + d))}
        onZoomReset={() => setZoom(1)}
      />

      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        <TreePane
          sections={doc.sections}
          sel={sel}
          onSelect={setSel}
          onMove={(id, dir) => dispatch({ type: "moveNode", id, dir })}
          onAddBlock={addBlock}
          onAddBreak={addBreak}
          onAddSection={() => dispatch({ type: "addSection" })}
        />

        {/* 中央: 紙 */}
        <div
          ref={centerRef}
          style={{
            flex: 1,
            overflow: "auto",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: 20,
          }}
          onClick={() => setSel(null)}
        >
          {overflow && (
            <div
              style={{
                marginBottom: 10,
                fontSize: 12,
                color: "#8a1f1f",
                background: "#fdf0f0",
                border: "1px solid #e7c2c2",
                borderRadius: 6,
                padding: "6px 12px",
              }}
            >
              {config.paperSize}に収まりません。用紙を大きくするか、内容を調整してください。
            </div>
          )}
          <div style={{ fontSize: 11, color: "#999", marginBottom: 6 }}>
            {config.paperSize}・{paper.w}×{paper.h}mm ・ 1マス{config.cellSizeMm}mm ・ 列高{layout.meta.H}マス ・ 網掛け=知識・技能
          </div>
          {/* F10 Item 2: 余白込みの全紙カード(paper mm × PX_PER_MM × zoom)。白地で
              シート内容域は marginMm ぶんインセットして絶対配置する(印刷の .print-sheet
              padding と一致=WYSIWYG)。SVGインクは toPx で unit→px 変換する。
              overflow(B4 に case01 が横にはみ出す等)時は内容がカードを越えて見える。 */}
          <div
            style={{
              position: "relative",
              width: cardW,
              height: cardH,
              marginInline: "auto",
              flexShrink: 0,
              background: "#fff",
              boxShadow: "0 2px 14px rgba(0,0,0,.14)",
              border: overflow ? "2px dashed #c43c3c" : "1px solid #d5d0c4",
              boxSizing: "border-box",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ position: "absolute", top: marginPx, right: marginPx }}>
              <SheetView
                layout={layout}
                line={scale.line}
                toUnit={toPx}
                selectedId={sel}
                onSelect={setSel}
              />
            </div>
          </div>
        </div>

        <DetailPane
          node={selNode}
          onUpdate={(id, patch) => dispatch({ type: "update", id, label: patch.label, block: patch.block })}
          onAddChild={(id) => dispatch({ type: "addChild", id })}
          onMakeParent={(id) => dispatch({ type: "makeParent", id })}
          onRemove={(id) => {
            dispatch({ type: "removeNode", id });
            setSel(null);
          }}
        />
      </div>
    </div>
    <PrintSheet doc={doc} config={config} />
    </>
  );
}
