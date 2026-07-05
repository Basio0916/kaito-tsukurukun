import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "node_modules", "playwright-report", "test-results"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["tests/**", "e2e/**"],
    rules: {
      // スナップショット比較で不要プロパティを rest 構文で除外するため
      "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true }],
    },
  },
  {
    // scripts/ は Node で直接実行する運用スクリプト(ビルド対象外)。
    // Node/グローバル(process/console/fetch/setTimeout)を許可する。
    files: ["scripts/**"],
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        fetch: "readonly",
        setTimeout: "readonly",
      },
    },
    rules: {
      // 合成問題用紙のHTMLに全角スペース(氏名欄・選択肢の字下げ)を意図的に含むため許可
      "no-irregular-whitespace": "off",
    },
  },
  {
    files: ["src/engine/**", "src/model/**"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          { group: ["react", "react-dom", "react/*", "react-dom/*"], message: "engine/model は React/DOM に依存しない" },
        ],
      }],
    },
  },
);
