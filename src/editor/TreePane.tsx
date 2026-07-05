import type { BlockType, QNode, SectionNode } from "../model/types";

// mock の TYPES マップ(表示名)。詳細ペインと共有する。
// break は種類 select に出さない(TreeNode/DetailPane で特別扱い)ため除外する。
export const TYPES: Record<Exclude<BlockType, "break">, string> = {
  choice: "記号",
  kanji: "漢字(自由枠)",
  term: "語句",
  extraction: "マス目(抜き出し)",
  description: "マス目(記述)",
  endpoints: "端点(始〜終)",
  composition: "作文(原稿用紙)",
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
};

function TreeNode({ node, depth, sel, onSelect, onMove }: NodeProps) {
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
          <TreeNode key={c.id} node={c} depth={depth + 1} sel={sel} onSelect={onSelect} onMove={onMove} />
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
      <span>{node.label}</span>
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

type Props = {
  sections: SectionNode[];
  sel: string | null;
  onSelect: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onAddBlock: (sectionIndex: number) => void;
  onAddBreak: (sectionIndex: number) => void;
  onAddSection: () => void;
};

export function TreePane({ sections, sel, onSelect, onMove, onAddBlock, onAddBreak, onAddSection }: Props) {
  return (
    <div
      style={{
        width: 220,
        background: "#faf9f6",
        borderRight: "1px solid #ddd8cc",
        overflowY: "auto",
        padding: "10px 10px 20px",
      }}
    >
      <div style={{ fontSize: 11, color: "#999", marginBottom: 6 }}>構成</div>
      {sections.map((s, si) => (
        <div key={s.id} style={{ marginBottom: 10 }}>
          <div
            style={{
              fontFamily: "serif",
              fontSize: 14,
              fontWeight: 600,
              borderBottom: "1px solid #ddd8cc",
              padding: "2px 0",
            }}
          >
            大問{s.label}
          </div>
          {s.questions.map((n) => (
            <TreeNode key={n.id} node={n} depth={0} sel={sel} onSelect={onSelect} onMove={onMove} />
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
  );
}
