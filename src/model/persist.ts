import type { EditorDoc } from "./types";
import type { ExtractionResult } from "./schema";
import { importExtraction } from "./importExtraction";

const KEY = "kaito-tsukurukun:doc";
const LEGACY_KEY = "toan:doc"; // 旧称時代の保存データ(読み込みのみフォールバック)

export const exportJson = (d: EditorDoc): string => JSON.stringify(d, null, 1);

export function parseJson(text: string): EditorDoc {
  const data = JSON.parse(text);
  if (data?.version !== 1 || !Array.isArray(data.sections)) {
    throw new Error("対応していない形式です");
  }
  return data as EditorDoc;
}

// 暫定機能(ローカル抽出実験用)。実験フェーズ終了時に削除する。
// エディタの「読み込み」から、EditorDoc 形式に加えて ExtractionResult 形式
// (extract-local.ts が出力する extraction.json)も構造判別で受け付ける。
export function parseImported(text: string): EditorDoc {
  const data = JSON.parse(text);
  // version===1 → EditorDoc(既存 parseJson 相当)
  if (data?.version === 1 && Array.isArray(data.sections)) {
    return data as EditorDoc;
  }
  // meta があり version が無い → ExtractionResult。importExtraction を通す
  if (data && typeof data === "object" && "meta" in data && !("version" in data)) {
    return importExtraction(data as ExtractionResult);
  }
  throw new Error("対応していない形式です");
}

export function saveLocal(doc: EditorDoc): void {
  try {
    localStorage.setItem(KEY, exportJson(doc));
  } catch {
    // localStorage が使えない環境では無視する
  }
}

export function loadLocal(): EditorDoc | null {
  try {
    const text = localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY);
    return text ? parseJson(text) : null;
  } catch {
    return null;
  }
}
