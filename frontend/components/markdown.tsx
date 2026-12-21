import { Children, isValidElement, memo, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CodeBlock, InlineCode } from './code-block';

type HastNode = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

/** Numbers each table so its scroll region can be labelled "Table N". */
function rehypeNumberTables() {
  return (tree: HastNode) => {
    let count = 0;
    const walk = (node: HastNode) => {
      if (node.type === 'element' && node.tagName === 'table') {
        count += 1;
        node.properties = { ...node.properties, dataTableIndex: count };
      }
      node.children?.forEach(walk);
    };
    walk(tree);
  };
}

function textOf(children: ReactNode): string {
  return Children.toArray(children)
    .map((child) => {
      if (typeof child === 'string' || typeof child === 'number')
        return String(child);
      if (isValidElement<{ children?: ReactNode }>(child))
        return textOf(child.props.children);
      return '';
    })
    .join('');
}

// Each message has its own h2 ("Assistant said"), so the model's headings
// start at h3. Their visual size is unchanged.
type HeadingTag = 'h3' | 'h4' | 'h5' | 'h6';
const heading = (Tag: HeadingTag, size: string): Components['h1'] => {
  const MarkdownHeading: Components['h1'] = ({ node, children, ...props }) => (
    <Tag className={`${size} font-semibold mt-6 mb-2`} {...props}>
      {children}
    </Tag>
  );
  return MarkdownHeading;
};

const components: Partial<Components> = {
  // `code` is always inline: fenced blocks are rendered by `pre` instead.
  code: InlineCode,
  pre: ({ children }) => {
    const codeElement = Children.toArray(children)[0];
    const className = isValidElement<{ className?: string }>(codeElement)
      ? codeElement.props.className
      : undefined;
    const language = className?.match(/language-([\w+#-]+)/)?.[1];
    return (
      <CodeBlock
        code={textOf(children).replace(/\n$/, '')}
        language={language}
      />
    );
  },
  ol: ({ node, children, ...props }) => (
    <ol className="list-decimal list-outside ml-4" {...props}>
      {children}
    </ol>
  ),
  li: ({ node, children, ...props }) => (
    <li className="py-1" {...props}>
      {children}
    </li>
  ),
  ul: ({ node, children, ...props }) => (
    <ul className="list-disc list-outside ml-4" {...props}>
      {children}
    </ul>
  ),
  strong: ({ node, children, ...props }) => (
    <strong className="font-semibold" {...props}>
      {children}
    </strong>
  ),
  a: ({ node, children, ...props }) => (
    <a
      {...props}
      className="text-status-info underline underline-offset-2 hover:decoration-2"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
      <span className="sr-only"> (opens in new tab)</span>
    </a>
  ),
  table: ({ node, children, ...props }) => {
    const index = node?.properties?.dataTableIndex;
    return (
      <div
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard
        tabIndex={0}
        role="region"
        aria-label={`Table ${index ?? ''}`.trim()}
        className="overflow-x-auto my-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <table {...props}>{children}</table>
      </div>
    );
  },
  h1: heading('h3', 'text-3xl'),
  h2: heading('h4', 'text-2xl'),
  h3: heading('h5', 'text-xl'),
  h4: heading('h6', 'text-lg'),
  h5: heading('h6', 'text-base'),
  h6: heading('h6', 'text-sm'),
};

const remarkPlugins = [remarkGfm];
const rehypePlugins = [rehypeNumberTables];

const NonMemoizedMarkdown = ({ children }: { children: string }) => {
  return (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={rehypePlugins}
      components={components}
    >
      {children}
    </ReactMarkdown>
  );
};

export const Markdown = memo(
  NonMemoizedMarkdown,
  (prevProps, nextProps) => prevProps.children === nextProps.children,
);
