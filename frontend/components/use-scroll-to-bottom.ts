import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { preferredScrollBehavior } from '@/lib/utils';

/** How close (px) to the bottom still counts as "at the bottom". */
const NEAR_BOTTOM_PX = 80;

/**
 * Keeps a scroll container pinned to its end while content streams in, but
 * only while the user is already near the bottom: scrolling up to read stops
 * the auto-scroll until they return (or call `scrollToBottom`).
 */
export function useScrollToBottom<T extends HTMLElement>(): [
  RefObject<T | null>,
  RefObject<T | null>,
  boolean,
  (options?: { smooth?: boolean }) => void,
] {
  const containerRef = useRef<T>(null!);
  const endRef = useRef<T>(null!);
  const nearBottomRef = useRef(true);
  const [isAtBottom, setIsAtBottom] = useState(true);

  const scrollToBottom = useCallback((options?: { smooth?: boolean }) => {
    nearBottomRef.current = true;
    setIsAtBottom(true);
    endRef.current?.scrollIntoView({
      behavior: options?.smooth ? preferredScrollBehavior() : 'instant',
      block: 'end',
    });
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const end = endRef.current;
    if (!container || !end) return;

    const onScroll = () => {
      const distance =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      const near = distance <= NEAR_BOTTOM_PX;
      nearBottomRef.current = near;
      setIsAtBottom(near);
    };

    const pin = () => {
      if (nearBottomRef.current) {
        end.scrollIntoView({ behavior: 'instant', block: 'end' });
      }
    };
    // New content, or the container resizing (e.g. the message box growing),
    // keeps the view pinned to the end while the user is at the bottom.
    const observer = new MutationObserver(pin);
    const resizeObserver = new ResizeObserver(pin);
    resizeObserver.observe(container);

    container.addEventListener('scroll', onScroll, { passive: true });
    observer.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });

    return () => {
      container.removeEventListener('scroll', onScroll);
      observer.disconnect();
      resizeObserver.disconnect();
    };
  }, []);

  return [containerRef, endRef, isAtBottom, scrollToBottom];
}
