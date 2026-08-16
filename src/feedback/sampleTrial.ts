import type { SavedTest } from "../model/types";

// 公開しているサンプル問題用紙(eval/smoke/サンプル問題用紙.pdf)の SHA-256。
// 紹介ページ(/)から public/sample/kaito-tsukurukun-sample.pdf として配り、note でも同じ
// ものを配っている。多くの人はまずこのサンプルPDFで試す。
// アンケートは 1 ブラウザにつき 1 回しか出さないので、その 1 回を「試し」ではなく
// 「自分の解答用紙を作った瞬間」に温存する。
//
// !! サンプルPDFを作り直したら、この定数と public/sample/ のコピーの両方を更新し、
//    note の配布リンクも差し替えること。忘れると静かに壊れる(試用でアンケートが出て、
//    1 回を使い切る)。tests/feedback/sampleTrial.test.ts が同一バイトを照合している。
//    取得: shasum -a 256 <公開するPDF>
export const SAMPLE_PDF_SHA256 = "c0444787cca994a2f0566e7feaad71b46d9c720ea5b05ad85823122a1f20c409";

// 試用として扱ったテストの id。localStorage に置く(端末ごとで十分)。
const TRIAL_KEY = "kaito-tsukurukun:samplePdfTests";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const safe = (storage?: StorageLike): StorageLike | null => {
  if (storage) return storage;
  try {
    return localStorage;
  } catch {
    return null;
  }
};

const readIds = (storage: StorageLike): string[] => {
  try {
    const raw = storage.getItem(TRIAL_KEY);
    if (!raw) return [];
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

const toHex = (buf: ArrayBuffer): string =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

// アップロードされた PDF が公開中のサンプルかを判定する。ハッシュ計算は
// ブラウザ内で完結し、サーバーには何も送らない。
export async function isSamplePdf(
  bytes: ArrayBuffer,
  expected: string = SAMPLE_PDF_SHA256,
): Promise<boolean> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return toHex(digest) === expected;
  } catch {
    // 安全でないコンテキスト等でハッシュが取れない場合は「サンプルではない」に倒す
    // (アンケートが出るだけで、実害は 1 回ぶんの機会損失にとどまる)
    return false;
  }
}

export function markTestFromSamplePdf(id: string, storage?: StorageLike): void {
  const s = safe(storage);
  if (!s) return;
  try {
    const ids = readIds(s);
    if (ids.includes(id)) return;
    s.setItem(TRIAL_KEY, JSON.stringify([...ids, id]));
  } catch {
    // 記録できなくても致命的ではない
  }
}

export function isTestFromSamplePdf(id: string, storage?: StorageLike): boolean {
  const s = safe(storage);
  return s ? readIds(s).includes(id) : false;
}

// 初回に置かれるサンプルを、一度も編集せずに印刷しただけか。
// 編集していれば「自分の解答用紙」として扱う(サンプルを書き換えて使う人がいる)。
export function isUntouchedSeededSample(
  test: Pick<SavedTest, "id" | "createdAt" | "updatedAt">,
  seededSampleId: string | null,
  editedInSession: boolean,
): boolean {
  if (!seededSampleId || test.id !== seededSampleId) return false;
  return !editedInSession && test.createdAt === test.updatedAt;
}
