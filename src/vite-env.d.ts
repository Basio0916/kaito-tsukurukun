/// <reference types="vite/client" />

// vite.config.ts の define で埋め込まれる抽出プロバイダ("anthropic" | "gemini")。
// PDF送信ダイアログの文言切替に使う(src/editor/App.tsx)。
declare const __EXTRACT_PROVIDER__: string;

// ビルド時に埋め込むアプリのバージョン(Vercel のコミットSHA先頭7桁 / ローカルは "dev")。
// フィードバックがどの版から来たかを判別するために保存する。
declare const __APP_VERSION__: string;
