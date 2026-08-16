import { useRef } from "react";
import type { LayoutConfig } from "../model/types";
import { PAPERS } from "../model/types";

const lbl = { fontSize: 12, color: "#666" };
const selStyle = {
  marginLeft: 6,
  padding: "4px 6px",
  fontSize: 13,
  border: "1px solid #ccc6b8",
  borderRadius: 5,
};

type Props = {
  title: string;
  onTitle: (t: string) => void;
  gradeLabel: string;
  onGradeLabel: (t: string) => void;
  config: LayoutConfig;
  onConfig: (patch: Partial<LayoutConfig>) => void;
  aiState: "idle" | "running" | "done";
  onRunAI: (file: File) => void;
  onBack: () => void;
  onFeedback: () => void;
  saveState: "saved" | "saving" | "failed";
  onPrint: () => void;
  zoom: number;
  onZoomStep: (delta: number) => void;
  onZoomReset: () => void;
};

const zoomBtn = {
  background: "#fff",
  border: "1px solid #ccc6b8",
  borderRadius: 5,
  width: 26,
  height: 26,
  fontSize: 15,
  lineHeight: 1,
  cursor: "pointer",
  color: "#555",
} as const;

const ioBtn = {
  background: "#fff",
  border: "1px solid #ccc6b8",
  borderRadius: 6,
  padding: "7px 14px",
  fontSize: 13,
  cursor: "pointer",
} as const;

export function Toolbar({ title, onTitle, gradeLabel, onGradeLabel, config, onConfig, aiState, onRunAI, onBack, onFeedback, saveState, onPrint, zoom, onZoomStep, onZoomReset }: Props) {
  const pdfRef = useRef<HTMLInputElement>(null);

  const onPickPdf = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // 同一ファイルの再選択を可能にする
    if (file) onRunAI(file);
  };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 16px",
        background: "#faf9f6",
        borderBottom: "1px solid #ddd8cc",
        flexWrap: "wrap",
      }}
    >
      <button style={ioBtn} onClick={onBack}>
        ← 一覧
      </button>
      <div
        style={{
          fontFamily: "'Hiragino Mincho ProN','Yu Mincho',serif",
          fontWeight: 600,
          fontSize: 15,
          letterSpacing: ".12em",
        }}
      >
        解答用紙つくるくん
      </div>
      <input
        value={title}
        onChange={(e) => onTitle(e.target.value)}
        style={{
          flex: 1,
          maxWidth: 300,
          border: "1px solid #ccc6b8",
          borderRadius: 5,
          padding: "5px 9px",
          fontSize: 13,
          background: "#fff",
        }}
      />
      <label style={lbl}>
        学年
        <input
          value={gradeLabel}
          onChange={(e) => onGradeLabel(e.target.value)}
          placeholder="三年"
          style={{ ...selStyle, width: 56 }}
        />
      </label>
      <label style={lbl}>
        用紙
        <select
          value={config.paperSize}
          onChange={(e) => onConfig({ paperSize: e.target.value as LayoutConfig["paperSize"] })}
          style={selStyle}
        >
          {Object.keys(PAPERS).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label style={lbl}>
        マス
        <select
          value={config.cellSizeMm}
          onChange={(e) => onConfig({ cellSizeMm: +e.target.value })}
          style={selStyle}
        >
          {Array.from({ length: 9 }, (_, i) => 8 + i * 0.5).map((v) => (
            <option key={v} value={v}>
              {v}mm
            </option>
          ))}
        </select>
      </label>
      <label style={{ ...lbl, display: "flex", alignItems: "center", gap: 5 }}>
        <input
          type="checkbox"
          checked={config.showRubricBoxes}
          onChange={(e) => onConfig({ showRubricBoxes: e.target.checked })}
        />
        観点欄
      </label>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <button style={zoomBtn} onClick={() => onZoomStep(-0.1)} aria-label="縮小">
          −
        </button>
        <button
          onClick={onZoomReset}
          title="100% = 実寸(クリックで実寸に戻す)"
          style={{
            border: "1px solid #ccc6b8",
            background: "#fff",
            borderRadius: 5,
            padding: "4px 6px",
            fontSize: 12,
            color: "#666",
            cursor: "pointer",
            minWidth: 48,
          }}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button style={zoomBtn} onClick={() => onZoomStep(0.1)} aria-label="拡大">
          ＋
        </button>
      </div>
      <button
        onClick={() => pdfRef.current?.click()}
        disabled={aiState === "running"}
        style={{
          background: aiState === "running" ? "#c9a5a5" : "#9b1c1c",
          color: "#fff",
          border: "none",
          borderRadius: 6,
          padding: "7px 14px",
          fontSize: 13,
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        {aiState === "running" ? "抽出中…" : "PDFから自動作成"}
      </button>
      <input
        ref={pdfRef}
        type="file"
        accept="application/pdf"
        onChange={onPickPdf}
        style={{ display: "none" }}
      />
      <button
        style={ioBtn}
        onClick={onPrint}
        title="印刷ダイアログでは 余白:なし・倍率:100% を選択してください"
      >
        印刷
      </button>
      <button style={ioBtn} onClick={onFeedback} title="使いにくかったところを教えてください">
        ご意見
      </button>
      <span
        style={{ fontSize: 12, color: saveState === "failed" ? "#8a1f1f" : "#8a8578", minWidth: 84 }}
        aria-live="polite"
      >
        {saveState === "failed" ? "保存できていません" : saveState === "saving" ? "保存中…" : "保存済み"}
      </span>
    </div>
  );
}
