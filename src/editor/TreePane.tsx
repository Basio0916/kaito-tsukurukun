import { useState } from "react";
import type { BlockType, QNode, SectionNode } from "../model/types";
import { countUnset, roundPoints, sumPoints } from "../model/points";
import { isAnswerEmpty } from "../model/answers";
import type { ViewMode } from "./Toolbar";

// mock の TYPES マップ(表示名)。詳細ペインと共有する。
// break は種類 select に出さない(TreeNode/DetailPane で特別扱い)ため除外する。
export const TYPES: Record<Exclude<BlockType, "break">, string> = {
  choice: "記号",
  cells: "マス目",
  box: "自由枠",
  endpoints: "端点",
  composition: "作文",
};

const arrowBtn = {
  border: "none",
  background: "none",
  cursor: "pointer",
  color: "#999",
  fontSize: 11,
  padding: "0 2px",
  lineHeight: 1,
};

type NodeProps = {
  node: QNode;
  depth: number;
  sel: string | null;
  onSelect: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  viewMode: ViewMode;
};

function TreeNode({ node, depth, sel, onSelect, onMove, viewMode }: NodeProps) {
  const moveCtl = (
    <span style={{ display: "flex", flexDirection: "column", marginLeft: 4 }}>
      <button
        style={arrowBtn}
        title="上へ"
        onClick={(e) => {
          e.stopPropagation();
          onMove(node.id, -1);
        }}
      >
        ↑
      </button>
      <button
        style={arrowBtn}
        title="下へ"
        onClick={(e) => {
          e.stopPropagation();
          onMove(node.id, 1);
        }}
      >
        ↓
      </button>
    </span>
  );

  if (node.children && node.children.length) {
    return (
      <div>
        <div
          onClick={() => onSelect(node.id)}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 12,
            fontWeight: 600,
            padding: "3px 6px",
            paddingLeft: 6 + depth * 12,
            color: "#444",
            cursor: "pointer",
            background: sel === node.id ? "#f1e2e2" : "transparent",
            borderRadius: 4,
          }}
        >
          <span>
            {node.label} <span style={{ color: "#aaa", fontWeight: 400 }}>(親)</span>
          </span>
          {moveCtl}
        </div>
        {node.children.map((c) => (
          <TreeNode key={c.id} node={c} depth={depth + 1} sel={sel} onSelect={onSelect} onMove={onMove} viewMode={viewMode} />
        ))}
      </div>
    );
  }
  const b = node.block!;
  // 改行(改列)は種類テキストを持たず、破線区切りの淡色行として描く(選択・↑↓は可能)。
  if (b.type === "break") {
    return (
      <div
        onClick={() => onSelect(node.id)}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "4px 6px",
          paddingLeft: 6 + depth * 12,
          fontSize: 11,
          cursor: "pointer",
          color: "#aaa",
          background: sel === node.id ? "#f1e2e2" : "transparent",
          borderRadius: 4,
          borderLeft: "3px solid transparent",
        }}
      >
        <span style={{ letterSpacing: 1 }}>── 改行 ──</span>
        {moveCtl}
      </div>
    );
  }
  return (
    <div
      onClick={() => onSelect(node.id)}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "4px 6px",
        paddingLeft: 6 + depth * 12,
        fontSize: 12,
        cursor: "pointer",
        background: sel === node.id ? "#f1e2e2" : "transparent",
        borderRadius: 4,
        borderLeft: b.low ? "3px solid #c43c3c" : "3px solid transparent",
      }}
    >
      <span>
        {node.label}
        {viewMode === "answers" && isAnswerEmpty(b) && (
          <span
            title="模範解答が未入力"
            style={{ marginLeft: 6, fontSize: 10, color: "#9b6b1c", border: "1px solid #d9c39a", borderRadius: 3, padding: "0 3px" }}
          >
            未
          </span>
        )}
      </span>
      <span style={{ display: "flex", alignItems: "center" }}>
        <span style={{ color: "#999" }}>
          {b.kanten === "thinking" ? "思 " : ""}
          {TYPES[b.type]}
          {b.n ? ` ${b.n}` : ""}
          {b.type === "choice" ? ` ×${b.count}` : ""}
        </span>
        {moveCtl}
      </span>
    </div>
  );
}

// 大問ヘッダ。「大問」接頭辞は固定表示で維持し、ラベル部分だけクリックで
// インライン編集する(誤操作しにくいよう、常時 input でなくクリック開始方式)。
// 右端に大問の削除 × と、大問単位の上下移動 ↑↓。
type SectionHeaderProps = {
  section: SectionNode;
  index: number;
  count: number;
  onLabel: (index: number, label: string) => void;
  onMove: (index: number, dir: -1 | 1) => void;
  onRemove: (index: number) => void;
};

