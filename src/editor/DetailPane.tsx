import type { Answer, Block, QNode, SizeStep, WidthFactor } from "../model/types";
import { roundPoints, sumPoints } from "../model/points";
import { answerMarks, answerOf, answerParts, compositionSlots } from "../model/answers";
import { TYPES } from "./TreePane";
import type { ViewMode } from "./Toolbar";

const inp = {
  display: "block",
  width: "100%",
  marginTop: 3,
  border: "1px solid #ccc6b8",
  borderRadius: 5,
  padding: "5px 8px",
  fontSize: 13,
  background: "#fff",
  boxSizing: "border-box" as const,
};

type Props = {
  node: QNode | null;
  viewMode: ViewMode;
  onUpdate: (id: string, patch: { label?: string; block?: Partial<Block> }) => void;
  onAddChild: (id: string) => void;
  onMakeParent: (id: string) => void;
  onRemove: (id: string) => void;
};

// 入力値 → 配点。空欄は未設定(null)、それ以外は非負・小数 2 桁までに丸める。
const toPoints = (v: string): number | null => {
  if (v.trim() === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return roundPoints(n);
};

// 「使用 / 上限」の字数表示。超過は赤字。
function Count({ used, limit }: { used: number; limit: number }) {
  const over = used > limit;
  return (
    <span data-over={over || undefined} style={{ marginLeft: 6, fontSize: 11, color: over ? "#9b1c1c" : "#999" }}>
      {used} / {limit}字{over ? "(超過)" : ""}
    </span>
  );
}

// 模範解答の入力欄。種類ごとに専用の形(区切りのルールを覚えずに済むようにする)。
// 入力は生徒記入部分だけ(書き出し・末尾の固定文字は含めない)。
function AnswerFields({ node, block, onUpdate }: { node: QNode; block: Block; onUpdate: Props["onUpdate"] }) {
  const a = answerOf(block);
  const patch = (p: Partial<Answer>) => onUpdate(node.id, { block: { answer: { ...a, ...p } } });
  const [part0, part1] = answerParts(block);
  const box = (label: string, over: boolean, child: React.ReactNode) => (
    <label style={{ display: "block" }}>
      <span style={{ color: over ? "#9b1c1c" : undefined }}>{label}</span>
      {child}
    </label>
  );
  const ta = (over: boolean) => ({ ...inp, minHeight: 64, resize: "vertical" as const, borderColor: over ? "#c43c3c" : inp.border.split(" ")[2] });
  return (
    <div
      data-testid="answer-fields"
      style={{ background: "#eef3fb", border: "1px solid #c5d3ea", borderRadius: 6, padding: "8px 8px 10px", display: "flex", flexDirection: "column", gap: 8 }}
    >
      <div style={{ fontSize: 11, color: "#1f4e9c", fontWeight: 600 }}>模範解答</div>
      {block.type === "cells" && (
        box(
          "解答(固定文字は除く)",
          part0.used > (part0.limit ?? Infinity),
          <>
            <Count used={part0.used} limit={part0.limit!} />
            <textarea aria-label="模範解答" value={a.text} onChange={(e) => patch({ text: e.target.value })} style={ta(part0.used > part0.limit!)} />
          </>,
        )
      )}
      {block.type === "composition" && (
        box(
          "解答(改行は次の行の先頭へ送ります)",
          part0.used > part0.limit!,
          <>
            <Count used={compositionSlots(a.text, block.colLen ?? 20).length} limit={part0.limit!} />
            <textarea aria-label="模範解答" value={a.text} onChange={(e) => patch({ text: e.target.value })} style={ta(part0.used > part0.limit!)} />
          </>,
        )
      )}
      {block.type === "box" && (
        box(
          "解答(枠に収まる大きさで印字します)",
          false,
          <textarea aria-label="模範解答" value={a.text} onChange={(e) => patch({ text: e.target.value })} style={ta(false)} />,
        )
      )}
      {block.type === "endpoints" && (
        <>
          {box(
            "始め",
            part0.used > part0.limit!,
            <>
              <Count used={part0.used} limit={part0.limit!} />
              <input aria-label="模範解答(始め)" value={a.start} onChange={(e) => patch({ start: e.target.value })} style={{ ...inp, borderColor: part0.used > part0.limit! ? "#c43c3c" : undefined }} />
            </>,
          )}
          {box(
            "終わり",
            part1.used > part1.limit!,
            <>
              <Count used={part1.used} limit={part1.limit!} />
              <input aria-label="模範解答(終わり)" value={a.end} onChange={(e) => patch({ end: e.target.value })} style={{ ...inp, borderColor: part1.used > part1.limit! ? "#c43c3c" : undefined }} />
            </>,
          )}
        </>
      )}
      {block.type === "choice" && (
        <div>
          <span>記号(解答数ぶん)</span>
          <div style={{ display: "flex", gap: 4, marginTop: 3, flexWrap: "wrap" }}>
            {answerMarks(block).map((m, i) => (
              <input
                key={i}
                aria-label={`模範解答 ${i + 1}つ目`}
                value={m}
                maxLength={1}
                onChange={(e) => {
                  const marks = answerMarks(block);
                  marks[i] = [...e.target.value].slice(0, 1).join("");
                  patch({ marks });
                }}
                style={{ ...inp, width: 34, marginTop: 0, textAlign: "center" }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function DetailPane({ node, viewMode, onUpdate, onAddChild, onMakeParent, onRemove }: Props) {
  const block = node?.block;
  return (
    <div
      style={{
        width: 230,
        background: "#faf9f6",
        borderLeft: "1px solid #ddd8cc",
        padding: 12,
        overflowY: "auto",
      }}
    >
      <div style={{ fontSize: 11, color: "#999", marginBottom: 8 }}>ブロックの詳細</div>
      {!node ? (
        <div style={{ fontSize: 12, color: "#999", lineHeight: 1.7 }}>
          紙面または左の一覧からブロックを選ぶと、ここで編集できます。
        </div>
      ) : block?.type === "break" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 12 }}>
          <div style={{ fontSize: 12, color: "#666", lineHeight: 1.7 }}>
            改行(改列): この位置で次の列に送ります。
          </div>
          <button
            onClick={() => onRemove(node.id)}
            style={{
              background: "none",
              border: "1px solid #d8b1b1",
              color: "#9b1c1c",
              borderRadius: 5,
              padding: "6px",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            このブロックを削除
          </button>
        </div>
      ) : !block ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 12 }}>
          <div style={{ fontSize: 11, color: "#999" }}>親の問(子ブロックをまとめる)</div>
          <label>
            問ラベル
            <input value={node.label} onChange={(e) => onUpdate(node.id, { label: e.target.value })} style={inp} />
          </label>
          <div style={{ color: "#666" }}>配点 {sumPoints(node.children)}(子の合計)</div>
          <button
            onClick={() => onAddChild(node.id)}
            style={{
              background: "#fff",
              border: "1px solid #ccc6b8",
              borderRadius: 5,
              padding: "6px",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            ＋ 子ブロックを追加
          </button>
          <button
            onClick={() => onRemove(node.id)}
            style={{
              background: "none",
              border: "1px solid #d8b1b1",
              color: "#9b1c1c",
              borderRadius: 5,
              padding: "6px",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            この問を削除(子ごと)
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 12 }}>
          {viewMode === "answers" && <AnswerFields node={node} block={block} onUpdate={onUpdate} />}
          {block.low && (
            <div
              style={{
                background: "#fdf0f0",
                border: "1px solid #e7c2c2",
                borderRadius: 5,
                padding: "6px 8px",
                color: "#8a1f1f",
                fontSize: 11,
              }}
            >
              AIの確信度が低い項目です。内容を確認してください。
            </div>
          )}
          <label>
            問ラベル
            <input value={node.label} onChange={(e) => onUpdate(node.id, { label: e.target.value })} style={inp} />
          </label>
          <label>
            解答欄の種類
            <select
              value={block.type}
              onChange={(e) => onUpdate(node.id, { block: { type: e.target.value as Block["type"] } })}
              style={inp}
            >
              {Object.entries(TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            観点(知識・技能は網掛け表示)
            <select
              value={block.kanten}
              onChange={(e) => onUpdate(node.id, { block: { kanten: e.target.value as Block["kanten"] } })}
              style={inp}
            >
              <option value="knowledge">知識・技能</option>
              <option value="thinking">思考・判断・表現</option>
            </select>
          </label>
          <label>
            配点(このブロック全体)
            <input
              type="number"
              min="0"
              step="any"
              placeholder="未設定"
              value={block.points ?? ""}
              onChange={(e) => onUpdate(node.id, { block: { points: toPoints(e.target.value) } })}
              style={inp}
            />
          </label>
          {block.type === "box" && (
            <label>
              枠の高さ(字数換算・既定8)
              <input
                type="number"
                min="1"
                value={block.n}
                onChange={(e) => onUpdate(node.id, { block: { n: +e.target.value || 8 } })}
                style={inp}
              />
            </label>
          )}
          {block.type === "box" && (
            <label>
              枠の幅(同じ幅の枠どうしで列を組みます)
              <select
                value={block.widthFactor ?? 1}
                onChange={(e) => onUpdate(node.id, { block: { widthFactor: +e.target.value as WidthFactor } })}
                style={inp}
              >
                <option value={1}>標準</option>
                <option value={1.5}>広め(1.5倍)</option>
                <option value={2}>2倍</option>
              </select>
            </label>
          )}
          {block.type === "cells" && (
            <label>
              字数
              <input
                type="number"
                min="1"
                value={block.n}
                onChange={(e) => onUpdate(node.id, { block: { n: +e.target.value || 1 } })}
                style={inp}
              />
            </label>
          )}
          {block.type === "endpoints" && (
            <>
              <label>
                始めの字数
                <input
                  type="number"
                  min="1"
                  value={block.nStart ?? 3}
                  onChange={(e) => onUpdate(node.id, { block: { nStart: +e.target.value || 1 } })}
                  style={inp}
                />
              </label>
              <label>
                終わりの字数
                <input
                  type="number"
                  min="1"
                  value={block.nEnd ?? 3}
                  onChange={(e) => onUpdate(node.id, { block: { nEnd: +e.target.value || 1 } })}
                  style={inp}
                />
              </label>
            </>
          )}
          {block.type === "composition" && (
            <>
              <label>
                総字数
                <input
                  type="number"
                  min="1"
                  value={block.n}
                  onChange={(e) => onUpdate(node.id, { block: { n: +e.target.value || 1 } })}
                  style={inp}
                />
              </label>
              <label>
                1行の字数(段落区切り)
                <select
                  value={block.colLen ?? 20}
                  onChange={(e) => onUpdate(node.id, { block: { colLen: +e.target.value as Block["colLen"] } })}
                  style={inp}
                >
                  {[15, 20, 25].map((v) => (
                    <option key={v} value={v}>
                      {v}字
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {block.type === "choice" && (
            <label>
              解答数
              <input
                type="number"
                min="1"
                value={block.count}
                onChange={(e) => onUpdate(node.id, { block: { count: +e.target.value || 1 } })}
                style={inp}
              />
            </label>
          )}
          {(block.type === "cells" || block.type === "box") && (
            <>
              <label>
                書き出しの固定文字
                <input
                  value={block.prefix}
                  onChange={(e) => onUpdate(node.id, { block: { prefix: e.target.value } })}
                  style={inp}
                />
              </label>
              <label>
                末尾の固定文字(例: べからず。)
                <input
                  value={block.suffix}
                  onChange={(e) => onUpdate(node.id, { block: { suffix: e.target.value } })}
                  style={inp}
                />
              </label>
              <label>
                {block.type === "box" ? "固定文字のサイズ(小は 0.5 マスに詰めます)" : "固定文字のサイズ"}
                <select
                  value={block.printSize ?? "m"}
                  onChange={(e) => onUpdate(node.id, { block: { printSize: e.target.value as SizeStep } })}
                  style={inp}
                >
                  <option value="s">小</option>
                  <option value="m">中</option>
                  <option value="l">大</option>
                </select>
              </label>
            </>
          )}
          {block.low && (
            <button
              onClick={() => onUpdate(node.id, { block: { low: false, reviewed: true } })}
              style={{
                background: "#fff",
                border: "1px solid #ccc6b8",
                borderRadius: 5,
                padding: "6px",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              確認済みにする
            </button>
          )}
          <button
            onClick={() => onMakeParent(node.id)}
            style={{
              background: "#fff",
              border: "1px solid #ccc6b8",
              borderRadius: 5,
              padding: "6px",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            子ブロックに分割(①②…)
          </button>
          <button
            onClick={() => onRemove(node.id)}
            style={{
              background: "none",
              border: "1px solid #d8b1b1",
              color: "#9b1c1c",
              borderRadius: 5,
              padding: "6px",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            このブロックを削除
          </button>
        </div>
      )}
    </div>
  );
}
