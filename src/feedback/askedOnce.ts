// 印刷後フィードバックカードを出したかどうかの記録(このブラウザで 1 回だけ)。
// テスト単位ではなく利用者単位にする: 定期テストシーズンに何枚も作る先生に
// 毎回出すのは煩わしいため(design D3)。
// 再び全員に聞きたくなったらキー名を変える(例: 末尾に :v2)。
const KEY = "kaito-tsukurukun:feedbackAskedAt";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const safe = (storage?: StorageLike): StorageLike | null => {
  if (storage) return storage;
  try {
    return localStorage;
  } catch {
    return null; // localStorage が使えない環境
  }
};

export function hasAskedFeedback(storage?: StorageLike): boolean {
  const s = safe(storage);
  if (!s) return false;
  try {
    return s.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

export function markFeedbackAsked(at: string, storage?: StorageLike): void {
  const s = safe(storage);
  if (!s) return;
  try {
    s.setItem(KEY, at);
  } catch {
    // 記録できなくても表示自体は妨げない
  }
}
