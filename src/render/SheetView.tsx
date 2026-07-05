import type { CSSProperties } from "react";
import type { SheetLayout } from "../engine/layout";

const INK = "#1f1d1a";

type Props = {
  layout: SheetLayout;
  line: number;
  toUnit?: (v: number) => string; // 既定: px
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  showLow?: boolean; // 低信頼の赤枠を出すか(既定true)。印刷では編集補助なので false
};

export function SheetView({
  layout,
  line,
  toUnit = (v) => `${v}px`,
  selectedId,
  onSelect,
  showLow = true,
}: Props) {
  const u = toUnit;
  return (
    <div
      id="sheet"
      style={{
        position: "relative",
        width: u(layout.meta.sheetW),
        height: u(layout.meta.sheetH),
        background: "#fff",
      }}
      onClick={() => onSelect?.(null)}
    >
      {layout.shades.map((r, i) => (
        <div
          key={"sh" + i}
          style={{
            position: "absolute",
            right: u(r.x),
            top: u(r.y),
            width: u(r.w),
            height: u(r.h),
            background: "#d0d0d0",
          }}
        />
      ))}
      {layout.segments.map((s, i) => {
        // 実線は background 塗りではなく border で描く。ブラウザ印刷は既定で
        // 背景色を落とすため、background 依存だと実線が印刷で消える(このバグの原因)。
        // border はインク扱いされ印刷で残る。box-model 上、太さ line の bar と
        // 同じ矩形を占めるよう h は height:0+borderTop、v は width:0+borderLeft にする。
        const solid = s.style === "solid";
        const style: CSSProperties = {
          position: "absolute",
          right: u(s.x),
          top: u(s.y),
          width: u(s.kind === "h" ? s.len : line),
          height: u(s.kind === "v" ? s.len : line),
        };
        if (s.kind === "h") {
          style.height = u(0);
          style.borderTop = solid
            ? `${u(line)} solid ${INK}`
            : `${u(line)} dashed #999`;
        } else {
          // 縦の実線: width:0 + borderLeft。破線縦は現状未使用だが実線同様に扱う。
          style.width = u(0);
          style.borderLeft = `${u(line)} ${solid ? "solid" : "dashed"} ${
            solid ? INK : "#999"
          }`;
        }
        return <div key={"sg" + i} style={style} />;
      })}
      {layout.texts.map((t, i) => (
        <div
          key={"tx" + i}
          style={{
            position: "absolute",
            right: u(t.x),
            top: u(t.y),
            width: u(t.w),
            height: u(t.h),
            display: "flex",
            alignItems: "center",
            justifyContent: t.vertical ? "flex-start" : "center",
            writingMode: t.vertical ? "vertical-rl" : undefined,
            fontFamily: "'Hiragino Mincho ProN','Yu Mincho',serif",
            outline: showLow && t.low ? `2px solid #c43c3c` : undefined,
            // 縦書きの字サイズは幅基準。ただし氏名欄は w=cell*1.6 と広く、w*0.6 だと
            // ~19px で大きすぎる(mock は 11px 相当)。氏名欄だけ w*0.38(≈12px@cell20)に落とす。
            // タイトルは従来どおり w*0.6、横書きは h*0.55。
            fontSize: u(
              Math.round(
                t.vertical
                  ? t.w * (t.kind === "nameBox" ? 0.38 : 0.6)
                  : t.h * 0.55,
              ),
            ),
            // 氏名欄は mock 同様に字間(letterSpacing)を開けて読みやすくする。
            letterSpacing: t.kind === "nameBox" ? "0.4em" : undefined,
          } as CSSProperties}
        >
          {t.content}
        </div>
      ))}
      {layout.regions.map((r) =>
        r.rects.map((rect, i) => (
          <div
            key={r.blockId + i}
            onClick={(e) => {
              e.stopPropagation();
              onSelect?.(r.blockId);
            }}
            style={{
              position: "absolute",
              right: u(rect.x),
              top: u(rect.y),
              width: u(rect.w),
              height: u(rect.h),
              cursor: "pointer",
              boxShadow:
                selectedId === r.blockId
                  ? "0 0 0 3px rgba(155,28,28,.3)"
                  : undefined,
            }}
          />
        )),
      )}
    </div>
  );
}
