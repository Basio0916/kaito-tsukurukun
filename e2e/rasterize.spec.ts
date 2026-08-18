import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { E2E_TEST_ID, seedEditorTest } from "./fixtures";

// 上限超過PDFの焼き直し(src/pdf/rasterize.ts)を実ブラウザで検証する。
// pdf.js のレンダリングと canvas の JPEG 化はブラウザでしか動かないため、
// ここが唯一この経路を通す検証になる。/api/extract は握りつぶし、
// 「何が送られたか」だけを見る。
const MAX_PDF_BYTES = 3 * 1024 * 1024;

const extractionUrl = new URL("../eval/case01/extraction.json", import.meta.url);
const extraction = JSON.parse(readFileSync(fileURLToPath(extractionUrl), "utf-8"));

// 上限超過のPDFを作る。無圧縮のRGB画像を1枚置くだけで簡単に3MBを超えるので、
// JPEGエンコーダを持ち込まずに済む。中身は白地に黒帯(JPEGでよく縮む絵)。
function makeOversizedPdf(): Buffer {
  const W = 1200;
  const H = 1000;
  const raw = Buffer.alloc(W * H * 3, 0xff);
  for (let y = 100; y < H; y += 200) {
    raw.fill(0x00, y * W * 3, (y + 40) * W * 3);
  }
  const parts: Buffer[] = [];
  const offsets: number[] = [];
  let pos = 0;
  const push = (b: Buffer | string) => {
    const buf = Buffer.isBuffer(b) ? b : Buffer.from(b, "latin1");
    parts.push(buf);
    pos += buf.length;
  };
  const obj = (n: number, body: string) => {
    offsets[n] = pos;
    push(`${n} 0 obj\n${body}\nendobj\n`);
  };
  push("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Count 1 /Kids [3 0 R] >>");
  obj(
    3,
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 841.92 594.96] " +
      "/Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>",
  );
  const content = "q 841.92 0 0 594.96 0 0 cm /Im0 Do Q";
  obj(4, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  offsets[5] = pos;
  push(
    `5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${raw.length} >>\nstream\n`,
  );
  push(raw);
  push("\nendstream\nendobj\n");
  const xrefAt = pos;
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  for (let i = 1; i <= 5; i += 1) xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);
  return Buffer.concat(parts);
}

/** PDFを1つ送らせて、実際に送信されたバイト列を返す。 */
async function sendPdf(
  page: import("@playwright/test").Page,
  file: { name: string; buffer: Buffer },
): Promise<Buffer> {
  let sent: Buffer | null = null;
  await page.route("**/api/extract", async (route) => {
    const body = route.request().postDataJSON() as { pdf: string };
    sent = Buffer.from(body.pdf, "base64");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ extraction }),
    });
  });
  page.on("dialog", (d) => d.accept());

  await seedEditorTest(page);
  await page.goto(`/tests/${E2E_TEST_ID}`);
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "PDFから自動作成" }).click();
  await (
    await chooserPromise
  ).setFiles({ name: file.name, mimeType: "application/pdf", buffer: file.buffer });

  // 抽出結果(case01)が反映されれば送信は完了している。大問六は投入済みテストには無く、
  // 抽出が反映されたときだけ現れる。
  await expect(page.getByText("大問六", { exact: false })).toBeVisible({ timeout: 30_000 });
  expect(sent).not.toBeNull();
  return sent!;
}

test("上限以内のPDFは一切加工せず、そのまま送る", async ({ page }) => {
  // 文字埋め込みPDFのテキストレイヤーを壊さないことが要件。バイト一致で担保する。
  const original = readFileSync(
    fileURLToPath(new URL("../eval/smoke/サンプル問題用紙.pdf", import.meta.url)),
  );
  expect(original.length).toBeLessThanOrEqual(MAX_PDF_BYTES);

  const sent = await sendPdf(page, { name: "text.pdf", buffer: original });
  expect(sent.equals(original)).toBe(true);
});

test("上限超過のPDFは画像に焼き直され、上限内に収まって送られる", async ({ page }) => {
  const oversized = makeOversizedPdf();
  expect(oversized.length).toBeGreaterThan(MAX_PDF_BYTES);

  const sent = await sendPdf(page, { name: "scan.pdf", buffer: oversized });

  // 上限内に収まっている(=サーバーの413を踏まない)
  expect(sent.length).toBeLessThanOrEqual(MAX_PDF_BYTES);
  expect(sent.length).toBeLessThan(oversized.length);
  // 正しいPDFで、JPEGとして埋め込まれている
  expect(sent.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(sent.includes(Buffer.from("/DCTDecode"))).toBe(true);
  expect(sent.includes(Buffer.from("\xff\xd8\xff", "latin1"))).toBe(true);
  // 紙の体裁(元のページ寸法)を保っている
  expect(sent.includes(Buffer.from("/MediaBox [0 0 841.92 594.96]"))).toBe(true);
});
