import type { EditorDoc, LayoutConfig, SavedTest, TestSummary } from "./types";

// テストの保存先を抽象化する。実装はローカル(localTestStore)のみだが、将来
// アカウント保存(リモート)を同じ形で差し込めるよう最初から非同期にしておく。
// UI はどの実装かを知らない。
export interface TestStore {
  list(): Promise<TestSummary[]>;
  get(id: string): Promise<SavedTest | null>;
  create(init: { doc: EditorDoc; config: LayoutConfig }): Promise<SavedTest>;
  save(id: string, patch: { doc: EditorDoc; config: LayoutConfig }): Promise<void>;
  duplicate(id: string): Promise<SavedTest>;
  remove(id: string): Promise<void>;
  // フィードバックカードを出したことを記録する(1 テスト 1 回に抑えるため)。
  markFeedbackAsked(id: string, at: string): Promise<void>;
}
