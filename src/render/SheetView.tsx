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
  // インク層(網掛け+罫線)の描画方式。
  //   "dom"(既定): 網掛けは div 塗り、罫線は div の border で1本ずつ絶対配置する。
  //     画面(整数px)では各 box がデバイスpxに正しく載るので問題ない。
  //   "svg": 網掛け+罫線を1つの <svg> にまとめて描く。印刷(fractional-mm 座標)で
  //     Chromium が h/v の border box を独立にデバイスpxへ丸め、ジャンクションで
  //     h cap が v を 1px 越える(F8 調査)問題を、単一座標系のSVGで根絶する。
  //     テキストとヒット領域は "dom" と同じく DOM 絶対配置のまま svg の上に重ねる。
  inkMode?: "dom" | "svg";
};

export function SheetView({
  layout,
  line,
  toUnit = (v) => `${v}px`,
  selectedId,
  onSelect,
  showLow = true,
  inkMode = "dom",
}: Props) {
  const u = toUnit;
  const svgInk = inkMode === "svg";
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
      {svgInk && <SvgInk layout={layout} line={line} toUnit={u} />}
      {!svgInk &&
        layout.shades.map((r, i) => (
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
      {!svgInk &&
        layout.segments.map((s, i) => {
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

// 印刷用インク層(網掛け+罫線)を1つの <svg> にまとめて描く。座標系はエンジン単位
// そのまま(viewBox="0 0 sheetW sheetH")、実寸は toUnit(sheetW)=... で外形に与える。
// これにより全 segment/shade が単一の座標系・単一のラスタライズ対象になり、h/v の
// 独立丸めに起因するジャンクション突き出し(F8)が原理的に発生しない。
// エンジンの x は右端基準(右辺のシート右端からの距離)なので、SVG の左基準 x へ
// x_left = sheetW − s.x − (幅) で変換する。
function SvgInk({
  layout,
  line,
  toUnit,
}: {
  layout: SheetLayout;
  line: number;
  toUnit: (v: number) => string;
}) {
  const W = layout.meta.sheetW;
  const H = layout.meta.sheetH;
  const solids = layout.segments.filter((s) => s.style === "solid");
  const dashes = layout.segments.filter((s) => s.style !== "solid");
  return (
    <svg
      width={toUnit(W)}
      height={toUnit(H)}
      viewBox={`0 0 ${W} ${H}`}
      // shape-rendering は属性未指定(=auto)を意図的に選択。単一の <svg> は
      // 1回のラスタパスで全 rect が同一座標系のまま描かれるため、h/v のシーム
      // (独立丸めによる突き出し・隙間)は出ない(逆方向照合 0px で実証済み)。
      style={{ position: "absolute", top: 0, left: 0, display: "block" }}
    >
      {/* 網掛け(罫線の下に敷く) */}
      {layout.shades.map((r, i) => (
        <rect
          key={"sh" + i}
          x={W - r.x - r.w}
          y={r.y}
          width={r.w}
          height={r.h}
          fill="#d0d0d0"
        />
      ))}
      {/* 実線: 太さ line の塗り矩形。h は [sheetW−x−len, y] から len×line、
          v は [sheetW−x−line, y] から line×len。 */}
      {solids.map((s, i) =>
        s.kind === "h" ? (
          <rect
            key={"s" + i}
            x={W - s.x - s.len}
            y={s.y}
            width={s.len}
            height={line}
            fill={INK}
          />
        ) : (
          <rect
            key={"s" + i}
            x={W - s.x - line}
            y={s.y}
            width={line}
            height={s.len}
            fill={INK}
          />
        ),
      )}
      {/* 破線(セル区切り等・現状 h のみ): 灰 #999・太さ line の <line>。
          DOM 版の borderTop dashed #999 と見た目を合わせる。dasharray は
          セル区切りが目視で点線に見える程度に line*1.5 刻みで刻む。 */}
      {dashes.map((s, i) => {
        const cx0 = W - s.x - s.len;
        const cx1 = W - s.x;
        const cy = s.y + line / 2;
        return (
          <line
            key={"d" + i}
            x1={cx0}
            y1={cy}
            x2={cx1}
            y2={cy}
            stroke="#999"
            strokeWidth={line}
            strokeDasharray={`${line * 1.5} ${line * 1.5}`}
          />
        );
      })}
    </svg>
  );
}
