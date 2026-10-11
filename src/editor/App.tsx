import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { logAnalyticsEvent, logEvent } from "../metrics/logEvent";
import type { ExtractFailureCode, PrintProps } from "../metrics/events";
import { useSession } from "../auth/session";
import type { LayoutConfig } from "../model/types";
import { PAPERS, defaultLayoutConfig } from "../model/types";
import { docReducer } from "./reducer";
import { countAnswerBlocks, findQ, flattenLeaves } from "../model/tree";
import { layoutSheet } from "../engine/layout";
import { printScale, PX_PER_MM, DIMS } from "../engine/scale";
import { importExtraction } from "../model/importExtraction";
import type { ExtractionResult } from "../model/schema";
import { useTestStore } from "../store/useTestStore";
import { emptyDoc } from "../model/bootstrap";
import { clearDraft, loadDraft, pickNewer, saveDraft } from "../model/draft";
import { FeedbackCard } from "../feedback/FeedbackCard";
import type { FeedbackTrigger } from "../feedback/submitFeedback";
import { hasAskedFeedback, markFeedbackAsked } from "../feedback/askedOnce";
import {
  isSamplePdf,
  isTestFromSamplePdf,
  isUntouchedSeededSample,
  markTestFromSamplePdf,
} from "../feedback/sampleTrial";
import { seededSampleId } from "../model/bootstrap";
import { SheetView } from "../render/SheetView";
import { PrintSheet } from "../render/PrintSheet";
import { countAnswerStatus } from "../model/answers";
import type { ViewMode } from "./Toolbar";

// 画面上の模範解答の文字色(固定印字と区別する)。印刷では使わない(黒)。
const ANSWER_COLOR = "#1f4e9c";
import { Toolbar } from "./Toolbar";
import { TreePane } from "./TreePane";
import { DetailPane } from "./DetailPane";
import { CanvasControls } from "./CanvasControls";

// PDF送信前のクライアント側サイズ上限(サーバーと同じ3MB)。無駄な送信を避ける。
// Vercel関数のリクエストボディ上限4.5MBを base64(1.33倍)で割った値が根拠。
// これを超えたPDFは画像として焼き直してから送る(src/pdf/rasterize.ts)。
const MAX_PDF_BYTES = 3 * 1024 * 1024;
// AI抽出のオプトイン確認文言(要件: AI抽出は明示同意)。
// 送信先はビルド時に埋め込むプロバイダ(__EXTRACT_PROVIDER__ = サーバー側 EXTRACT_PROVIDER と同値)で切替。
// 当サービス側(Vercel関数)はステートレスでPDFを保存・記録しない(両プロバイダ共通)。
// - anthropic: プライバシードキュメントで確認済み(2026-07)。商用APIの入出力は
//   デフォルトで学習に不使用・受領から30日以内に自動削除。
// - gemini: 公式ドキュメントで確認済み(2026-08)。有料APIの入出力は学習に不使用。
//   PDFはリクエスト同梱(inline)でファイル保存されず、APIログは最大55日で自動削除。
// typeof ガード: define 未適用の実行環境(設定リロード前の dev サーバー等)でも
// ReferenceError にせず anthropic 側の文言へフォールバックする。
const EXTRACT_PROVIDER =
  typeof __EXTRACT_PROVIDER__ !== "undefined" ? __EXTRACT_PROVIDER__ : "anthropic";
const OPT_IN_CONFIRM =
  EXTRACT_PROVIDER === "gemini"
    ? "選択したPDFをAI解析のため外部(Google Gemini API)に送信します。\n" +
      "PDFは解析のみに使用され、このサービスのサーバーに保存されることはありません。" +
      "AIの学習に利用されることもありません(API提供元のログも最大55日で自動削除されます)。\n" +
      "いま開いているテストの現在の内容は置き換わります。よろしいですか?"
    : "選択したPDFをAI解析のため外部(Anthropic API)に送信します。\n" +
      "PDFは解析のみに使用され、このサービスのサーバーに保存されることはありません。" +
      "AIの学習に利用されることもありません(API提供元でも受信から30日以内に自動削除されます)。\n" +
      "いま開いているテストの現在の内容は置き換わります。よろしいですか?";

