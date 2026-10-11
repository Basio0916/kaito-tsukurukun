import type { PNG } from "pngjs";
import type { SheetLayout } from "../src/engine/layout";
import type { Scale } from "../src/engine/scale";

// 印刷 PDF・PDF 出力のラスタに対する「エンジンの全実線の位置にインクがあるか」の照合。
// ラスタは用紙全面(横向き幅 = 用紙幅 mm)で、シート内容域の原点はページ右上から
// (marginMm, marginMm)。x は右端からの距離(unit)。printScale: 1unit = 0.05mm。

const UNIT_MM = 0.05;

// sips は PDF を 72dpi でラスタライズする。この解像度だと 0.4mm(=8unit)の細罫線は
// 1px 前後にアンチエイリアスされ、純黒(RGB<100)ではなく中間グレー(おおむね 100〜180)で
// 出る。一方クリップされた線は画素そのものが無く純白(255)になる。よってこの検査の
// 目的(「線があるべき所に描画があるか / 最下段がクリップされていないか」)には
// 「白でない=何か描かれている」を採る。閾値 200 未満をインク扱いにすれば、
// アンチエイリアスされた実線は拾い、クリップ跡の純白は欠損として検出できる。
export const makeIsDark = (raster: PNG) => (px: number, py: number): boolean => {
  const x = Math.min(Math.max(Math.round(px), 0), raster.width - 1);
  const y = Math.min(Math.max(Math.round(py), 0), raster.height - 1);
  const i = (raster.width * y + x) * 4;
  return raster.data[i] < 200 && raster.data[i + 1] < 200 && raster.data[i + 2] < 200;
};

export function findUndrawnSegments(
  raster: PNG, layout: SheetLayout, scale: Scale, paper: { w: number; h: number }, marginMm = 8,
): { sampled: number; offPaper: number; missing: string[] } {
  const pxPerMm = raster.width / paper.w;
  const toPxX = (xUnitsFromRight: number) => raster.width - (marginMm + xUnitsFromRight * UNIT_MM) * pxPerMm;
  const toPxY = (yUnitsFromTop: number) => (marginMm + yUnitsFromTop * UNIT_MM) * pxPerMm;
  const isDark = makeIsDark(raster);
  const TOL = 2; // ±2px の探索窓
  const foundAt = (px: number, py: number) =>
    [-TOL, 0, TOL].some((dx) => [-TOL, 0, TOL].some((dy) => isDark(px + dx, py + dy)));

  // 紙の外(右端から paper.w mm を超える位置)に出る線分は物理的に印刷対象外なので除外する
  // (case01 は B4 幅を横にはみ出す設計上のオーバーフロー)。
  const offPaperX = (paper.w - marginMm) / UNIT_MM;
  const missing: string[] = [];
  let sampled = 0;
  let offPaper = 0;
  for (const s of layout.segments) {
    if (s.style !== "solid") continue;
    if (s.x >= offPaperX) {
      offPaper++;
      continue;
    }
    sampled++;
    // 中点・両端に加え、線分に沿って ~1px 間隔で歩いてサンプルする。
    // 72dpi では 1unit=0.05mm≈0.14px と細かく、3点だけだと画素の谷間に落ちて
    // 描画済みの線を取りこぼす。線分長ぶん密に歩けば少なくとも1点はインク帯に当たる。
    // 判定は「線分上のいずれかの点にインクあり=描画されている」。クリップされた
    // 最下段は帯ごと純白になるため、全サンプルが白 → 欠損として確実に検出される。
    const pts: [number, number][] = [];
    const stepUnits = 8; // ~0.4mm ≈ 1.1px 刻み
    if (s.kind === "h") {
      const y = toPxY(s.y + scale.line / 2);
      for (let d = 2; d <= s.len - 2; d += stepUnits) pts.push([toPxX(s.x + d), y]);
      pts.push([toPxX(s.x + s.len - 2), y]);
    } else {
      const x = toPxX(s.x + scale.line / 2);
      for (let d = 2; d <= s.len - 2; d += stepUnits) pts.push([x, toPxY(s.y + d)]);
      pts.push([x, toPxY(s.y + s.len - 2)]);
    }
    if (!pts.some(([px, py]) => foundAt(px, py))) missing.push(`${s.kind} x=${s.x} y=${s.y} len=${s.len}`);
  }
  return { sampled, offPaper, missing };
}
