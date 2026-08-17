// 抽出が失敗したときの種別。先生に何を伝えるかが種別ごとに違うので、
// レスポンスに載せる(本文や内部メッセージは載せない。ログにだけ残す)。
//
// - config   : こちら側の設定不備(APIキー未設定など)。先生には直せない。時間をおいて再試行。
// - upstream : AI 側のエラー・混雑・応答不良。もう一度試す価値がある。
// - parse    : 返ってきた内容を解答用紙の形に読み取れなかった(途中切れを含む)。
//              同じ問題用紙でも再試行で通ることが多いので、まず再試行を促す
//              (「この問題用紙は非対応」と伝えると、試す前に諦められてしまう)。
export type ExtractFailureReason = "config" | "upstream" | "parse";

export class ExtractError extends Error {
  readonly reason: ExtractFailureReason;

  constructor(reason: ExtractFailureReason, message: string) {
    super(message);
    this.name = "ExtractError";
    this.reason = reason;
  }
}

// 想定外の例外は upstream として扱う(こちらの設定でも読み取り失敗でもない=
// 外部要因の可能性が高く、再試行に意味がある)。
export const reasonOf = (err: unknown): ExtractFailureReason =>
  err instanceof ExtractError ? err.reason : "upstream";
