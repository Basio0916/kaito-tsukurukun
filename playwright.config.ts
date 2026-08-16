import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  use: { baseURL: "http://localhost:5174", deviceScaleFactor: 1, viewport: { width: 1400, height: 900 } },
  // e2e は専用モード(.env.e2e)と専用ポートで動かす。開発者が普段の dev サーバーを
  // 5173 で立てていても混ざらず、.env に実プロジェクトの値が入っていても結果が変わらない。
  webServer: {
    command: "npm run dev -- --mode e2e --port 5174 --strictPort",
    url: "http://localhost:5174",
    reuseExistingServer: true,
  },
});
