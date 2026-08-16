import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { track } from "@vercel/analytics/react";
import type { TestSummary } from "../model/types";
import { defaultLayoutConfig } from "../model/types";
import { localTestStore } from "../model/localTestStore";
import { bootstrapLibrary, emptyDoc } from "../model/bootstrap";
import { FeedbackCard } from "../feedback/FeedbackCard";

const card = {
  background: "#faf9f6",
  border: "1px solid #ddd8cc",
  borderRadius: 8,
} as const;

const btn = {
  background: "#fff",
  border: "1px solid #ccc6b8",
  borderRadius: 6,
  padding: "6px 12px",
  fontSize: 13,
  cursor: "pointer",
  color: "#1f1d1a",
} as const;

const primaryBtn = {
  ...btn,
  background: "#9b1c1c",
  color: "#fff",
  border: "none",
  fontWeight: 600,
  padding: "8px 16px",
} as const;

const fmt = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export default function LibraryPage() {
  const store = useMemo(() => localTestStore(), []);
  const navigate = useNavigate();
  const location = useLocation();
  const [tests, setTests] = useState<TestSummary[] | null>(null);
  // エディタから「見つからなかった」で戻された場合に一度だけ出す。
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [notFound, setNotFound] = useState(
    () => (location.state as { notFound?: boolean } | null)?.notFound === true,
  );

  const reload = useCallback(() => store.list().then(setTests), [store]);

  useEffect(() => {
    void bootstrapLibrary(store).then(reload);
  }, [store, reload]);

  // 戻された旨の state は履歴に残さない(再読み込みで再表示されないように)。
  useEffect(() => {
    if (notFound) window.history.replaceState({}, "");
  }, [notFound]);

  const onCreate = () => {
    void store.create({ doc: emptyDoc(), config: defaultLayoutConfig() }).then((t) => {
      track("test_created");
      navigate(`/tests/${t.id}`);
    });
  };

  const onDuplicate = (id: string) => {
    track("test_duplicated");
    void store.duplicate(id).then(reload);
  };

  const onRemove = (id: string, title: string) => {
    if (!window.confirm(`「${title}」を削除します。元に戻せません。よろしいですか?`)) return;
    void store.remove(id).then(reload);
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#efede7",
        color: "#1f1d1a",
        fontFamily: "'Hiragino Sans','Yu Gothic',sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "10px 16px",
          background: "#faf9f6",
          borderBottom: "1px solid #ddd8cc",
        }}
      >
        <div
          style={{
            fontFamily: "'Hiragino Mincho ProN','Yu Mincho',serif",
            fontWeight: 600,
            fontSize: 15,
            letterSpacing: ".12em",
          }}
        >
          解答用紙つくるくん
        </div>
        <div style={{ fontSize: 12, color: "#888" }}>中学国語の縦書き解答用紙をかんたん作成</div>
        <div style={{ flex: 1 }} />
        <button
          style={btn}
          onClick={() => {
            track("feedback_shown", { trigger: "manual" });
            setFeedbackOpen(true);
          }}
          title="使いにくかったところを教えてください"
        >
          ご意見
        </button>
      </div>

      <div style={{ maxWidth: 860, margin: "0 auto", padding: "24px 16px 48px" }}>
        {notFound && (
          <div
            style={{
              ...card,
              background: "#fdf0f0",
              borderColor: "#e7c2c2",
              color: "#8a1f1f",
              fontSize: 13,
              padding: "10px 14px",
              marginBottom: 16,
              display: "flex",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <span>そのテストは見つかりませんでした。一覧から選び直してください。</span>
            <button
              onClick={() => setNotFound(false)}
              style={{ background: "none", border: "none", cursor: "pointer", color: "#8a1f1f" }}
              aria-label="閉じる"
            >
              ×
            </button>
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
          <h1 style={{ fontSize: 18, margin: 0, fontWeight: 600 }}>テスト一覧</h1>
          <div style={{ flex: 1 }} />
          <button style={primaryBtn} onClick={onCreate}>
            新規作成
          </button>
        </div>

        <div style={{ fontSize: 12, color: "#7c7566", marginBottom: 16 }}>
          テストはこのブラウザに保存されています。別のブラウザや別のPCからは開けません。
        </div>

        {tests === null ? (
          <div style={{ fontSize: 13, color: "#888" }}>読み込み中…</div>
        ) : tests.length === 0 ? (
          <div style={{ ...card, padding: 24, fontSize: 13, color: "#666" }}>
            テストがありません。「新規作成」から始めてください。
          </div>
        ) : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
            {tests.map((t) => (
              <li
                key={t.id}
                style={{ ...card, display: "flex", alignItems: "center", gap: 12, padding: "12px 14px" }}
              >
                <button
                  onClick={() => {
                    track("test_reopened");
                    navigate(`/tests/${t.id}`);
                  }}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    textAlign: "left",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    padding: 0,
                    color: "inherit",
                    font: "inherit",
                  }}
                >
                  <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 3 }}>
                    {t.title || "(無題)"}
                  </div>
                  <div style={{ fontSize: 12, color: "#8a8578" }}>
                    {t.gradeLabel && <span style={{ marginRight: 10 }}>{t.gradeLabel}</span>}
                    <span>更新 {fmt(t.updatedAt)}</span>
                  </div>
                </button>
                <button style={btn} onClick={() => onDuplicate(t.id)}>
                  複製
                </button>
                <button
                  style={{ ...btn, color: "#8a1f1f" }}
                  onClick={() => onRemove(t.id, t.title || "(無題)")}
                >
                  削除
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {feedbackOpen && <FeedbackCard trigger="manual" onClose={() => setFeedbackOpen(false)} />}
    </div>
  );
}
