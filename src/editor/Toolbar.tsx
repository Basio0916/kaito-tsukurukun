import { useRef } from "react";
import type { LayoutConfig, SizeStep } from "../model/types";
import { PAPERS } from "../model/types";

const lbl = { fontSize: 12, color: "#666" };
const checkLbl = { ...lbl, display: "flex", alignItems: "center", gap: 5 } as const;
const SIZE_LABELS: Array<[SizeStep, string]> = [["s", "小"], ["m", "中"], ["l", "大"]];
const selStyle = {
  marginLeft: 6,
  padding: "4px 6px",
  fontSize: 13,
  border: "1px solid #ccc6b8",
  borderRadius: 5,
};

/** 紙面の表示: 生徒用 / 模範解答入り。 */
export type ViewMode = "student" | "answers";

type Props = {
  title: string;
  onTitle: (t: string) => void;
  nameText: string;
  onNameText: (t: string) => void;
  config: LayoutConfig;
  onConfig: (patch: Partial<LayoutConfig>) => void;
  aiState: "idle" | "running" | "done";
  onRunAI: (file: File) => void;
  onBack: () => void;
  saveState: "saved" | "saving" | "failed";
  onPrint: () => void;
  // Excel 出力(.xlsx)。生成中はボタンを無効にする(ExcelJS の遅延読込と生成に数秒かかる)。
  onExportXlsx: () => void;
  xlsxState: "idle" | "running";
  // PDF 出力。生成中はボタンを無効にする(フォントの初回取得と生成に数秒かかる)。
  onExportPdf: () => void;
  pdfState: "idle" | "running";
  viewMode: ViewMode;
  onViewMode: (v: ViewMode) => void;
  answerStatus: { unset: number; over: number };
};

const segBtn = (active: boolean) =>
  ({
    background: active ? "#1f4e9c" : "#fff",
    color: active ? "#fff" : "#444",
    border: "none",
    padding: "6px 12px",
    fontSize: 12,
    cursor: "pointer",
    whiteSpace: "nowrap",
  }) as const;

const ioBtn = {
  background: "#fff",
  border: "1px solid #ccc6b8",
  borderRadius: 6,
  padding: "7px 14px",
  fontSize: 13,
  cursor: "pointer",
} as const;

// 観点欄の有無と下帯の種類は紙面上では 1 つの選択(なし / 列ごと / 大問ごと)。
type RubricChoice = "none" | "columns" | "sections";
function rubricChoice(config: LayoutConfig): RubricChoice {
  return config.showRubricBoxes ? (config.rubricBandMode ?? "columns") : "none";
}
function rubricPatch(v: RubricChoice): Partial<LayoutConfig> {
  return v === "none" ? { showRubricBoxes: false } : { showRubricBoxes: true, rubricBandMode: v };
}

// 可視ラベル(「タイトル」「氏名欄」)は「文字サイズ」の並びの中でしか意味が通らず、
// 氏名欄は入力欄とも文言が衝突するので、読み上げ用の名前は単体で意味の通る形にする。
function SizeSelect({ value, onChange, label }: { value: SizeStep; onChange: (v: SizeStep) => void; label: string }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as SizeStep)}
      aria-label={label}
      style={selStyle}
    >
      {SIZE_LABELS.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </select>
  );
}