// 抽出が失敗したときに先生へ出す文言。種別ごとに「次にとる行動」が違う。
// どのケースでも最後に手動作成へ導く: エディタは単体で解答用紙を作れる作りなので
// (要件§1「人間が必ず直せる」)、抽出の失敗はこのサービスの失敗ではない。
// ここで手が止まると、その先生はそのまま帰ってしまう。
// ただし「この問題用紙は非対応」と読める言い方はしない: parse も含め再試行で通る
// ことが実際に多く、対応外だと受け取られると試す前に諦められてしまう。
const FAILURE_MESSAGE: Record<string, string> = {
  config: "サービス側の設定に問題があるため、いまは自動作成をご利用いただけません。時間をおいてお試しください。",
  upstream: "AIの読み取りが混み合っているようです。もう一度お試しいただくと成功することがあります。",
  parse: "AIの読み取りがうまくいきませんでした。もう一度お試しいただくと成功することがあります。",
};
const FAILURE_FALLBACK = "自動作成に失敗しました。もう一度お試しください。";
// 焼き直しても収まらないケース。原因はサイズではなくページ数なので、そう伝える。
const TOO_LARGE_MESSAGE =
  "このPDFはページ数が多すぎます。16ページ程度までに分割してからお試しください。";
const UNREADABLE_MESSAGE = "このPDFを読み取れませんでした。別のPDFでお試しください。";
const FAILURE_MANUAL_HINT =
  "解答用紙は手動でも作成できます。左の「＋ ブロックを追加」から、問と解答欄を追加していってください。";

// 計測に残す失敗の分類。サーバーが返す種別(src/server/extractError.ts)だけを採り、
// 知らない値は unknown に倒す(応答の文字列をそのまま記録に流さない)。
const SERVER_FAILURE_CODES: readonly string[] = ["config", "upstream", "parse"];
const isFailureCode = (v: unknown): v is ExtractFailureCode =>
  typeof v === "string" && SERVER_FAILURE_CODES.includes(v);

// /api/extract が返すコール毎の usage のうち、コスト計測に使う数値だけを受ける。
interface ExtractCallUsage {
  input_tokens?: number;
  cache_read_input_tokens?: number;
  output_tokens?: number;
}

// File を data:プレフィックスなしの base64 に変換する。
const toBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

// バイト列を base64 に変換する。btoa は引数長に上限があるため小分けにして渡す。
const bytesToBase64 = (bytes: Uint8Array): string => {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
};

// 焼き直しても上限に収まらなかった(≒ページ数が多すぎる)ことを表す。
class PdfTooLargeError extends Error {}

/**
 * 送信するPDFを用意する。上限以内ならそのまま送り、超えたときだけ画像に焼き直す。
 * 常に焼かないのは、文字埋め込みPDFのテキストレイヤーを失うと精度が落ちるため
 * (実測では Anthropic 経路で F1 0.97 → 0.56。src/pdf/rasterize.ts の冒頭コメント参照)。
 */
const preparePdf = async (file: File): Promise<string> => {
  if (file.size <= MAX_PDF_BYTES) return toBase64(file);
  const { rasterizePdf } = await import("../pdf/rasterize");
  const raster = await rasterizePdf(await file.arrayBuffer());
  if (raster.byteLength > MAX_PDF_BYTES) throw new PdfTooLargeError();
  return bytesToBase64(raster);
};

// 表示ズームのクランプ(0.5〜2.0、0.1刻み)。ズームのロジックは App に集約する。
const clampZoom = (z: number) => Math.min(2, Math.max(0.5, Math.round(z * 10) / 10));

