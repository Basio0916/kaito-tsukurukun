import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { logAnalyticsEvent, logEvent } from "../metrics/logEvent";
import type { TestSummary } from "../model/types";
import { defaultLayoutConfig } from "../model/types";
import { useTestStore } from "../store/useTestStore";
import { bootstrapLibrary, emptyDoc, seededSampleId } from "../model/bootstrap";
import { FeedbackCard } from "../feedback/FeedbackCard";
import { useSession } from "../auth/session";
import { AccountMenu } from "./AccountMenu";
import { useMigrateOnSignIn } from "./useMigrateOnSignIn";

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
  const { store, signedIn, ready } = useTestStore();
  const { status, userId } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [tests, setTests] = useState<TestSummary[] | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 未ログインで 2 件目を作ろうとしたときの案内
  const [limitHit, setLimitHit] = useState(false);
  // エディタから「見つからなかった」で戻された場合に一度だけ出す。
  const [notFound, setNotFound] = useState(
    () => (location.state as { notFound?: boolean } | null)?.notFound === true,
  );

  const migratedCount = useMigrateOnSignIn();

  const reload = useCallback(() => {
    if (!store) return Promise.resolve();
    return store
      .list()
      .then((t) => {
        setTests(t);
        setError(null);
      })
      .catch(() => setError("一覧を読み込めませんでした。通信状況をご確認ください。"));
  }, [store]);

  useEffect(() => {
    if (!store) return;
    // 初期化(サンプルのシード・旧データ移行)はこのブラウザの保存にだけ関係する。
    const prepare = signedIn ? Promise.resolve() : bootstrapLibrary(store);
    void prepare.then(reload);
  }, [store, signedIn, reload]);

  // 引き継ぎが終わったら一覧を読み直す。
  useEffect(() => {
    if (migratedCount !== null && migratedCount > 0) void reload();
  }, [migratedCount, reload]);

  // 戻された旨の state は履歴に残さない(再読み込みで再表示されないように)。
  useEffect(() => {
    if (notFound) window.history.replaceState({}, "");
  }, [notFound]);

  // 未ログインで保持できるのは「自分で作ったテスト」1 件まで。初回に用意される
  // サンプルは数に含めない(含めると初回訪問者が 1 件も作れなくなる)。
  // 作る操作のときだけ判定し、既にある分は開く・編集・削除ができる。
  const sampleId = seededSampleId();
  const ownCount = (tests ?? []).filter((t) => t.id !== sampleId).length;
  const blockedByLimit = !signedIn && ownCount >= 1;

  const onCreate = () => {
    if (!store) return;
    if (blockedByLimit) {
      setLimitHit(true);
      return;
    }
    void store.create({ doc: emptyDoc(), config: defaultLayoutConfig() }).then((t) => {
      logEvent("test_created", { source: "blank" }, { testId: t.id, userId });
      navigate(`/tests/${t.id}`);
    });
  };

  const onDuplicate = (id: string) => {
    if (!store) return;
    if (blockedByLimit) {
      setLimitHit(true);
      return;
    }
    void store.duplicate(id).then((t) => {
      // 複製で生まれた新しいテストの id を添える(元の id ではない)。
      logEvent("test_duplicated", undefined, { testId: t.id, userId });
      return reload();
    });
  };

  const onRemove = (id: string, title: string) => {
    if (!store) return;
    if (!window.confirm(`「${title}」を削除します。元に戻せません。よろしいですか?`)) return;
    void store.remove(id).then(() => {
      logEvent("test_deleted", undefined, { testId: id, userId });
      return reload();
    });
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
          flexWrap: "wrap",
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
        <div style={{ fontSize: 12, color: "#888" }}>国語の縦書き解答用紙をかんたん作成</div>
        <div style={{ flex: 1 }} />
        <button
          style={btn}
          onClick={() => {
            logAnalyticsEvent("feedback_shown", { trigger: "manual" });
            setFeedbackOpen(true);
          }}
          title="使いにくかったところを教えてください"
        >
          ご意見
        </button>
        <AccountMenu />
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

        {migratedCount !== null && migratedCount > 0 && (
          <div
            style={{
              ...card,
              background: "#f0f5ef",
              borderColor: "#c8dcc4",
              color: "#3f5f3f",
              fontSize: 13,
              padding: "10px 14px",
              marginBottom: 16,
            }}
          >
            このブラウザにあったテスト{migratedCount}件をアカウントに引き継ぎました。
          </div>
        )}

        {error && (
          <div
            style={{
              ...card,
              background: "#fdf0f0",
              borderColor: "#e7c2c2",
              color: "#8a1f1f",
              fontSize: 13,
              padding: "10px 14px",
              marginBottom: 16,
            }}
          >
            {error}
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
          <h1 style={{ fontSize: 18, margin: 0, fontWeight: 600 }}>テスト一覧</h1>
          <div style={{ flex: 1 }} />
          <button style={primaryBtn} onClick={onCreate}>
            新規作成
          </button>
        </div>

        {limitHit && (
          <div
            style={{
              ...card,
              background: "#fbf6ea",
              borderColor: "#e2d3ae",
              fontSize: 13,
              padding: "12px 14px",
              marginBottom: 16,
              lineHeight: 1.8,
            }}
          >
            ログインなしで保存できるテストは1件までです。
            アカウントを作ると何件でも保存でき、自宅でも職場でも同じ一覧が開けます。
            いまこのブラウザにあるテストは、そのまま引き継がれます。
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <Link to="/signup" style={{ ...primaryBtn, textDecoration: "none", display: "inline-block" }}>
                アカウントを作る
              </Link>
              <Link
                to="/login"
                style={{ ...btn, textDecoration: "none", display: "inline-block", padding: "8px 14px" }}
              >
                ログイン
              </Link>
            </div>
          </div>
        )}

        <div style={{ fontSize: 12, color: "#7c7566", marginBottom: 16, lineHeight: 1.8 }}>
          {signedIn ? (
            <>
              テストはアカウントに保存されています。別のPCからログインすると同じ一覧が開けます。
              共用のパソコンをお使いの場合は、終わったらログアウトしてください。
            </>
          ) : (
            <>
              テストはこのブラウザに保存されています。別のブラウザや別のPCからは開けません。
              <br />
              <Link to="/signup" style={{ color: "#9b1c1c" }}>
                アカウントを作る
              </Link>
              と、自宅でも職場でも同じ解答用紙が開けます。
            </>
          )}
        </div>

        {tests === null || status === "loading" || !ready ? (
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
                    // 「開いた」の記録はエディタ側(App.tsx)で 1 回だけ出す。
                    // URL 直打ちで開いた場合も取りこぼさないため。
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

        <div style={{ marginTop: 40, fontSize: 12, color: "#8a8578" }}>
          <Link to="/terms" style={{ color: "#8a8578", marginRight: 14 }}>
            利用規約
          </Link>
          <Link to="/privacy" style={{ color: "#8a8578" }}>
            プライバシーポリシー
          </Link>
        </div>
      </div>

      {feedbackOpen && <FeedbackCard trigger="manual" onClose={() => setFeedbackOpen(false)} />}
    </div>
  );
}
