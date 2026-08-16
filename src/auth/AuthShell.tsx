import type { ReactNode } from "react";
import { Link } from "react-router-dom";

// ログイン/登録/再設定で共通の外枠。管理画面と同じ配色にそろえる。
export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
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
        <Link
          to="/"
          style={{
            fontFamily: "'Hiragino Mincho ProN','Yu Mincho',serif",
            fontWeight: 600,
            fontSize: 15,
            letterSpacing: ".12em",
            color: "inherit",
            textDecoration: "none",
          }}
        >
          解答用紙つくるくん
        </Link>
      </div>

      <div style={{ maxWidth: 420, margin: "0 auto", padding: "32px 16px 48px" }}>
        <h1 style={{ fontSize: 18, margin: "0 0 16px", fontWeight: 600 }}>{title}</h1>
        <div
          style={{
            background: "#faf9f6",
            border: "1px solid #ddd8cc",
            borderRadius: 8,
            padding: 20,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export const authField = {
  width: "100%",
  boxSizing: "border-box" as const,
  border: "1px solid #ccc6b8",
  borderRadius: 5,
  padding: "8px 10px",
  fontSize: 14,
  fontFamily: "inherit",
  background: "#fff",
};

export const authLabel = {
  fontSize: 12,
  color: "#5f5a4f",
  display: "block",
  marginBottom: 5,
} as const;

export const primaryButton = {
  width: "100%",
  background: "#9b1c1c",
  color: "#fff",
  border: "none",
  borderRadius: 6,
  padding: "10px 16px",
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
} as const;

export const secondaryButton = {
  width: "100%",
  background: "#fff",
  color: "#1f1d1a",
  border: "1px solid #ccc6b8",
  borderRadius: 6,
  padding: "10px 16px",
  fontSize: 14,
  cursor: "pointer",
} as const;

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      style={{
        fontSize: 12,
        color: "#8a1f1f",
        background: "#fdf0f0",
        border: "1px solid #e7c2c2",
        borderRadius: 6,
        padding: "8px 10px",
        marginBottom: 12,
        lineHeight: 1.6,
      }}
    >
      {children}
    </div>
  );
}

export function InfoNote({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        fontSize: 12,
        color: "#3f5f3f",
        background: "#f0f5ef",
        border: "1px solid #c8dcc4",
        borderRadius: 6,
        padding: "8px 10px",
        marginBottom: 12,
        lineHeight: 1.6,
      }}
    >
      {children}
    </div>
  );
}
