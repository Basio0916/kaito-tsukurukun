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

const base = {
  minutes: "" as const,
  usability: "",
  pain: "",
  contactOk: false,
  trigger: "manual" as const,
};

beforeEach(() => {
  insert.mockReset();
  insert.mockResolvedValue({ error: null });
  mockClient = { from: () => ({ insert }) };
});
afterEach(() => vi.clearAllMocks());

describe("hasAnyInput", () => {
  it("所要時間も自由記述も空なら false", () => {
    expect(hasAnyInput({ minutes: "", usability: "", pain: "  " })).toBe(false);
  });
  it("自由記述が 1 つでもあれば true", () => {
    expect(hasAnyInput({ minutes: "", usability: "", pain: "採点集計が嫌" })).toBe(true);
  });
  it("所要時間だけ選ばれていれば true", () => {
    expect(hasAnyInput({ minutes: "lte5", usability: "", pain: "" })).toBe(true);
  });
});

describe("submitFeedback", () => {
  it("入力が無ければ送信せずに例外", async () => {
    await expect(submitFeedback({ ...base })).rejects.toThrow();
    expect(insert).not.toHaveBeenCalled();
  });

  it("連絡の同意チェックだけでは送信しない", async () => {
    await expect(submitFeedback({ ...base, contactOk: true })).rejects.toThrow();
    expect(insert).not.toHaveBeenCalled();
  });

  it("所要時間だけでも送信でき、コードで保存される", async () => {
    await submitFeedback({ ...base, minutes: "lte5" });

    const row = insert.mock.calls[0][0];
    expect(row.minutes).toBe("lte5");
    expect(row.pain).toBeNull();
    expect(row.contact_ok).toBe(false);
  });

  it("連絡に同意すると contact_ok が true で入り、連絡先の文字列は送らない", async () => {
    await submitFeedback({ ...base, pain: "x", contactOk: true });

    const row = insert.mock.calls[0][0];
    expect(row.contact_ok).toBe(true);
    expect(row).not.toHaveProperty("contact");
  });

  it("1 欄だけでも送信でき、空欄は null で入る", async () => {
    await submitFeedback({ ...base, pain: " 採点集計 " });

    expect(insert).toHaveBeenCalledTimes(1);
    const row = insert.mock.calls[0][0];
    expect(row.pain).toBe("採点集計"); // 前後の空白は落とす
    expect(row.usability).toBeNull();
    expect(row.minutes).toBeNull();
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
