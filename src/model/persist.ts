import type { EditorDoc } from "./types";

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
