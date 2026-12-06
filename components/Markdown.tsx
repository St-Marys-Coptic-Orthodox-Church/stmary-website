import ReactMarkdown from "react-markdown";

// Renders CMS Markdown. Raw HTML in the text is not rendered (react-markdown's default).
export default function Markdown({ children, className = "" }: { children?: string | null; className?: string }) {
  if (!children) return null;
  return (
    <div className={`prose-church ${className}`}>
      <ReactMarkdown
        components={{
          a: ({ href, children: text }) => (
            <a href={href} target={href?.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer">
              {text}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
