import { useState } from "react";
import { Link } from "react-router-dom";
import { track } from "@vercel/analytics/react";
import { useSession } from "../auth/session";
import {
  NOW_MINUTES_OPTIONS,
  USAGE_OPTIONS,
  USUAL_MINUTES_OPTIONS,
  hasAnyInput,
  submitFeedback,
  type FeedbackTrigger,
  type NowMinutes,
  type UsageKind,
  type UsualMinutes,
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

const label = { fontSize: 12, color: "#5f5a4f", display: "block", marginBottom: 5 } as const;
const note = { fontSize: 11, color: "#8a8578", lineHeight: 1.6 } as const;

// 選択式の 1 問。同じ選択肢をもう一度押すと解除できる(誤タップの逃げ道)。
function ChipGroup<T extends string>({
  question,
  options,
  value,
  onChange,
}: {
  question: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T | "";
  onChange: (v: T | "") => void;
}) {
  return (
    <div style={{ marginBottom: 11 }}>
      <span style={label}>{question}</span>
      <div role="group" aria-label={question} style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? "" : o.value)}
              style={{
                background: on ? "#9b1c1c" : "#fff",
                color: on ? "#fff" : "#1f1d1a",
                border: on ? "1px solid #9b1c1c" : "1px solid #ccc6b8",
                borderRadius: 999,
                padding: "4px 10px",
                fontSize: 12,
                lineHeight: 1.5,
                cursor: "pointer",
              }}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 印刷直後(after_print)と常設ボタン(manual)から開く共通フォーム。
// 非ブロッキング: 画面の隅に出るだけで、編集や再印刷を妨げない。
export function FeedbackCard({ trigger, testId, onClose }: Props) {
  const { status, userId } = useSession();
  const signedIn = status === "signedIn";
  const [usageKind, setUsageKind] = useState<UsageKind | "">("");
  const [minutesUsual, setMinutesUsual] = useState<UsualMinutes | "">("");
  const [minutesNow, setMinutesNow] = useState<NowMinutes | "">("");
  const [usability, setUsability] = useState("");
  const [pain, setPain] = useState("");
  const [contactOk, setContactOk] = useState(false);
  const [state, setState] = useState<"editing" | "sending" | "failed" | "done">("editing");

  const canSend = hasAnyInput({ usageKind, minutesUsual, minutesNow, usability, pain });

  const onSubmit = () => {
    if (!canSend || state === "sending") return;
    setState("sending");
    submitFeedback({
      usageKind,
      minutesUsual,
      minutesNow,
      usability,
      pain,
      // 未ログインでは連絡経路が無いので、同意そのものを送らない
      contactOk: signedIn && contactOk,
      trigger,
      testId,
      userId,
    })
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
        width: 380,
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
      <div style={{ display: "flex", alignItems: "start", gap: 8, marginBottom: 4 }}>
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
          <div style={{ ...note, marginBottom: 12 }}>
            答えられるところだけで構いません。送信せず閉じても、作った解答用紙には影響しません。
          </div>

          <ChipGroup
            question="今回は実際の定期テストで使いましたか?"
            options={USAGE_OPTIONS}
            value={usageKind}
            onChange={setUsageKind}
          />
          <ChipGroup
            question="普段、解答用紙を作るのにどのくらいかかりますか?"
            options={USUAL_MINUTES_OPTIONS}
            value={minutesUsual}
            onChange={setMinutesUsual}
          />
          <ChipGroup
            question="今回、つくるくんではどのくらいかかりましたか?"
            options={NOW_MINUTES_OPTIONS}
            value={minutesNow}
            onChange={setMinutesNow}
          />

          <div style={{ marginBottom: 11 }}>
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

          <div style={{ marginBottom: 11 }}>
            <label style={label} htmlFor="fb-pain">
              定期テストや普段の国語の仕事で、「毎回面倒だな」「時間がかかるな」と感じている作業はありますか?
              今はどうやっていますか?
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

          {signedIn ? (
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
                使い方や普段のお仕事について、メールで2〜3問おたずねしてもよい(アカウントのメールアドレス宛)
              </span>
            </label>
          ) : (
            // 未ログインでは連絡先が無いので、チェックの代わりに案内を出す
            <div style={{ ...note, marginBottom: 10 }}>
              <Link to="/signup" style={{ color: "#9b1c1c" }}>
                アカウントを作る
              </Link>
              と、使い方や普段のお仕事について、メールで少しおたずねすることがあります。
            </div>
          )}

          <div style={{ ...note, marginBottom: 10 }}>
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

          {/* 設問が増えて画面が低いとカードがスクロールするため、送信/閉じるは
              最下部に貼り付けて常に押せる状態にする。 */}
          <div
            style={{
              display: "flex",
              gap: 8,
              justifyContent: "flex-end",
              position: "sticky",
              bottom: -16,
              marginBottom: -16,
              paddingTop: 9,
              paddingBottom: 16,
              background: "#faf9f6",
              borderTop: "1px solid #ece8de",
            }}
          >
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
