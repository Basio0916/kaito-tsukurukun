import { useState } from "react";
import { track } from "@vercel/analytics/react";
import {
  MINUTES_OPTIONS,
  hasAnyInput,
  submitFeedback,
  type FeedbackTrigger,
  type MinutesCode,
} from "./submitFeedback";

type Props = {
  trigger: FeedbackTrigger;
  testId?: string | null;
  onClose: () => void;
};

const field = {
  width: "100%",
  boxSizing: "border-box" as const,
  border: "1px solid #ccc6b8",
  borderRadius: 5,
  padding: "7px 9px",
  fontSize: 13,
  fontFamily: "inherit",
  background: "#fff",
  resize: "vertical" as const,
};

const label = { fontSize: 12, color: "#5f5a4f", display: "block", marginBottom: 4 } as const;

// 印刷直後(after_print)と常設ボタン(manual)から開く共通フォーム。
// 非ブロッキング: 画面の隅に出るだけで、編集や再印刷を妨げない。
export function FeedbackCard({ trigger, testId, onClose }: Props) {
  const [minutes, setMinutes] = useState<MinutesCode | "">("");
  const [usability, setUsability] = useState("");
  const [pain, setPain] = useState("");
  const [contactOk, setContactOk] = useState(false);
  const [state, setState] = useState<"editing" | "sending" | "failed" | "done">("editing");

  const canSend = hasAnyInput({ minutes, usability, pain });

  const onSubmit = () => {
    if (!canSend || state === "sending") return;
    setState("sending");
    submitFeedback({ minutes, usability, pain, contactOk, trigger, testId })
      .then(() => {
        track("feedback_submitted", { trigger });
        setState("done");
      })
      // 失敗しても入力は保持する(再送できるように)
      .catch(() => setState("failed"));
  };

  const dismiss = () => {
    if (state !== "done") track("feedback_dismissed", { trigger });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-label="ご意見"
      style={{
        position: "fixed",
        right: 16,
        bottom: 16,
        zIndex: 50,
        width: 360,
        maxWidth: "calc(100vw - 32px)",
        maxHeight: "calc(100vh - 32px)",
        overflowY: "auto",
        background: "#faf9f6",
        border: "1px solid #ddd8cc",
        borderRadius: 10,
        boxShadow: "0 6px 24px rgba(0,0,0,.16)",
        padding: 16,
        fontFamily: "'Hiragino Sans','Yu Gothic',sans-serif",
        color: "#1f1d1a",
      }}
    >
      <div style={{ display: "flex", alignItems: "start", gap: 8, marginBottom: 10 }}>
        <strong style={{ fontSize: 14, flex: 1 }}>
          {state === "done" ? "ありがとうございました" : "よろしければ教えてください"}
        </strong>
        <button
          onClick={dismiss}
          aria-label="フィードバックを閉じる"
          style={{ background: "none", border: "none", cursor: "pointer", fontSize: 16, color: "#8a8578", lineHeight: 1 }}
        >
          ×
        </button>
      </div>

      {state === "done" ? (
        <div style={{ fontSize: 13, color: "#5f5a4f" }}>
          いただいた内容は今後の改善に使わせていただきます。
        </div>
      ) : (
        <>
          <div style={{ marginBottom: 10 }}>
            <span style={label}>この解答用紙を作るのに、どのくらいかかりましたか?</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {MINUTES_OPTIONS.map((o) => {
                const on = minutes === o.value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setMinutes(on ? "" : o.value)}
                    style={{
                      background: on ? "#9b1c1c" : "#fff",
                      color: on ? "#fff" : "#1f1d1a",
                      border: on ? "1px solid #9b1c1c" : "1px solid #ccc6b8",
                      borderRadius: 999,
                      padding: "5px 11px",
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    {o.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ marginBottom: 10 }}>
            <label style={label} htmlFor="fb-usability">
              つくるくんで使いにくかったところ・足りなかったところ
            </label>
            <textarea
              id="fb-usability"
              rows={3}
              value={usability}
              onChange={(e) => setUsability(e.target.value)}
              maxLength={2000}
              style={field}
            />
          </div>

          <div style={{ marginBottom: 10 }}>
            <label style={label} htmlFor="fb-pain">
              定期テストや普段の国語の仕事で、毎回30分以上かかっていて嫌な作業はありますか?
              それは今どうやっていますか?
            </label>
            <textarea
              id="fb-pain"
              rows={3}
              value={pain}
              onChange={(e) => setPain(e.target.value)}
              maxLength={2000}
              style={field}
            />
          </div>

          <label
            style={{
              display: "flex",
              alignItems: "start",
              gap: 7,
              marginBottom: 10,
              fontSize: 12,
              color: "#5f5a4f",
              lineHeight: 1.6,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={contactOk}
              onChange={(e) => setContactOk(e.target.checked)}
              style={{ marginTop: 2 }}
            />
            <span>
              後日くわしくお話を伺うことがあります。アカウントに登録したメールアドレスへの連絡を許可します
            </span>
          </label>

          <div style={{ fontSize: 11, color: "#8a8578", lineHeight: 1.6, marginBottom: 10 }}>
            送信内容はサービス改善のために保存します。個人情報や生徒の情報は書かないでください。
          </div>

          {state === "failed" && (
            <div
              style={{
                fontSize: 12,
                color: "#8a1f1f",
                background: "#fdf0f0",
                border: "1px solid #e7c2c2",
                borderRadius: 6,
                padding: "6px 10px",
                marginBottom: 10,
              }}
            >
              送信できませんでした。通信状況を確認して、もう一度お試しください。
            </div>
          )}

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button
              onClick={dismiss}
              style={{
                background: "#fff",
                border: "1px solid #ccc6b8",
                borderRadius: 6,
                padding: "7px 14px",
                fontSize: 13,
                cursor: "pointer",
                color: "#1f1d1a",
              }}
            >
              閉じる
            </button>
            <button
              onClick={onSubmit}
              disabled={!canSend || state === "sending"}
              style={{
                background: canSend && state !== "sending" ? "#9b1c1c" : "#c9a5a5",
                color: "#fff",
                border: "none",
                borderRadius: 6,
                padding: "7px 16px",
                fontSize: 13,
                fontWeight: 600,
                cursor: canSend && state !== "sending" ? "pointer" : "default",
              }}
            >
              {state === "sending" ? "送信中…" : state === "failed" ? "再送する" : "送信"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
