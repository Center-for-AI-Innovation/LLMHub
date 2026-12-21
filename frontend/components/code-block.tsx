'use client';

import { CheckIcon, CopyIcon } from 'lucide-react';
import { useState, type ComponentPropsWithoutRef } from 'react';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

type InlineCodeProps = ComponentPropsWithoutRef<'code'> & { node?: unknown };

/** Inline code. Markdown's `code` always renders this; blocks come from `pre`. */
export function InlineCode({
  node,
  className,
  children,
  ...props
}: InlineCodeProps) {
  return (
    <code
      className={cn(
        'text-sm bg-muted text-foreground py-0.5 px-1 rounded-md',
        className,
      )}
      {...props}
    >
      {children}
    </code>
  );
}

/**
 * A fenced code block: a keyboard-scrollable region with a copy button.
 * `code` is the block's raw text.
 */
export function CodeBlock({
  code,
  language,
}: {
  code: string;
  language?: string;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy the code.');
    }
  };

  return (
    <div className="not-prose relative flex min-w-0 flex-col">
      <pre
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard
        tabIndex={0}
        role="region"
        aria-label={language ? `Code, ${language}` : 'Code'}
        className="text-sm w-full overflow-x-auto bg-muted p-4 pr-12 border border-border rounded-xl text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <code>{code}</code>
      </pre>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? 'Copied' : 'Copy code'}
        className="absolute right-2 top-2 rounded-md p-1.5 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {copied ? (
          <CheckIcon className="size-4" aria-hidden />
        ) : (
          <CopyIcon className="size-4" aria-hidden />
        )}
      </button>
      <span role="status" className="sr-only">
        {copied ? 'Code copied' : ''}
      </span>
    </div>
  );
}