export default function App() {
  // エディタは 1 件のテスト(/tests/:id)の上で動く。doc と config はそのテストの一部。
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { store, ready: storeReady } = useTestStore();
  const { userId } = useSession();
  const [status, setStatus] = useState<"loading" | "ready" | "missing">("loading");
  // 保存の状態。失敗中は下書きを端末に退避し、復帰したら送り直す。
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed">("saved");
  // フィードバックカード。印刷後はこのブラウザで 1 回だけ、常設ボタンは何度でも。
  // ただし「サンプルを試しただけ」の印刷では出さない(その 1 回は、自分の解答用紙を
  // 作った瞬間のために取っておく)。判定に使う情報をここで控える。
  const [feedback, setFeedback] = useState<FeedbackTrigger | null>(null);
  const testMeta = useRef<{ createdAt: string; updatedAt: string } | null>(null);
  const editedInSession = useRef(false);

  const [doc, dispatch] = useReducer(docReducer, undefined, emptyDoc);
  const [sel, setSel] = useState<string | null>(null);
  const [config, setConfig] = useState<LayoutConfig>(defaultLayoutConfig);
  const [aiState, setAiState] = useState<"idle" | "running" | "done">("idle");
  // 生徒用 / 模範解答の表示。保存しない(開いた直後は必ず生徒用)。印刷は表示中の側を出す。
  const [viewMode, setViewMode] = useState<ViewMode>("student");
  const showAnswers = viewMode === "answers";
  // 抽出の失敗はアラートではなく画面に残す(押した瞬間に消えると読み返せない)。
  const [aiError, setAiError] = useState<string | null>(null);
  const [xlsxState, setXlsxState] = useState<"idle" | "running">("idle");
  const [xlsxError, setXlsxError] = useState<string | null>(null);
  const [pdfState, setPdfState] = useState<"idle" | "running">("idle");
  const [pdfError, setPdfError] = useState<string | null>(null);

  // 開いているテストを読み込む。存在しなければ管理画面へ戻す。
  // 前回保存できずに残った下書きの方が新しければ、そちらを採用する。
  useEffect(() => {
    if (!store) return;
    let cancelled = false;
    setStatus("loading");
    void store
      .get(id)
      .then((t) => {
        if (cancelled) return;
        if (!t) {
          setStatus("missing");
          return;
        }
        testMeta.current = { createdAt: t.createdAt, updatedAt: t.updatedAt };
        editedInSession.current = false;
        const picked = pickNewer(t, loadDraft(id));
        dispatch({ type: "loadDoc", doc: picked.doc });
        setConfig(picked.config);
        // 下書きを採ったなら未保存扱いにして、次の保存で送り直す。
        setSaveState(picked.fromDraft ? "failed" : "saved");
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("missing");
      });
    return () => {
      cancelled = true;
    };
  }, [id, store]);

  useEffect(() => {
    if (status === "missing") navigate("/app", { replace: true, state: { notFound: true } });
  }, [status, navigate]);

  // 「テストを開いた」は管理画面のボタンではなくここで出す(URL 直打ちや再読込でも
  // 取りこぼさない)。同じテストでは 1 回だけ = ログインで store が差し替わっても
  // 二重に数えない。
  const openedLogged = useRef<string | null>(null);
  useEffect(() => {
    if (status !== "ready" || openedLogged.current === id) return;
    openedLogged.current = id;
    logEvent("test_opened", undefined, { testId: id, userId });
  }, [status, id, userId]);
  // 既定ズームは 0.5(A3 ≈ 420mm × 3.78px/mm × 0.5 ≈ 794px)で中央ペインに全紙が
  // 余裕を持って収まる。zoom=1.0 は実寸(96px/inch のリファレンスディスプレイ)。
  const [zoom, setZoom] = useState(0.5);

  // 表示専用ズーム(要件§5.1)。ctrl/cmd+ホイールで±0.1。
  // React の onWheel は passive で preventDefault が効かないため、ネイティブに非passiveで張る。
  const centerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = centerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setZoom((z) => clampZoom(z + (e.deltaY < 0 ? 0.1 : -0.1)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // F10: 画面も印刷と同一の printScale(1unit=0.05mm)でレイアウトする(WYSIWYG)。
  // 表示は unit → px 変換(unit × 0.05mm × PX_PER_MM × zoom)で SVG 外形に px を与える。
  const scale = useMemo(() => printScale(config.cellSizeMm), [config.cellSizeMm]);
  const layout = useMemo(
    () => layoutSheet(doc, config, scale, { showAnswers }),
    [doc, config, scale, showAnswers],
  );

  const paper = PAPERS[config.paperSize];
  const overflow = layout.meta.overflow.exceeded;

  // 印刷時に添える紙面の要約。設定と規模の数値だけで、ラベルや文章は含めない。
  // beforeprint の購読を張り直さずに最新値を読めるよう ref に映す。
  const printProps = useMemo<PrintProps>(
    () => ({
      paper_size: config.paperSize,
      cell_mm: config.cellSizeMm,
      rubric_on: config.showRubricBoxes,
      rubric_count: config.rubricCategories.length,
      sections: doc.sections.length,
      blocks: doc.sections.reduce(
        (n, s) => n + flattenLeaves(s.questions).filter((l) => l.q.block?.type !== "break").length,
        0,
      ),
      columns: layout.meta.totalColumns,
      overflow,
      show_points: config.showPoints ?? false,
      rubric_band: config.showRubricBoxes ? config.rubricBandMode ?? "columns" : "off",
      kanten_totals: config.showKantenTotals ?? false,
      title_size: config.titleSize ?? "m",
      name_size: config.nameSize ?? "m",
      answers: showAnswers,
    }),
    [config, doc, layout, overflow, showAnswers],
  );
  const printPropsRef = useRef(printProps);
  useEffect(() => {
    printPropsRef.current = printProps;
  }, [printProps]);

  // 出力ファイルの保存。ファイル名は印刷の document.title と同じ規則(模範解答側は「(模範解答)」付き)。
  const saveFile = (data: BlobPart, type: string, ext: string) => {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${doc.title || "解答用紙"}${showAnswers ? "(模範解答)" : ""}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  // Excel 出力: 表示中の側(生徒用 / 模範解答)の紙面を .xlsx にしてダウンロードする。
  // ExcelJS(約 1MB)は必要になるまで読まない。
  const exportXlsx = async () => {
    setXlsxState("running");
    setXlsxError(null);
    try {
      const { buildXlsx } = await import("../render/xlsx/workbook");
      const buf = await buildXlsx(doc, config, { showAnswers });
      saveFile(buf as BlobPart, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx");
      logEvent("export_xlsx", printPropsRef.current, { testId: id, userId });
    } catch (err) {
      console.error(err);
      setXlsxError("Excel ファイルを作れませんでした。時間をおいてもう一度お試しください。");
    } finally {
      setXlsxState("idle");
    }
  };

  // PDF 出力: 表示中の側の紙面を印刷と同じ実寸の 1 ページ PDF にしてダウンロードする。
  // PDF の描画層と同梱フォント(約 2.8MB)は必要になるまで読まない。
  const exportPdf = async () => {
    setPdfState("running");
    setPdfError(null);
    try {
      const [{ buildPdf }, { loadPdfFont }] = await Promise.all([
        import("../render/pdf/document"),
        import("../render/pdf/font"),
      ]);
      const { bytes } = await buildPdf(doc, config, { showAnswers, fontBytes: await loadPdfFont() });
      saveFile(bytes as BlobPart, "application/pdf", "pdf");
      logEvent("export_pdf", printPropsRef.current, { testId: id, userId });
    } catch (err) {
      console.error(err);
      setPdfError("PDF ファイルを作れませんでした。時間をおいてもう一度お試しください。");
    } finally {
      setPdfState("idle");
    }
  };

  // unit → 画面 px。0.05mm/unit × PX_PER_MM × zoom。
  const toPx = (v: number) => `${v * 0.05 * PX_PER_MM * zoom}px`;
  // 余白込みの全紙カード寸法(paper mm × PX_PER_MM × zoom)。
  const cardW = paper.w * PX_PER_MM * zoom;
  const cardH = paper.h * PX_PER_MM * zoom;
  // シート内容域はカード内で marginMm ぶんインセットする(印刷の .print-sheet padding と一致)。
  const marginPx = DIMS.marginMm * PX_PER_MM * zoom;

  // 模範解答側の集計(未入力・超過)。ツールバーに出す。
  const answerStatus = useMemo(() => countAnswerStatus(doc.sections), [doc]);

  const selNode = useMemo(
    () => (sel ? doc.sections.map((s) => findQ(s.questions, sel)).find(Boolean) ?? null : null),
    [doc, sel],
  );

  const setConfigPatch = (patch: Partial<LayoutConfig>) => setConfig((c) => ({ ...c, ...patch }));

  // doc / config の変更を 500ms デバウンスしてテストへ自動保存する。
  // 読み込みが済むまでは走らせない(プレースホルダで実データを上書きしないため)。
  useEffect(() => {
    if (status !== "ready" || !store) return;
    const t = setTimeout(() => {
      setSaveState("saving");
      editedInSession.current = true;
      void store
        .save(id, { doc, config })
        .then(() => {
          clearDraft(id);
          setSaveState("saved");
        })
        .catch(() => {
          // 編集を失わせない。通信が戻ったら再送する。
          saveDraft(id, { doc, config, updatedAt: new Date().toISOString() });
          setSaveState("failed");
        });
    }, 500);
    return () => clearTimeout(t);
  }, [doc, config, status, id, store]);

  // 通信が戻ったら、失敗したままの内容を送り直す。
  useEffect(() => {
    if (status !== "ready" || !store) return;
    const retry = () => {
      if (saveState !== "failed") return;
      setSaveState("saving");
      void store
        .save(id, { doc, config })
        .then(() => {
          clearDraft(id);
          setSaveState("saved");
        })
        .catch(() => setSaveState("failed"));
    };
    window.addEventListener("online", retry);
    const timer = setInterval(retry, 30000);
    return () => {
      window.removeEventListener("online", retry);
      clearInterval(timer);
    };
  }, [status, store, id, doc, config, saveState]);

  // 未保存のまま閉じようとしたら警告する。
  useEffect(() => {
    if (saveState === "saved") return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [saveState]);

  // 印刷/PDF保存時のヘッダ・ファイル名は document.title を使う。印刷中だけ解答用紙の
  // タイトルに差し替え、印刷後に元へ戻す(印刷ボタン・Cmd+P どちらでも効くよう購読方式)。
  // 計測("print")もこの購読に相乗り: ツールバーの印刷ボタン以外(Cmd+P・
  // ブラウザメニュー)からの印刷も取りこぼさないため、window の beforeprint を単一の
  // 計測ポイントにする(onPrint 単体だと打鍵経由の印刷が漏れる)。
  useEffect(() => {
    const original = document.title;
    const onBefore = () => {
      logEvent("print", printPropsRef.current, { testId: id, userId });
      // 模範解答入り(正解シート)は PDF のファイル名で見分けられるよう印を付ける。
      if (doc.title) document.title = showAnswers ? `${doc.title}(模範解答)` : doc.title;
    };
    const onAfter = () => {
      document.title = original;
      // 印刷ダイアログが閉じた=作業の区切り。まだ聞いていなければ 1 回だけ聞く。
      // 表示した時点で記録する(送信でも閉じるでも再表示しない)。
      // 読み込み中はカードを描画しないので、記録だけ進めない(聞かずに聞いた扱いを防ぐ)。
      if (status !== "ready" || hasAskedFeedback()) return;
      // サンプルを試しただけの印刷では出さない(1 回きりの枠を使い切らせない)。
      const meta = testMeta.current;
      const trial =
        isTestFromSamplePdf(id) ||
        (!!meta && isUntouchedSeededSample({ id, ...meta }, seededSampleId(), editedInSession.current));
      if (trial) return;
      markFeedbackAsked(new Date().toISOString());
      logAnalyticsEvent("feedback_shown", { trigger: "after_print" });
      setFeedback("after_print");
    };
    window.addEventListener("beforeprint", onBefore);
    window.addEventListener("afterprint", onAfter);
    return () => {
      window.removeEventListener("beforeprint", onBefore);
      window.removeEventListener("afterprint", onAfter);
    };
  }, [doc.title, id, status, userId, showAnswers]);

  // ブロック追加後、新規ブロックを自動選択する(mock: addBlock 後の setSel(nq.id))。
  // reducer が id を生成するため、追加対象 section を控えて反映後に末尾を選ぶ。
  const pendingSelectSection = useRef<number | null>(null);
  useEffect(() => {
    const si = pendingSelectSection.current;
    if (si === null) return;
    pendingSelectSection.current = null;
    const qs = doc.sections[si]?.questions;
    if (qs && qs.length) setSel(qs[qs.length - 1].id);
  }, [doc]);
  const addBlock = (si: number) => {
    pendingSelectSection.current = si;
    dispatch({ type: "addBlock", sectionIndex: si });
  };
  const addBreak = (si: number) => {
    pendingSelectSection.current = si;
    dispatch({ type: "addBreak", sectionIndex: si });
  };

  // 「PDFから自動作成」: 選択されたPDFを /api/extract に送り、抽出結果を importExtraction → loadDoc。
  // オプトイン確認 → PDF準備(上限超過なら焼き直し) → POST → ステータス別エラー処理。
  const runAI = (file: File) => {
    if (!window.confirm(OPT_IN_CONFIRM)) return;
    // 計測: 1 回の抽出につき、成否が確定してから 1 行だけ残す(コストの実測)。
    // PDF の中身・ファイル名は送らない。バイト数と所要時間だけ。
    const startedAt = Date.now();
    const pdfBytes = file.size;
    const logFailure = (reason: ExtractFailureCode) =>
      logEvent(
        "ai_extract",
        { status: "error", reason, duration_ms: Date.now() - startedAt, pdf_bytes: pdfBytes },
        { testId: id, userId },
      );

    setAiState("running");
    setAiError(null);
    logAnalyticsEvent("pdf_upload");
    // 応答を受け取る前に落ちたら network。以降は分岐で上書きする。
    let failure: ExtractFailureCode = "network";
    // note で配っているサンプルPDFかどうかをこの場で判定して控える(送信はしない)。
    void file
      .arrayBuffer()
      .then((bytes) => isSamplePdf(bytes))
      .then((sample) => {
        if (sample) markTestFromSamplePdf(id);
      })
      .catch(() => {
        // 判定できなくても抽出は続ける
      });
    preparePdf(file)
      .catch((err: unknown) => {
        // 送信前の失敗。fetch まで到達していないので network とは区別する。
        failure = err instanceof PdfTooLargeError ? "too_large" : "unknown";
        throw new Error(err instanceof PdfTooLargeError ? TOO_LARGE_MESSAGE : UNREADABLE_MESSAGE);
      })
      .then((pdf) =>
        fetch("/api/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pdf, filename: file.name }),
        }),
      )
      .then(async (res) => {
        if (!res.ok) {
          if (res.status === 413) {
            failure = "too_large";
            throw new Error(TOO_LARGE_MESSAGE);
          }
          const body = (await res.json().catch(() => null)) as { reason?: string } | null;
          failure = isFailureCode(body?.reason) ? body.reason : "unknown";
          throw new Error(FAILURE_MESSAGE[body?.reason ?? ""] ?? FAILURE_FALLBACK);
        }
        // 応答は受け取れた。ここから先の失敗は読み取り側の問題。
        failure = "unknown";
        const body = (await res.json()) as {
          extraction: ExtractionResult;
          usage?: ExtractCallUsage[];
          provider?: string;
          model?: string;
        };
        dispatch({ type: "loadDoc", doc: importExtraction(body.extraction) });
        setAiState("done");
        const usage = body.usage ?? [];
        const sum = (pick: (u: ExtractCallUsage) => number | undefined) =>
          usage.reduce((n, u) => n + (pick(u) ?? 0), 0);
        logEvent(
          "ai_extract",
          {
            status: "ok",
            provider: body.provider ?? null,
            model: body.model ?? null,
            calls: usage.length,
            input_tokens: sum((u) => u.input_tokens),
            cache_read_tokens: sum((u) => u.cache_read_input_tokens),
            output_tokens: sum((u) => u.output_tokens),
            duration_ms: Date.now() - startedAt,
            pdf_bytes: pdfBytes,
          },
          { testId: id, userId },
        );
      })
      .catch((err: unknown) => {
        setAiState("idle");
        const head = err instanceof Error ? err.message : FAILURE_FALLBACK;
        setAiError(`${head}\n${FAILURE_MANUAL_HINT}`);
        logFailure(failure);
      });
  };

  if (status !== "ready" || !storeReady) {
    return (
      <div
        style={{
          height: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#efede7",
          color: "#8a8578",
          fontFamily: "'Hiragino Sans','Yu Gothic',sans-serif",
          fontSize: 13,
        }}
      >
        読み込み中…
      </div>
    );
  }

  return (
    <>
    <div
      className="editor-chrome"
      style={{
        height: "100vh",
        display: "flex",
        flexDirection: "column",
        fontFamily: "'Hiragino Sans','Yu Gothic',sans-serif",
        color: "#1f1d1a",
        background: "#efede7",
      }}
    >
      <Toolbar
        title={doc.title}
        onTitle={(t) => dispatch({ type: "setTitle", title: t })}
        nameText={doc.nameText ?? ""}
        onNameText={(t) => dispatch({ type: "setNameText", nameText: t })}
        config={config}
        onConfig={setConfigPatch}
        aiState={aiState}
        onRunAI={runAI}
        onBack={() => navigate("/app")}
        saveState={saveState}
        onPrint={() => window.print()}
        onExportXlsx={exportXlsx}
        xlsxState={xlsxState}
        onExportPdf={exportPdf}
        pdfState={pdfState}
        viewMode={viewMode}
        onViewMode={setViewMode}
        answerStatus={answerStatus}
      />

      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        <TreePane
          sections={doc.sections}
          sel={sel}
          onSelect={setSel}
          onMove={(id, dir) => dispatch({ type: "moveNode", id, dir })}
          onSectionLabel={(index, label) => dispatch({ type: "updateSectionLabel", index, label })}
          onMoveSection={(index, dir) => dispatch({ type: "moveSection", index, dir })}
          onRemoveSection={(index) => {
            // 中身(改行以外のブロック)がある大問だけ、件数を見せて確かめてから消す。
            const section = doc.sections[index];
            const n = countAnswerBlocks(section.questions);
            if (n > 0 && !window.confirm(`大問${section.label}を削除します。中のブロック ${n} 個も一緒に消えます。`)) return;
            if (sel && findQ(section.questions, sel)) setSel(null);
            dispatch({ type: "removeSection", index });
          }}
          onAddBlock={addBlock}
          onAddBreak={addBreak}
          onAddSection={() => dispatch({ type: "addSection" })}
          viewMode={viewMode}
        />

        {/* 中央: 紙。外側は浮かぶ操作(ズーム・ご意見)の基準、内側がスクロール領域。 */}
        <div style={{ flex: 1, minWidth: 0, position: "relative", display: "flex" }}>
        <div
          ref={centerRef}
          style={{
            flex: 1,
            overflow: "auto",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: 20,
          }}
          onClick={() => setSel(null)}
        >
          {aiError && (
            <div
              role="alert"
              style={{
                marginBottom: 10,
                maxWidth: 620,
                fontSize: 13,
                color: "#8a1f1f",
                background: "#fdf0f0",
                border: "1px solid #e7c2c2",
                borderRadius: 6,
                padding: "10px 14px",
                lineHeight: 1.8,
                whiteSpace: "pre-wrap",
                display: "flex",
                alignItems: "start",
                gap: 10,
              }}
            >
              <span style={{ flex: 1 }}>{aiError}</span>
              <button
                onClick={() => setAiError(null)}
                aria-label="閉じる"
                style={{ background: "none", border: "none", cursor: "pointer", color: "#8a1f1f", fontSize: 15, lineHeight: 1 }}
              >
                ×
              </button>
            </div>
          )}
          {([["xlsx-error", xlsxError], ["pdf-error", pdfError]] as const).map(([testId, message]) =>
            message && (
              <div
                key={testId}
                role="alert"
                data-testid={testId}
                style={{
                  marginBottom: 10,
                  fontSize: 12,
                  color: "#8a1f1f",
                  background: "#fdf0f0",
                  border: "1px solid #e7c2c2",
                  borderRadius: 6,
                  padding: "6px 12px",
                }}
              >
                {message}
              </div>
            ),
          )}
          {overflow && (
            <div
              style={{
                marginBottom: 10,
                fontSize: 12,
                color: "#8a1f1f",
                background: "#fdf0f0",
                border: "1px solid #e7c2c2",
                borderRadius: 6,
                padding: "6px 12px",
              }}
            >
              {config.paperSize}に収まりません。用紙を大きくするか、内容を調整してください。
            </div>
          )}
          {showAnswers && (
            <div
              data-testid="answers-banner"
              style={{
                marginBottom: 8,
                fontSize: 12,
                color: "#1f4e9c",
                background: "#eef3fb",
                border: "1px solid #c5d3ea",
                borderRadius: 6,
                padding: "5px 12px",
              }}
            >
              模範解答を表示中。このまま印刷すると模範解答入り(採点用)になります。
            </div>
          )}
          <div style={{ fontSize: 11, color: "#999", marginBottom: 6 }}>
            {config.paperSize}・{paper.w}×{paper.h}mm ・ 1マス{config.cellSizeMm}mm ・ 列高{layout.meta.H}マス ・ 網掛け=知識・技能
          </div>
          {/* F10 Item 2: 余白込みの全紙カード(paper mm × PX_PER_MM × zoom)。白地で
              シート内容域は marginMm ぶんインセットして絶対配置する(印刷の .print-sheet
              padding と一致=WYSIWYG)。SVGインクは toPx で unit→px 変換する。
              overflow(B4 に case01 が横にはみ出す等)時は内容がカードを越えて見える。 */}
          <div
            style={{
              position: "relative",
              width: cardW,
              height: cardH,
              marginInline: "auto",
              flexShrink: 0,
              background: "#fff",
              boxShadow: "0 2px 14px rgba(0,0,0,.14)",
              border: overflow ? "2px dashed #c43c3c" : "1px solid #d5d0c4",
              boxSizing: "border-box",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ position: "absolute", top: marginPx, right: marginPx }}>
              <SheetView
                layout={layout}
                line={scale.line}
                toUnit={toPx}
                selectedId={sel}
                onSelect={setSel}
                answerColor={ANSWER_COLOR}
              />
            </div>
          </div>
        </div>
        <CanvasControls
          zoom={zoom}
          onZoomStep={(d) => setZoom((z) => clampZoom(z + d))}
          onZoomReset={() => setZoom(1)}
          onFeedback={() => {
            logAnalyticsEvent("feedback_shown", { trigger: "manual" });
            setFeedback("manual");
          }}
        />
        </div>

        <DetailPane
          node={selNode}
          viewMode={viewMode}
          onUpdate={(id, patch) => dispatch({ type: "update", id, label: patch.label, block: patch.block })}
          onAddChild={(id) => dispatch({ type: "addChild", id })}
          onMakeParent={(id) => dispatch({ type: "makeParent", id })}
          onRemove={(id) => {
            dispatch({ type: "removeNode", id });
            setSel(null);
          }}
        />
      </div>
    </div>
    {feedback && (
      <FeedbackCard trigger={feedback} testId={id} onClose={() => setFeedback(null)} />
    )}
    <PrintSheet doc={doc} config={config} showAnswers={showAnswers} />
    </>
  );
}
