import terms from "./terms.md?raw";
import privacy from "./privacy.md?raw";

// 規約・ポリシーは Markdown のまま置き、ビルド時に文字列として取り込む
// (文章だけを直せる形にしておく)。書式は見出し・段落・箇条書き・強調のみ
// 使うと決めているので、描画も同じ範囲だけを扱う。
type Block =
  | { kind: "h2" | "h3" | "p"; text: string }
  | { kind: "ul"; items: string[] };

function parse(md: string): Block[] {
  const blocks: Block[] = [];
  let list: string[] | null = null;
  const flush = () => {
    if (list) blocks.push({ kind: "ul", items: list });
    list = null;
  };

  for (const raw of md.split("\n")) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    if (line.startsWith("- ")) {
      list ??= [];
      list.push(line.slice(2));
      continue;
    }
    flush();
    if (line.startsWith("### ")) blocks.push({ kind: "h3", text: line.slice(4) });
    else if (line.startsWith("## ")) blocks.push({ kind: "h2", text: line.slice(3) });
    else blocks.push({ kind: "p", text: line });
  }
  flush();
  return blocks;
}

// **強調** だけを <strong> にする。
function inline(text: string) {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) =>
    i % 2 === 1 ? <strong key={i}>{part}</strong> : <span key={i}>{part}</span>,
  );
}

function Markdown({ source }: { source: string }) {
  return (
    <>
      {parse(source).map((b, i) => {
        if (b.kind === "h2") return <h1 key={i} style={{ fontSize: 20, margin: "0 0 20px" }}>{b.text}</h1>;
        if (b.kind === "h3") return <h2 key={i} style={{ fontSize: 15, margin: "28px 0 10px" }}>{b.text}</h2>;
        if (b.kind === "ul")
          return (
            <ul key={i} style={{ margin: "0 0 14px", paddingLeft: 22, lineHeight: 1.9 }}>
              {b.items.map((t, j) => (
                <li key={j}>{inline(t)}</li>
              ))}
            </ul>
          );
        return (
          <p key={i} style={{ margin: "0 0 14px", lineHeight: 1.9 }}>
            {inline(b.text)}
          </p>
        );
      })}
    </>
  );
}

export default function LegalPage({ doc }: { doc: "terms" | "privacy" }) {
  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#efede7",
        color: "#1f1d1a",
        fontFamily: "'Hiragino Sans','Yu Gothic',sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "10px 16px",
          background: "#faf9f6",
          borderBottom: "1px solid #ddd8cc",
        }}
      >
        <a
          href="/"
          style={{
            fontFamily: "'Hiragino Mincho ProN','Yu Mincho',serif",
            fontWeight: 600,
            fontSize: 15,
            letterSpacing: ".12em",
            color: "inherit",
            textDecoration: "none",
          }}
        >
          解答用紙つくるくん
        </a>
      </div>

      <div style={{ maxWidth: 720, margin: "0 auto", padding: "32px 16px 64px", fontSize: 14 }}>
        <Markdown source={doc === "terms" ? terms : privacy} />
        <div style={{ marginTop: 32, fontSize: 13 }}>
          {/* `/` は紹介ページ(React Router の外)なので Link ではなく <a> でフルロードする。
              ログイン済みなら紹介ページ側で /app に送られる。 */}
          <a href="/" style={{ color: "#9b1c1c" }}>
            トップへ戻る
          </a>
        </div>
      </div>
    </div>
  );
}
