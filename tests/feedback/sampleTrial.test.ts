import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  SAMPLE_PDF_SHA256,
  isSamplePdf,
  isTestFromSamplePdf,
  isUntouchedSeededSample,
  markTestFromSamplePdf,
} from "../../src/feedback/sampleTrial";

const fakeStorage = () => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
};

const bytesOf = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

// note で公開しているサンプル問題用紙そのもの。定数がこのファイルから外れたら
// (= 差し替えて定数の更新を忘れたら)ここで落ちる。
const publishedSample = readFileSync(
  fileURLToPath(new URL("../../eval/smoke/サンプル問題用紙.pdf", import.meta.url)),
);

describe("isSamplePdf", () => {
  it("公開中のサンプルPDFを、定数のハッシュで判定できる", async () => {
    const buf = publishedSample.buffer.slice(
      publishedSample.byteOffset,
      publishedSample.byteOffset + publishedSample.byteLength,
    ) as ArrayBuffer;
    expect(await isSamplePdf(buf)).toBe(true);
  });

  it("紹介ページから配る public/sample のコピーも同一バイト(試用判定が壊れない)", async () => {
    // eval/smoke のサンプルを差し替えたら public/sample も更新すること。片方だけ直すとここで落ちる。
    const served = readFileSync(
      fileURLToPath(new URL("../../public/sample/kaito-tsukurukun-sample.pdf", import.meta.url)),
    );
    expect(served.equals(publishedSample)).toBe(true);
    const buf = served.buffer.slice(served.byteOffset, served.byteOffset + served.byteLength) as ArrayBuffer;
    expect(await isSamplePdf(buf)).toBe(true);
  });

  it("別のPDF(先生自身の問題用紙)はサンプルとみなさない", async () => {
    const other = readFileSync(
      fileURLToPath(new URL("../../eval/smoke/sample-question.pdf", import.meta.url)),
    );
    const buf = other.buffer.slice(
      other.byteOffset,
      other.byteOffset + other.byteLength,
    ) as ArrayBuffer;
    expect(await isSamplePdf(buf)).toBe(false);
  });

  it("1バイトでも違えば一致しない", async () => {
    // 期待ハッシュを差し替えて、判定がハッシュ一致で動いていることを確かめる
    const bytes = bytesOf("hello");
    const sha256OfHello = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
    expect(await isSamplePdf(bytes, sha256OfHello)).toBe(true);
    expect(await isSamplePdf(bytesOf("hello!"), sha256OfHello)).toBe(false);
  });

  it("定数は 64 桁の16進(取り違え防止)", () => {
    expect(SAMPLE_PDF_SHA256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("サンプルPDF由来テストの記録", () => {
  it("記録したテストだけが試用として判定される", () => {
    const s = fakeStorage();
    markTestFromSamplePdf("t1", s);

    expect(isTestFromSamplePdf("t1", s)).toBe(true);
    expect(isTestFromSamplePdf("t2", s)).toBe(false);
  });

  it("複数回記録しても重複しない", () => {
    const s = fakeStorage();
    markTestFromSamplePdf("t1", s);
    markTestFromSamplePdf("t1", s);

    expect(JSON.parse(s.map.get("kaito-tsukurukun:samplePdfTests")!)).toEqual(["t1"]);
  });

  it("壊れた記録は空として扱う", () => {
    const s = fakeStorage();
    s.setItem("kaito-tsukurukun:samplePdfTests", "{ not json");
    expect(isTestFromSamplePdf("t1", s)).toBe(false);
  });
});

describe("isUntouchedSeededSample", () => {
  const at = "2026-09-01T00:00:00.000Z";

  it("未編集のシードサンプルは試用扱い", () => {
    expect(
      isUntouchedSeededSample({ id: "s1", createdAt: at, updatedAt: at }, "s1", false),
    ).toBe(true);
  });

  it("編集済み(updatedAt が進んでいる)なら自分の解答用紙として扱う", () => {
    expect(
      isUntouchedSeededSample(
        { id: "s1", createdAt: at, updatedAt: "2026-09-01T00:01:00.000Z" },
        "s1",
        false,
      ),
    ).toBe(false);
  });

  it("この操作中に編集していれば、開いた時点が未編集でも自分の解答用紙", () => {
    expect(isUntouchedSeededSample({ id: "s1", createdAt: at, updatedAt: at }, "s1", true)).toBe(
      false,
    );
  });

  it("サンプル以外のテストは常に対象外", () => {
    expect(isUntouchedSeededSample({ id: "other", createdAt: at, updatedAt: at }, "s1", false)).toBe(
      false,
    );
    expect(isUntouchedSeededSample({ id: "s1", createdAt: at, updatedAt: at }, null, false)).toBe(
      false,
    );
  });
});
