import type { CSSProperties } from "react";
import type { SheetLayout } from "../engine/layout";

const INK = "#1f1d1a";

// ラベルセルに重ねる配点だけは、ラベル文字と食い合わないよう矩形の高さの 1/3 に落とす。
// 分母(下帯・計・観点別合計)は矩形の高さで大きさを決め、どれも同じ大きさに揃える。
const POINTS_RATIO = 0.35;
const TEXT_RATIO = 0.55;

// 折り返さない字サイズを見積もるための「1 行の長さ」(em 単位)。分母は半角数字なので
// 全角 1 文字ぶんで数えると過剰に縮み、枠の幅ごとに字サイズが変わってしまう。
const advanceEm = (text: string): number =>
  [...text].reduce((n, ch) => n + (ch.charCodeAt(0) < 0x100 ? 0.5 : 1), 0);

type Props = {
  layout: SheetLayout;
  line: number;
  toUnit?: (v: number) => string; // 既定: px
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  showLow?: boolean; // 低信頼の赤枠を出すか(既定true)。印刷では編集補助なので false
  answerColor?: string; // 模範解答の文字色。画面では固定印字と区別する色、印刷は省略(黒)
};

const isAnswer = (kind: string) => kind === "answer" || kind === "answerFree";

// F10: 網掛け+罫線は常に単一の <svg>(SvgInk)で描く。画面も印刷も同一の 0.05mm
// 整数座標系をラスタライズする単一パスなので、h/v の独立丸めに起因するジャンクション
// 突き出し(F8/F9 調査)が原理的に発生しない。旧 DOM インク(div border)は退役した。
// テキストとヒット領域は従来どおり DOM 絶対配置のまま svg の上に重ねる。
export function SheetView({
  layout,
  line,
  toUnit = (v) => `${v}px`,
  selectedId,
  onSelect,
  showLow = true,
  answerColor = INK,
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
      <SvgInk layout={layout} line={line} toUnit={u} />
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
            // 配点はラベルセルと同じ矩形に重ねて出す。ラベル文字(中央)と食い合わない
            // よう下端へ寄せる。横の寄せは align(枠に添える文字は端寄せ)。
            alignItems: t.kind === "points" ? "flex-end" : "center",
            // 縦書きの主軸は上下。1マス1文字の印字はマスの中央に置く。
            // 自由枠の模範解答(answerFree)は枠の上端から折り返して流す。
            justifyContent: t.vertical
              ? t.kind === "printed" || t.kind === "answer" ? "center" : "flex-start"
              : t.align === "start"
                ? "flex-start"
                : t.align === "end"
                  ? "flex-end"
                  : "center",
            writingMode: t.vertical ? "vertical-rl" : undefined,
            fontFamily: "'Hiragino Mincho ProN','Yu Mincho',serif",
            color: isAnswer(t.kind) ? answerColor : undefined,
            outline: showLow && t.low ? `2px solid #c43c3c` : undefined,
            // 縦書きの字サイズは幅基準。ただし氏名欄は w=cell*1.6 と広く、w*0.6 だと
            // ~19px で大きすぎる(mock は 11px 相当)。氏名欄だけ w*0.38(≈12px@cell20)に落とす。
            // 横書きは矩形の高さ基準だが、文字数ぶんの幅が無ければ
            // そこまで縮めて 1 行に収める(「思・判・表」のような長いラベルを折り返さない)。
            // 印字はエンジンが決めた字の高さ(em)をそのまま使う(矩形を詰めても字は変えない)。
            fontSize: u(
              Math.round(
                (t.kind === "printed" || isAnswer(t.kind)) && t.em != null
                  ? t.em
                  : t.vertical
                  ? t.w * (t.kind === "nameBox" ? 0.38 : 0.6)
                  : Math.min(
                      t.h * (t.kind === "points" ? POINTS_RATIO : TEXT_RATIO),
                      t.w / Math.max(1, advanceEm(t.content)),
                    ),
              ),
            ),
            lineHeight: 1,
            // 氏名欄は mock 同様に字間(letterSpacing)を開けて読みやすくする。
            letterSpacing: t.kind === "nameBox" ? "0.4em" : undefined,
            // 氏名欄はフリーテキストなので全角スペース(記入スペース)を潰さない。
            // 横書きのラベル・分母は 1 行に収める(折り返させない)。
            // 自由枠の模範解答は改行を残して折り返す。
            whiteSpace:
              t.kind === "nameBox" ? "pre" : t.kind === "answerFree" ? "pre-wrap" : t.vertical ? undefined : "nowrap",
            // 枠からあふれる氏名欄・自由枠の模範解答はクリップする。
            overflow: t.kind === "nameBox" || t.kind === "answerFree" ? "hidden" : undefined,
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