function SectionHeader({ section, index, count, onLabel, onMove, onRemove }: SectionHeaderProps) {
  const total = sumPoints(section.questions);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(section.label);
  const [removeHover, setRemoveHover] = useState(false);

  const commit = () => {
    setEditing(false);
    const v = draft.trim();
    if (v && v !== section.label) onLabel(index, v);
    else setDraft(section.label);
  };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        borderBottom: "1px solid #ddd8cc",
        padding: "2px 0",
      }}
    >
      <span style={{ fontFamily: "serif", fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center" }}>
        大問
        {editing ? (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              else if (e.key === "Escape") {
                setDraft(section.label);
                setEditing(false);
              }
            }}
            style={{
              width: 40,
              fontFamily: "serif",
              fontSize: 14,
              fontWeight: 600,
              border: "1px solid #c9b8b8",
              borderRadius: 3,
              padding: "0 3px",
            }}
          />
        ) : (
          <span
            onClick={() => {
              setDraft(section.label);
              setEditing(true);
            }}
            title="クリックで大問名を編集"
            style={{ cursor: "text" }}
          >
            {section.label}
          </span>
        )}
        <span style={{ fontFamily: "inherit", fontSize: 11, fontWeight: 400, color: "#888", marginLeft: 8 }}>
          小計 {total}
        </span>
      </span>
      <span style={{ display: "flex", alignItems: "center" }}>
        <button
          style={{ ...arrowBtn, fontSize: 14, padding: "0 4px", color: removeHover ? "#9b1c1c" : arrowBtn.color }}
          title="大問を削除"
          onClick={() => onRemove(index)}
          onMouseEnter={() => setRemoveHover(true)}
          onMouseLeave={() => setRemoveHover(false)}
        >
          ×
        </button>
        <span style={{ display: "flex", flexDirection: "column" }}>
          <button
            style={{ ...arrowBtn, visibility: index === 0 ? "hidden" : "visible" }}
            title="大問を上へ"
            onClick={() => onMove(index, -1)}
          >
            ↑
          </button>
          <button
            style={{ ...arrowBtn, visibility: index === count - 1 ? "hidden" : "visible" }}
            title="大問を下へ"
            onClick={() => onMove(index, 1)}
          >
            ↓
          </button>
        </span>
      </span>
    </div>
  );
}

type Props = {
  sections: SectionNode[];
  sel: string | null;
  onSelect: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onSectionLabel: (index: number, label: string) => void;
  onMoveSection: (index: number, dir: -1 | 1) => void;
  onRemoveSection: (index: number) => void;
  onAddBlock: (sectionIndex: number) => void;
  onAddBreak: (sectionIndex: number) => void;
  onAddSection: () => void;
  viewMode: ViewMode;
};

export function TreePane({ sections, sel, onSelect, onMove, onSectionLabel, onMoveSection, onRemoveSection, onAddBlock, onAddBreak, onAddSection, viewMode }: Props) {
  const total = roundPoints(sections.reduce((sum, s) => sum + sumPoints(s.questions), 0));
  const unset = sections.reduce((n, s) => n + countUnset(s.questions), 0);
  return (
    <div
      style={{
        width: 220,
        background: "#faf9f6",
        borderRight: "1px solid #ddd8cc",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div style={{ flex: 1, overflowY: "auto", padding: "10px 10px 20px" }}>
        <div style={{ fontSize: 11, color: "#999", marginBottom: 6 }}>構成</div>
        {sections.map((s, si) => (
          <div key={s.id} style={{ marginBottom: 10 }}>
            <SectionHeader
              section={s}
              index={si}
              count={sections.length}
              onLabel={onSectionLabel}
              onMove={onMoveSection}
              onRemove={onRemoveSection}
            />
            {s.questions.map((n) => (
              <TreeNode key={n.id} node={n} depth={0} sel={sel} onSelect={onSelect} onMove={onMove} viewMode={viewMode} />
            ))}
            <div style={{ display: "flex", gap: 4, marginTop: 3 }}>
              <button
                onClick={() => onAddBlock(si)}
                style={{
                  fontSize: 11,
                  background: "none",
                  border: "1px dashed #bbb4a2",
                  borderRadius: 4,
                  padding: "3px 8px",
                  cursor: "pointer",
                  color: "#777",
                  flex: 1,
                }}
              >
                ＋ ブロックを追加
              </button>
              <button
                onClick={() => onAddBreak(si)}
                style={{
                  fontSize: 11,
                  background: "none",
                  border: "1px dashed #bbb4a2",
                  borderRadius: 4,
                  padding: "3px 8px",
                  cursor: "pointer",
                  color: "#777",
                  whiteSpace: "nowrap",
                }}
              >
                ＋ 改行を追加
              </button>
            </div>
          </div>
        ))}
        <button
          onClick={onAddSection}
          style={{
            fontSize: 12,
            background: "#fff",
            border: "1px solid #ccc6b8",
            borderRadius: 5,
            padding: "5px 10px",
            cursor: "pointer",
            width: "100%",
          }}
        >
          ＋ 大問を追加
        </button>
      </div>
      {/* 配点の確かめ用。合計だけでは入れ忘れに気づけないので未入力数を隣に出す。 */}
      <div
        style={{
          borderTop: "1px solid #ddd8cc",
          padding: "6px 10px",
          fontSize: 11,
          display: "flex",
          justifyContent: "space-between",
          background: "#f4f2ec",
        }}
      >
        <span style={{ color: "#555" }}>合計 {total}</span>
        <span style={{ color: unset ? "#9b6b1c" : "#999" }}>未入力 {unset}</span>
      </div>
    </div>
  );
}
