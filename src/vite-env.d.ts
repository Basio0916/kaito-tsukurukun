/// <reference types="vite/client" />

// vite.config.ts の define で埋め込まれる抽出プロバイダ("anthropic" | "gemini")。
// PDF送信ダイアログの文言切替に使う(src/editor/App.tsx)。
declare const __EXTRACT_PROVIDER__: string;
