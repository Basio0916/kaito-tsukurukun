import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { hasAnyInput } from "../../src/feedback/submitFeedback";

// __APP_VERSION__ / navigator は vite define とブラウザの提供。node 環境では自前で用意する。
vi.stubGlobal("__APP_VERSION__", "test");
vi.stubGlobal("navigator", { userAgent: "vitest" });

const insert = vi.fn();
vi.mock("../../src/lib/supabase", () => ({
  getSupabase: () => mockClient,
}));
let mockClient: { from: () => { insert: typeof insert } } | null = {
  from: () => ({ insert }),
};

const { submitFeedback } = await import("../../src/feedback/submitFeedback");

const base = { usability: "", pain: "", contact: "", trigger: "manual" as const };

beforeEach(() => {
  insert.mockReset();
  insert.mockResolvedValue({ error: null });
  mockClient = { from: () => ({ insert }) };
});
afterEach(() => vi.clearAllMocks());

describe("hasAnyInput", () => {
  it("全欄が空白のみなら false", () => {
    expect(hasAnyInput({ usability: "", pain: "  ", contact: "\n" })).toBe(false);
  });
  it("1 欄でも入力があれば true", () => {
    expect(hasAnyInput({ usability: "", pain: "採点集計が嫌", contact: "" })).toBe(true);
  });
});

describe("submitFeedback", () => {
  it("入力が無ければ送信せずに例外", async () => {
    await expect(submitFeedback({ ...base })).rejects.toThrow();
    expect(insert).not.toHaveBeenCalled();
  });

  it("1 欄だけでも送信でき、空欄は null で入る", async () => {
    await submitFeedback({ ...base, pain: " 採点集計 " });

    expect(insert).toHaveBeenCalledTimes(1);
    const row = insert.mock.calls[0][0];
    expect(row.pain).toBe("採点集計"); // 前後の空白は落とす
    expect(row.usability).toBeNull();
    expect(row.contact).toBeNull();
    expect(row.trigger).toBe("manual");
  });

  it("テスト id が UUID ならそのまま、そうでなければ null で送る", async () => {
    await submitFeedback({ ...base, pain: "x", testId: "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0" });
    expect(insert.mock.calls[0][0].test_id).toBe("0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0");

    insert.mockClear();
    await submitFeedback({ ...base, pain: "x", testId: "not-a-uuid" });
    expect(insert.mock.calls[0][0].test_id).toBeNull();
  });

  it("保存に失敗したら例外にする(呼び出し側が再送できる)", async () => {
    insert.mockResolvedValue({ error: { message: "network error" } });
    await expect(submitFeedback({ ...base, pain: "x" })).rejects.toThrow("network error");
  });

  it("送信先が未設定なら例外にする", async () => {
    mockClient = null;
    await expect(submitFeedback({ ...base, pain: "x" })).rejects.toThrow();
  });
});
