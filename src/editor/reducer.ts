import type { Block, EditorDoc, QNode, SectionNode } from "../model/types";
import { defaultBlock } from "../model/types";
import { filterQ, mapQ, newId } from "../model/tree";

const CHILD_LABELS = "①②③④⑤⑥⑦⑧⑨⑩";
const sectionLabel = (n: number): string => "一二三四五六七八九"[n] ?? "十";

const q = (label: string, block?: Block): QNode => ({
  id: newId(),
  label,
  children: [],
  block,
});

export type DocAction =
  | { type: "update"; id: string; label?: string; block?: Partial<Block> }
  | { type: "removeNode"; id: string }
  | { type: "addBlock"; sectionIndex: number }
  | { type: "addBreak"; sectionIndex: number }
  | { type: "addSection" }
  | { type: "updateSectionLabel"; index: number; label: string }
  | { type: "moveSection"; index: number; dir: -1 | 1 }
  | { type: "addChild"; id: string }
  | { type: "makeParent"; id: string }
  | { type: "moveNode"; id: string; dir: -1 | 1 }
  | { type: "setTitle"; title: string }
  | { type: "setGradeLabel"; gradeLabel: string }
  | { type: "loadDoc"; doc: EditorDoc };

// 同階層(親 children または section questions)内で id を dir 方向に隣と入替。範囲外は無変更。
const swapWithin = (nodes: QNode[], id: string, dir: number): { nodes: QNode[]; done: boolean } => {
  const i = nodes.findIndex((n) => n.id === id);
  if (i !== -1) {
    const j = i + dir;
    if (j < 0 || j >= nodes.length) return { nodes, done: true };
    const next = nodes.slice();
    [next[i], next[j]] = [next[j], next[i]];
    return { nodes: next, done: true };
  }
  // 見つからなければ子孫を再帰探索
  let done = false;
  const next = nodes.map((n) => {
    if (done || n.children.length === 0) return n;
    const r = swapWithin(n.children, id, dir);
    if (r.done) {
      done = true;
      return { ...n, children: r.nodes };
    }
    return n;
  });
  return { nodes: next, done };
};

export function docReducer(doc: EditorDoc, action: DocAction): EditorDoc {
  switch (action.type) {
    case "update":
      return {
        ...doc,
        sections: doc.sections.map((s) => ({
          ...s,
          questions: mapQ(s.questions, (x) =>
            x.id === action.id
              ? {
                  ...x,
                  ...(action.label !== undefined ? { label: action.label } : {}),
                  block: x.block && action.block ? { ...x.block, ...action.block } : x.block,
                }
              : x,
          ),
        })),
      };

    case "removeNode":
      return {
        ...doc,
        sections: doc.sections
          .map((s) => ({ ...s, questions: filterQ(s.questions, (x) => x.id !== action.id) }))
          .map((s) => ({
            ...s,
            questions: s.questions.filter((x) => x.block || (x.children && x.children.length)),
          }))
          .filter((s) => s.questions.length),
      };

    case "addBlock": {
      const nq = q("問", defaultBlock());
      return {
        ...doc,
        sections: doc.sections.map((s, i) =>
          i === action.sectionIndex ? { ...s, questions: [...s.questions, nq] } : s,
        ),
      };
    }

    case "addBreak": {
      // 改行(改列)。block を持つ通常リーフ(type="break")なので removeNode の
      // cleanup で刈られず、moveNode/removeNode がそのまま効く。他の Block フィールドは
      // 既定のまま無視される(pack が type だけ見て消費する)。
      const nq = q("改行", { ...defaultBlock(), type: "break" });
      return {
        ...doc,
        sections: doc.sections.map((s, i) =>
          i === action.sectionIndex ? { ...s, questions: [...s.questions, nq] } : s,
        ),
      };
    }

    case "addSection": {
      const s: SectionNode = {
        id: newId(),
        label: sectionLabel(doc.sections.length),
        questions: [],
      };
      return { ...doc, sections: [...doc.sections, s] };
    }

    case "updateSectionLabel":
      return {
        ...doc,
        sections: doc.sections.map((s, i) =>
          i === action.index ? { ...s, label: action.label } : s,
        ),
      };

    case "moveSection": {
      const j = action.index + action.dir;
      if (j < 0 || j >= doc.sections.length) return doc;
      const sections = doc.sections.slice();
      [sections[action.index], sections[j]] = [sections[j], sections[action.index]];
      return { ...doc, sections };
    }

    case "addChild":
      return {
        ...doc,
        sections: doc.sections.map((s) => ({
          ...s,
          questions: mapQ(s.questions, (x) =>
            x.id === action.id
              ? {
                  ...x,
                  children: [
                    ...x.children,
                    q(CHILD_LABELS[x.children.length] ?? "問", defaultBlock()),
                  ],
                }
              : x,
          ),
        })),
      };

    case "makeParent":
      return {
        ...doc,
        sections: doc.sections.map((s) => ({
          ...s,
          questions: mapQ(s.questions, (x) =>
            x.id === action.id && x.block
              ? { ...x, block: undefined, children: [q("①", x.block), q("②", defaultBlock())] }
              : x,
          ),
        })),
      };

    case "moveNode":
      return {
        ...doc,
        sections: (() => {
          let done = false;
          return doc.sections.map((s) => {
            if (done) return s;
            const r = swapWithin(s.questions, action.id, action.dir);
            if (r.done) {
              done = true;
              return { ...s, questions: r.nodes };
            }
            return s;
          });
        })(),
      };

    case "setTitle":
      return { ...doc, title: action.title };

    case "setGradeLabel":
      return { ...doc, gradeLabel: action.gradeLabel };

    case "loadDoc":
      return action.doc;
  }
}
