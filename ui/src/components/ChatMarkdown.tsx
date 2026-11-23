import { useMemo } from "preact/hooks";
import type { MarkdownBlock, InlineNode } from "../chatMarkdown";
import { parseMarkdown } from "../chatMarkdown";
import { CopyButton } from "./CopyButton";

function Inline({ nodes }: { nodes: InlineNode[] }) {
  return (
    <>
      {nodes.map((node, index) => {
        switch (node.type) {
          case "text":
            return <span key={index}>{node.value}</span>;
          case "break":
            return <br key={index} />;
          case "code":
            return <code class="md-code-inline" key={index}>{node.value}</code>;
          case "strong":
            return <strong key={index}><Inline nodes={node.children} /></strong>;
          case "em":
            return <em key={index}><Inline nodes={node.children} /></em>;
          case "link":
            // Deliberately not an anchor: this checkpoint does not introduce
            // external navigation. The destination stays selectable text.
            return (
              <span class="md-link" key={index}>
                <Inline nodes={node.children} />
                {node.destination ? <span class="md-link-dest"> ({node.destination})</span> : null}
              </span>
            );
          case "image":
            // No src, and therefore no network request. Only alt text remains.
            return <span class="md-image" key={index}>[image: {node.alt || "unnamed"}]</span>;
          default:
            return null;
        }
      })}
    </>
  );
}

function Block({ block }: { block: MarkdownBlock }) {
  switch (block.type) {
    case "paragraph":
      return <p class="md-p"><Inline nodes={block.children} /></p>;
    case "heading": {
      const Tag = `h${Math.min(6, Math.max(1, block.level))}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      return <Tag class={`md-h md-h${block.level}`}><Inline nodes={block.children} /></Tag>;
    }
    case "code":
      return (
        <div class="md-code">
          <div class="md-code-head">
            <span>{block.lang || "code"}</span>
            <CopyButton text={block.text} label="Copy code" compact />
          </div>
          <pre><code>{block.text}</code></pre>
        </div>
      );
    case "blockquote":
      return <blockquote class="md-blockquote"><Inline nodes={block.children} /></blockquote>;
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag class={block.ordered ? "md-ol" : "md-ul"}>
          {block.items.map((item, index) => <li key={index}><Inline nodes={item} /></li>)}
        </Tag>
      );
    }
    case "table":
      return (
        <div class="md-table-wrap">
          <table class="md-table">
            <thead>
              <tr>
                {block.header.map((cell, index) => (
                  <th key={index} style={{ textAlign: block.align[index] ?? "left" }}><Inline nodes={cell} /></th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} style={{ textAlign: block.align[cellIndex] ?? "left" }}><Inline nodes={cell} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    default:
      return null;
  }
}

export function ChatMarkdown({ text }: { text: string }) {
  const parsed = useMemo(() => parseMarkdown(text), [text]);

  if (parsed.tooLarge) {
    return (
      <div class="md-too-large">
        <div class="md-notice" role="status">
          This message is too large to format. Showing the complete text unformatted.
        </div>
        <pre class="md-raw">{text}</pre>
      </div>
    );
  }

  return <div class="md-body">{parsed.blocks.map((block, index) => <Block block={block} key={index} />)}</div>;
}

export default ChatMarkdown;
