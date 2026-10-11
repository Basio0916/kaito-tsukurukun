import type { Block, EditorDoc, QNode, SectionNode } from "../model/types";
import { defaultBlock, emptyAnswer } from "../model/types";
import { filterQ, findQ, mapQ, newId } from "../model/tree";

const CHILD_LABELS = "①②③④⑤⑥⑦⑧⑨⑩";

// 大問ラベルの漢数字(1〜99: 一〜九・十・十一〜十九・二十〜九十九)。
const KANJI_DIGITS = "一二三四五六七八九";
const toKanjiNumeral = (n: number): string => {
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return (tens > 1 ? KANJI_DIGITS[tens - 1] : "") + (tens > 0 ? "十" : "") + (ones > 0 ? KANJI_DIGITS[ones - 1] : "");
};
// ラベル全体が漢数字のときだけ数に読む(「第一問」などは読まない)。書き方の表と突き合わせるので、
// 読みと採番が食い違わない。
const parseKanjiNumeral = (label: string): number | null => {
  for (let n = 1; n <= 99; n++) if (toKanjiNumeral(n) === label) return n;
  return null;
};
// 追加する大問のラベル: 既存のラベルのうち読める最大の数の次。削除で番号が空いても重複しない。
// 読めるラベルが無ければ大問の数 + 1。
const nextSectionLabel = (sections: SectionNode[]): string => {
  const nums = sections.map((s) => parseKanjiNumeral(s.label)).filter((n): n is number => n !== null);
  const next = nums.length ? Math.max(...nums) + 1 : sections.length + 1;
  return next <= 99 ? toKanjiNumeral(next) : String(next);
};

const q = (label: string, block?: Block): QNode => ({
  id: newId(),
  label,
  children: [],
  block,
});

// テンプレートから新規ブロックを作る。type/n/nStart/nEnd/count/colLen/kanten/points
// は引き継ぎ(同じ配点の解答欄が続くことが多い)、設問固有・状態フィールド(模範解答を含む)はリセットする。
const blockFromTemplate = (tpl: Block): Block => ({
  ...tpl,
  prefix: "",
  suffix: "",
  low: false,
  reviewed: false,
  answer: emptyAnswer(),
});

// ツリーを深さ優先(末尾優先)で走査し、最後に現れる break 以外のブロックを返す。
const lastBlockInTree = (nodes: QNode[]): Block | undefined => {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    const inChildren = lastBlockInTree(n.children);
    if (inChildren) return inChildren;
    if (n.block && n.block.type !== "break") return n.block;
  }
  return undefined;
};

// addBlock 用テンプレート: 対象大問→前の大問…と遡り、最後のブロックを探す。
const templateForAddBlock = (sections: SectionNode[], sectionIndex: number): Block => {
  for (let i = sectionIndex; i >= 0; i--) {
    const tpl = lastBlockInTree(sections[i].questions);
    if (tpl) return blockFromTemplate(tpl);
  }
  return defaultBlock();
};

// addChild 用テンプレート: 既存の最後の子ブロック→対象ノード自身のブロック。
const templateForAddChild = (node: QNode): Block => {
  const fromChild = lastBlockInTree(node.children);
  if (fromChild) return blockFromTemplate(fromChild);
  if (node.block && node.block.type !== "break") return blockFromTemplate(node.block);
  return defaultBlock();
};

export type DocAction =
  | { type: "update"; id: string; label?: string; block?: Partial<Block> }
  | { type: "removeNode"; id: string }
  | { type: "removeSection"; index: number }
  | { type: "addBlock"; sectionIndex: number }
  | { type: "addBreak"; sectionIndex: number }
  | { type: "addSection" }
  | { type: "updateSectionLabel"; index: number; label: string }
  | { type: "moveSection"; index: number; dir: -1 | 1 }
  | { type: "addChild"; id: string }
  | { type: "makeParent"; id: string }
  | { type: "moveNode"; id: string; dir: -1 | 1 }
  | { type: "setTitle"; title: string }
  | { type: "setNameText"; nameText: string }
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

    case "removeNode": {
      // 後始末(中身の無くなった最上位の問を刈り、空になった大問を消す)は、削除したノードが
      // あった大問だけにかける。他の大問は空でも消さない(追加したばかりの大問を巻き込まない)。
      const si = doc.sections.findIndex((s) => findQ(s.questions, action.id));
      if (si === -1) return doc;
      const questions = filterQ(doc.sections[si].questions, (x) => x.id !== action.id)
        .filter((x) => x.block || x.children.length);
      return {
        ...doc,
        sections: questions.length
          ? doc.sections.map((s, i) => (i === si ? { ...s, questions } : s))
          : doc.sections.filter((_, i) => i !== si),
      };
    }

    case "removeSection":
      if (action.index < 0 || action.index >= doc.sections.length) return doc;
      return { ...doc, sections: doc.sections.filter((_, i) => i !== action.index) };

    case "addBlock": {
      const nq = q("問", templateForAddBlock(doc.sections, action.sectionIndex));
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
        label: nextSectionLabel(doc.sections),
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
                    q(CHILD_LABELS[x.children.length] ?? "問", templateForAddChild(x)),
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

    case "setNameText":
      return { ...doc, nameText: action.nameText };

    case "loadDoc":
      return action.doc;
  }
}
