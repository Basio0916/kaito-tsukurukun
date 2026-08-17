// 利用イベントに添える「このブラウザ」の匿名 id。
// メールアドレス等の本人特定情報からは導出しない完全なランダム値で、単体では
// 誰かは分からない。未ログインでも主体を数えられるようにするために持つ
// (ログイン中の行には user_id も入るので、ログイン前後を同じブラウザとして繋げられる)。
//
// キーの流儀は既存(kaito-tsukurukun:feedbackAskedAt / :test:<id>)に合わせる。
const KEY = "kaito-tsukurukun:anonId";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// localStorage の必要な部分だけを受ける(テストで差し替えるため)。
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const defaultStorage = (): StorageLike | null => {
  try {
    return localStorage;
  } catch {
    return null; // localStorage が使えない環境
  }
};

// 保存できない環境(プライベートモード等)で生成した値。同じセッション中の
// イベントが同じ主体としてまとまるように覚えておく(タブを閉じれば消える)。
let sessionOnly: string | null = null;

const readStored = (s: StorageLike | null): string | null => {
  if (!s) return null;
  try {
    const v = s.getItem(KEY);
    // 壊れた値・他所から書かれた値は使わない(DB の uuid 列に渡らないようにする)。
    return v && UUID_RE.test(v) ? v : null;
  } catch {
    return null;
  }
};

const write = (s: StorageLike | null, id: string): boolean => {
  if (!s) return false;
  try {
    s.setItem(KEY, id);
    return true;
  } catch {
    return false;
  }
};

const newId = (): string | null => {
  try {
    return crypto.randomUUID();
  } catch {
    return null; // 生成できない環境では記録しない(利用は妨げない)
  }
};

/**
 * このブラウザの匿名 id を返す。初回に生成して保存し、以後は同じ値を返す。
 * 生成できない環境では null を返し、呼び出し側は記録を諦める。
 */
export function getAnonId(storage?: StorageLike): string | null {
  const s = storage === undefined ? defaultStorage() : storage;

  const stored = readStored(s);
  if (stored) return stored;
  if (sessionOnly) return sessionOnly;

  const id = newId();
  if (!id) return null;
  if (write(s, id)) return id;

  sessionOnly = id;
  return id;
}
