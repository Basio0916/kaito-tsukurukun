import { test } from "@playwright/test";
import * as fs from "fs";

// これはアサーションテストではなく生成器: 目視検証ループ(レイヤ3)のために
// お手本と自作の並置画像を作るだけ。視覚差では失敗させない。
// 実行は `npm run e2e -- compare` で単体指定できる。
test("case01 とお手本の並置画像を生成する", async ({ page }) => {
  await page.goto("/app?fixture=case01");
  // 適応: case01 は B4 を横にはみ出し、列が #sheet の左端外へ伸びる。
  // element screenshot(#sheet)だとはみ出した列がクリップされるため、
  // ink-check.spec.ts と同じ理由で fullPage で撮って列を欠けさせない。
  const shot = await page.screenshot({ fullPage: true });
  const ours = `data:image/png;base64,${shot.toString("base64")}`;
  const theirs = `data:image/png;base64,${fs
    .readFileSync("eval/case01/teacher-made.png")
    .toString("base64")}`;
  await page.setContent(`
    <div style="display:flex;flex-direction:column;gap:8px;background:#ddd;padding:8px">
      <div>上: 解答用紙つくるくん / 下: お手本(teacher-made)</div>
      <img src="${ours}" style="width:1200px"/>
      <img src="${theirs}" style="width:1200px"/>
    </div>`);
  fs.mkdirSync("docs/verify", { recursive: true });
  await page.screenshot({ path: "docs/verify/compare-case01.png", fullPage: true });
});
