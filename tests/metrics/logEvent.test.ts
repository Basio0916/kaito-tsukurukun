import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// __APP_VERSION__ は vite define の提供。node 環境では自前で用意する。
vi.stubGlobal("__APP_VERSION__", "test");

const insert = vi.fn();
const track = vi.fn();

vi.mock("@vercel/analytics", () => ({ track: (...args: unknown[]) => track(...args) }));
vi.mock("../../src/lib/supabase", () => ({ getSupabase: () => mockClient }));

let mockClient: { from: (t: string) => { insert: typeof insert } } | null = null;

const { logEvent, logAnalyticsEvent } = await import("../../src/metrics/logEvent");

const TEST_ID = "11111111-2222-3333-4444-555555555555";
const USER_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const row = () => insert.mock.calls[0][0] as Record<string, unknown>;

beforeEach(() => {
  insert.mockReset();
  insert.mockResolvedValue({ error: null });
  track.mockReset();
  mockClient = { from: () => ({ insert }) };
});
afterEach(() => vi.clearAllMocks());

describe("logEvent", () => {
  it("記録先が未設定なら insert しない(操作は妨げない)", () => {
    mockClient = null;
    expect(() => logEvent("app_opened")).not.toThrow();
    expect(insert).not.toHaveBeenCalled();
    // Vercel には送る(記録先の有無と独立)
    expect(track).toHaveBeenCalledWith("app_opened", {});
  });

  it("主体と種別を添えて 1 行入れる", () => {
    logEvent("test_created", { source: "blank" }, { testId: TEST_ID, userId: USER_ID });

    expect(insert).toHaveBeenCalledTimes(1);
    const r = row();
    expect(r.event).toBe("test_created");
    expect(r.test_id).toBe(TEST_ID);
    expect(r.user_id).toBe(USER_ID);
    expect(r.app_version).toBe("test");
    expect(r.anon_id).toMatch(UUID_RE);
    expect(r.props).toEqual({ source: "blank" });
  });

  it("Excel 出力は印刷と同じ許可キーで記録される", () => {
    logEvent(
      "export_xlsx",
      { paper_size: "A4", cell_mm: 8, answers: true, title: "紛れ込み" } as never,
      { testId: TEST_ID },
    );
    expect(row().event).toBe("export_xlsx");
    expect(row().props).toEqual({ paper_size: "A4", cell_mm: 8, answers: true });
    expect(track).toHaveBeenCalledWith("export_xlsx", { paper_size: "A4", cell_mm: 8, answers: true });
  });

  it("PDF 出力は印刷と同じ許可キーで記録される", () => {
    logEvent(
      "export_pdf",
      { paper_size: "B4", cell_mm: 10, answers: false, title: "紛れ込み" } as never,
      { testId: TEST_ID },
    );
    expect(row().event).toBe("export_pdf");
    expect(row().props).toEqual({ paper_size: "B4", cell_mm: 10, answers: false });
    expect(track).toHaveBeenCalledWith("export_pdf", { paper_size: "B4", cell_mm: 10, answers: false });
  });

  it("同じブラウザなら anon_id は変わらない", () => {
    logEvent("app_opened");
    logEvent("app_opened");
    const first = insert.mock.calls[0][0] as { anon_id: string };
    const second = insert.mock.calls[1][0] as { anon_id: string };
    expect(first.anon_id).toBe(second.anon_id);
  });

  it("未ログイン・テスト外なら user_id / test_id は null", () => {
    logEvent("app_opened");
    expect(row().user_id).toBeNull();
    expect(row().test_id).toBeNull();
  });

  it("UUID でない id は落とす(uuid 列に渡さない)", () => {
    logEvent("test_opened", undefined, { testId: "legacy-1", userId: "not-a-uuid" });
    expect(row().test_id).toBeNull();
    expect(row().user_id).toBeNull();
  });

  it("許可外のキーは保存されない(タイトルや文章が紛れ込む経路を作らない)", () => {
    logEvent(
      "print",
      {
        paper_size: "B4",
        cell_mm: 10,
        rubric_on: true,
        rubric_count: 2,
        sections: 4,
        blocks: 30,
        columns: 21,
        overflow: false,
        show_points: true,
        rubric_band: "sections",
        kanten_totals: false,
        title_size: "m",
        name_size: "l",
        answers: false,
        // 型では弾かれるが、実行時にも落ちることを確かめる
        title: "二学期期末考査",
        doc: { sections: [] },
      } as never,
      { testId: TEST_ID },
    );

    expect(row().props).toEqual({
      paper_size: "B4",
      cell_mm: 10,
      rubric_on: true,
      rubric_count: 2,
      sections: 4,
      blocks: 30,
      columns: 21,
      overflow: false,
      show_points: true,
      rubric_band: "sections",
      kanten_totals: false,
      title_size: "m",
      name_size: "l",
      answers: false,
    });
  });

  it("記録が失敗しても例外にしない", async () => {
    insert.mockRejectedValue(new Error("network"));
    expect(() => logEvent("print", {
      paper_size: "A4",
      cell_mm: 10,
      rubric_on: false,
      rubric_count: 0,
      sections: 1,
      blocks: 1,
      columns: 1,
      overflow: false,
      show_points: false,
      rubric_band: "off",
      kanten_totals: false,
      title_size: "m",
      name_size: "m",
      answers: false,
    })).not.toThrow();
    await Promise.resolve();
  });

  it("insert がエラーを返しても例外にしない", async () => {
    insert.mockResolvedValue({ error: { message: "rls" } });
    expect(() => logEvent("app_opened")).not.toThrow();
    await Promise.resolve();
  });

  describe("Vercel Analytics の名前(ダッシュボードの継続性)", () => {
    it("test_opened は既存名 test_reopened で送る", () => {
      logEvent("test_opened", undefined, { testId: TEST_ID });
      expect(track).toHaveBeenCalledWith("test_reopened", {});
    });

    it("AI 抽出の成功は既存名 pdf_generate_complete で送る", () => {
      logEvent("ai_extract", {
        status: "ok",
        provider: "gemini",
        model: "gemini-3.6-flash",
        calls: 1,
        input_tokens: 100,
        cache_read_tokens: 0,
        output_tokens: 200,
        duration_ms: 1234,
        pdf_bytes: 5000,
      });
      expect(track.mock.calls[0][0]).toBe("pdf_generate_complete");
      // 失敗分類も含め、記録側には成否が残る
      expect((row().props as Record<string, unknown>).status).toBe("ok");
    });

    it("AI 抽出の失敗は Vercel に送らない(記録側には残す)", () => {
      logEvent("ai_extract", {
        status: "error",
        reason: "parse",
        duration_ms: 900,
        pdf_bytes: 5000,
      });
      expect(track).not.toHaveBeenCalled();
      expect(row().props).toEqual({
        status: "error",
        reason: "parse",
        duration_ms: 900,
        pdf_bytes: 5000,
      });
    });
  });
});

describe("logAnalyticsEvent", () => {
  it("Vercel にだけ送り、usage_events には入れない", () => {
    logAnalyticsEvent("feedback_submitted", { trigger: "after_print" });
    expect(track).toHaveBeenCalledWith("feedback_submitted", { trigger: "after_print" });
    expect(insert).not.toHaveBeenCalled();
  });
});