export function Toolbar({
  title, onTitle, nameText, onNameText, config, onConfig, aiState, onRunAI, onBack, saveState, onPrint,
  onExportXlsx, xlsxState, onExportPdf, pdfState, viewMode, onViewMode, answerStatus,
}: Props) {
  const pdfRef = useRef<HTMLInputElement>(null);

  const onPickPdf = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // 同一ファイルの再選択を可能にする
    if (file) onRunAI(file);
  };

  return (
    <div style={{ background: "#faf9f6", borderBottom: "1px solid #ddd8cc" }}>
      {/* 上段: ナビ・文書名・主アクション。折り返さないので CTA の位置は幅に依らず固定。 */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 16px" }}>
        <button
          onClick={onBack}
          title="テスト一覧へ戻る"
          aria-label="テスト一覧へ戻る"
          style={{
            background: "none",
            border: "none",
            padding: "4px 2px",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontFamily: "'Hiragino Mincho ProN','Yu Mincho',serif",
            fontWeight: 600,
            fontSize: 15,
            letterSpacing: ".12em",
            color: "#1f1d1a",
            whiteSpace: "nowrap",
          }}
        >
          <span aria-hidden style={{ fontSize: 13, color: "#8a8578", fontFamily: "'Hiragino Sans','Yu Gothic',sans-serif" }}>
            ←
          </span>
          解答用紙つくるくん
        </button>
        <input
          value={title}
          onChange={(e) => onTitle(e.target.value)}
          style={{
            flex: 1,
            minWidth: 120,
            maxWidth: 360,
            border: "1px solid #ccc6b8",
            borderRadius: 5,
            padding: "5px 9px",
            fontSize: 13,
            background: "#fff",
          }}
        />
        <span
          style={{ fontSize: 12, color: saveState === "failed" ? "#8a1f1f" : "#a09a8c", whiteSpace: "nowrap" }}
          aria-live="polite"
        >
          {saveState === "failed" ? "保存できていません" : saveState === "saving" ? "保存中…" : "保存済み"}
        </span>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          {/* 生徒用 / 模範解答の切替。模範解答側では未入力・超過の数を隣に出す(印刷は止めない)。 */}
          <div
            role="group"
            aria-label="紙面の表示"
            style={{ display: "flex", border: "1px solid #ccc6b8", borderRadius: 6, overflow: "hidden" }}
          >
            <button aria-pressed={viewMode === "student"} onClick={() => onViewMode("student")} style={segBtn(viewMode === "student")}>
              生徒用
            </button>
            <button aria-pressed={viewMode === "answers"} onClick={() => onViewMode("answers")} style={segBtn(viewMode === "answers")}>
              模範解答
            </button>
          </div>
          {viewMode === "answers" && (
            <span data-testid="answer-status" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
              <span style={{ color: answerStatus.unset ? "#9b6b1c" : "#a09a8c" }}>未入力 {answerStatus.unset}</span>
              <span style={{ color: "#a09a8c" }}> / </span>
              <span style={{ color: answerStatus.over ? "#9b1c1c" : "#a09a8c" }}>超過 {answerStatus.over}</span>
            </span>
          )}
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
              whiteSpace: "nowrap",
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
          <button
            style={{ ...ioBtn, cursor: xlsxState === "running" ? "wait" : "pointer" }}
            onClick={onExportXlsx}
            disabled={xlsxState === "running"}
            title="Excel ファイル(.xlsx)で保存します。Windows の Excel で開いて手直し・印刷できます"
          >
            {xlsxState === "running" ? "作成中…" : "Excel"}
          </button>
          <button
            style={{ ...ioBtn, cursor: pdfState === "running" ? "wait" : "pointer" }}
            onClick={onExportPdf}
            disabled={pdfState === "running"}
            title="PDF ファイルで保存します。配る紙もこの PDF から「実際のサイズ」で印刷すると、採点ソフトに登録した PDF と寸法がそろいます"
          >
            {pdfState === "running" ? "作成中…" : "PDF"}
          </button>
        </div>
      </div>

      {/* 下段: 紙面の設定。項目が増えてもここだけが伸びる。 */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: "0 16px 8px",
          flexWrap: "wrap",
        }}
      >
        <label style={lbl} title="全角スペースが記入スペースになります">
          氏名欄
          <input
            value={nameText}
            onChange={(e) => onNameText(e.target.value)}
            placeholder="一年　　組　　　号　氏名　　　　　　　　"
            style={{ ...selStyle, width: 200 }}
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
        <label style={checkLbl}>
          <input
            type="checkbox"
            checked={config.showPoints ?? false}
            onChange={(e) => onConfig({ showPoints: e.target.checked })}
          />
          配点を印字
        </label>
        <label style={lbl}>
          観点欄
          <select
            value={rubricChoice(config)}
            onChange={(e) => onConfig(rubricPatch(e.target.value as RubricChoice))}
            style={selStyle}
          >
            <option value="none">なし</option>
            <option value="columns">列ごと</option>
            <option value="sections">大問ごと</option>
          </select>
        </label>
        <label style={checkLbl}>
          <input
            type="checkbox"
            checked={config.showKantenTotals ?? false}
            onChange={(e) => onConfig({ showKantenTotals: e.target.checked })}
          />
          観点別合計
        </label>
        <div style={{ ...lbl, display: "flex", alignItems: "center", gap: 8 }}>
          文字サイズ
          <label style={lbl}>
            タイトル
            <SizeSelect
              value={config.titleSize ?? "m"}
              onChange={(v) => onConfig({ titleSize: v })}
              label="タイトルの文字サイズ"
            />
          </label>
          <label style={lbl}>
            氏名欄
            <SizeSelect
              value={config.nameSize ?? "m"}
              onChange={(v) => onConfig({ nameSize: v })}
              label="氏名欄の文字サイズ"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
