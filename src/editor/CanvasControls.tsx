// 紙面ペインの右下に浮かぶ補助操作(ズーム・ご意見)。
// 紙面の見え方や問い合わせはヘッダーの仕事ではないのでここに置く。
// .editor-chrome の中にあるため印刷時は非表示になる。

type Props = {
  zoom: number;
  onZoomStep: (delta: number) => void;
  onZoomReset: () => void;
  onFeedback: () => void;
};

const btn = {
  background: "#fff",
  border: "1px solid #ccc6b8",
  borderRadius: 5,
  cursor: "pointer",
  color: "#555",
} as const;

const zoomBtn = { ...btn, width: 26, height: 26, fontSize: 15, lineHeight: 1 } as const;

export function CanvasControls({ zoom, onZoomStep, onZoomReset, onFeedback }: Props) {
  return (
    <div
      style={{
        position: "absolute",
        right: 16,
        bottom: 16,
        display: "flex",
        alignItems: "center",
        gap: 10,
      }}
    >
      <button
        style={{ ...btn, padding: "5px 10px", fontSize: 12, boxShadow: "0 1px 4px rgba(0,0,0,.12)" }}
        onClick={onFeedback}
        title="使いにくかったところを教えてください"
      >
        ご意見
      </button>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          background: "#faf9f6",
          border: "1px solid #ddd8cc",
          borderRadius: 7,
          padding: 3,
          boxShadow: "0 1px 4px rgba(0,0,0,.12)",
        }}
      >
        <button style={zoomBtn} onClick={() => onZoomStep(-0.1)} aria-label="縮小">
          −
        </button>
        <button
          onClick={onZoomReset}
          title="100% = 実寸(クリックで実寸に戻す)"
          style={{ ...btn, padding: "4px 6px", fontSize: 12, color: "#666", minWidth: 48 }}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button style={zoomBtn} onClick={() => onZoomStep(0.1)} aria-label="拡大">
          ＋
        </button>
      </div>
    </div>
  );
}
