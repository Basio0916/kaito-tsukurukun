import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  use: { baseURL: "http://localhost:5173", deviceScaleFactor: 1, viewport: { width: 1400, height: 900 } },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:5173",
    reuseExistingServer: true,
    // フィードバック送信の検証用。実プロジェクトには繋がず、リクエストは
    // e2e/feedback.spec.ts の page.route が横取りする(到達しないダミー)。
    env: {
      VITE_SUPABASE_URL: "http://supabase.test",
      VITE_SUPABASE_ANON_KEY: "e2e-anon-key",
    },
  },
});
