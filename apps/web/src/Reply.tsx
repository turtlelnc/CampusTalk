import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
export default function Reply({ content }: { content: string }) {
  return (
    <Markdown
      skipHtml
      remarkPlugins={[remarkGfm]}
      allowedElements={[
        "p",
        "strong",
        "em",
        "del",
        "ul",
        "ol",
        "li",
        "blockquote",
        "code",
        "pre",
        "h2",
        "h3",
        "h4",
        "table",
        "thead",
        "tr",
        "th",
        "tbody",
        "td",
        "br",
      ]}
      unwrapDisallowed
      components={{
        table: ({ children }) => (
          <div className="scroll">
            <table>{children}</table>
          </div>
        ),
      }}
    >
      {content}
    </Markdown>
  );
}
