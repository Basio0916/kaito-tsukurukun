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
  usageKind: "" as const,
  minutesUsual: "" as const,
  minutesNow: "" as const,
  usability: "",
  pain: "",
  contactOk: false,
  trigger: "manual" as const,
};

const empty = { usageKind: "" as const, minutesUsual: "" as const, minutesNow: "" as const, usability: "", pain: "" };

beforeEach(() => {
  insert.mockReset();
  insert.mockResolvedValue({ error: null });
  mockClient = { from: () => ({ insert }) };
});
afterEach(() => vi.clearAllMocks());

describe("hasAnyInput", () => {
  it("選択式も自由記述も空なら false", () => {
    expect(hasAnyInput({ ...empty, pain: "  " })).toBe(false);
  });
  it("自由記述が 1 つでもあれば true", () => {
    expect(hasAnyInput({ ...empty, pain: "採点集計が嫌" })).toBe(true);
  });
  it("本番利用の選択だけでも true", () => {
    expect(hasAnyInput({ ...empty, usageKind: "real" })).toBe(true);
  });
  it("普段の時間だけでも true", () => {
    expect(hasAnyInput({ ...empty, minutesUsual: "gt60" })).toBe(true);
  });
  it("今回の時間だけでも true", () => {
    expect(hasAnyInput({ ...empty, minutesNow: "lte5" })).toBe(true);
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

  it("普段と今回の時間を別々の列に、コードで保存する(短縮幅を集計できる)", async () => {
    await submitFeedback({ ...base, minutesUsual: "gt60", minutesNow: "lte5" });

    const row = insert.mock.calls[0][0];
    expect(row.minutes_usual).toBe("gt60");
    expect(row.minutes_now).toBe("lte5");
  });

  it("本番利用の区分を保存する", async () => {
    await submitFeedback({ ...base, usageKind: "real" });
    expect(insert.mock.calls[0][0].usage_kind).toBe("real");
  });

  it("答えなかった選択式は null で入る", async () => {
    await submitFeedback({ ...base, minutesNow: "lte5" });

    const row = insert.mock.calls[0][0];
    expect(row.usage_kind).toBeNull();
    expect(row.minutes_usual).toBeNull();
    expect(row.usability).toBeNull();
    expect(row.pain).toBeNull();
  });

  it("連絡に同意すると contact_ok が true で入り、連絡先の文字列は送らない", async () => {
    await submitFeedback({ ...base, pain: "x", contactOk: true });

    const row = insert.mock.calls[0][0];
    expect(row.contact_ok).toBe(true);
    expect(row).not.toHaveProperty("contact");
  });

  it("自由記述 1 欄だけでも送信でき、前後の空白は落とす", async () => {
    await submitFeedback({ ...base, pain: " 採点集計 " });

    expect(insert).toHaveBeenCalledTimes(1);
    const row = insert.mock.calls[0][0];
    expect(row.pain).toBe("採点集計");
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
