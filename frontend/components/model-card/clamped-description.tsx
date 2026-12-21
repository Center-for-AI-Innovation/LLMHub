'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * A description clamped to two lines, with a "Show more" button when it is
 * actually cut off, so the full text can be read without a mouse.
 */
export function ClampedDescription({
  text,
  modelName,
  className,
}: {
  text?: string | null;
  modelName: string;
  className?: string;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [isClamped, setIsClamped] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      if (!expanded) setIsClamped(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded]);

  if (!text) return null;

  return (
    <div className={cn('mb-4', className)}>
      <p
        id={id}
        ref={ref}
        className={cn('text-muted-foreground', !expanded && 'line-clamp-2')}
      >
        {text}
      </p>
      {(isClamped || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((value) => !value)}
          className="mt-1 rounded-sm text-sm font-medium text-status-info underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? 'Show less' : 'Show more'}
          <span className="sr-only"> of the {modelName} description</span>
        </button>
      )}
    </div>
  );
}
