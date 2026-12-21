import { TerminalWindowIcon, LoaderIcon, CrossSmallIcon } from './icons';
import { Button } from './ui/button';
import {
  type Dispatch,
  type KeyboardEvent,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from 'react';
import { cn, preferredScrollBehavior } from '@/lib/utils';
import { useArtifactSelector } from '@/hooks/use-artifact';

// Shared with the contrast harness, so it checks the classes this component really uses.
export function consoleStatusClass(status: ConsoleOutput['status']) {
  return cn({
    'text-muted-foreground':
      status === 'in_progress' || status === 'loading_packages',
    'text-status-success': status === 'completed',
    'text-destructive-accessible': status === 'failed',
  });
}

export interface ConsoleOutputContent {
  type: 'text' | 'image';
  value: string;
}

export interface ConsoleOutput {
  id: string;
  status: 'in_progress' | 'loading_packages' | 'completed' | 'failed';
  contents: Array<ConsoleOutputContent>;
}

interface ConsoleProps {
  consoleOutputs: Array<ConsoleOutput>;
  setConsoleOutputs: Dispatch<SetStateAction<Array<ConsoleOutput>>>;
}

export function Console({ consoleOutputs, setConsoleOutputs }: ConsoleProps) {
  const [height, setHeight] = useState<number>(300);
  const [isResizing, setIsResizing] = useState(false);
  const isResizingRef = useRef(false);
  const consoleEndRef = useRef<HTMLDivElement>(null);

  const isArtifactVisible = useArtifactSelector((state) => state.isVisible);

  const minHeight = 100;
  const maxHeight = 800;

  useEffect(() => {
    isResizingRef.current = isResizing;
  }, [isResizing]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!isResizingRef.current) return;

      const newHeight = window.innerHeight - e.clientY;
      if (newHeight >= minHeight && newHeight <= maxHeight) {
        setHeight(newHeight);
      }
    };

    const handlePointerUp = () => {
      setIsResizing(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  // Keyboard resizing for the separator: arrows step, Home/End jump.
  function handleResizeKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 50 : 10;
    const next =
      event.key === 'ArrowUp'
        ? height + step
        : event.key === 'ArrowDown'
          ? height - step
          : event.key === 'Home'
            ? minHeight
            : event.key === 'End'
              ? maxHeight
              : null;
    if (next === null) return;
    event.preventDefault();
    setHeight(Math.min(maxHeight, Math.max(minHeight, next)));
  }

  useEffect(() => {
    consoleEndRef.current?.scrollIntoView({ behavior: preferredScrollBehavior() });
  }, [consoleOutputs]);

  useEffect(() => {
    if (!isArtifactVisible) {
      setConsoleOutputs([]);
    }
  }, [isArtifactVisible, setConsoleOutputs]);

  return consoleOutputs.length > 0 ? (
    <>
      {/* A focusable separator (window splitter pattern): drag, or use the arrow keys.
          jsx-a11y counts every separator as non-interactive, but ARIA makes a
          focusable one a widget, so the two rules below are false positives. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- focusable separator is a widget */}
      <div
        className="h-2 w-full fixed cursor-ns-resize z-50 outline-none focus-visible:bg-ring/60"
        onPointerDown={() => setIsResizing(true)}
        onKeyDown={handleResizeKey}
        style={{ bottom: height - 4 }}
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize console"
        aria-valuemin={minHeight}
        aria-valuemax={maxHeight}
        aria-valuenow={height}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focusable separator is a widget
        tabIndex={0}
      />

      <div
        className={cn(
          'fixed flex flex-col bottom-0 bg-background w-full border-t z-40 overflow-y-scroll overflow-x-hidden border-border',
          {
            'select-none': isResizing,
          },
        )}
        style={{ height }}
      >
        <div className="flex flex-row justify-between items-center w-full h-fit border-b border-border px-2 py-1 sticky top-0 z-50 bg-muted">
          <div className="text-sm pl-2 text-foreground flex flex-row gap-3 items-center">
            <div className="text-muted-foreground">
              <TerminalWindowIcon />
            </div>
            <div>Console</div>
          </div>
          <Button
            variant="ghost"
            className="size-fit p-1 hover:bg-muted"
            size="icon"
            onClick={() => setConsoleOutputs([])}
          >
            <CrossSmallIcon />
          </Button>
        </div>

        <div>
          {consoleOutputs.map((consoleOutput, index) => (
            <div
              key={consoleOutput.id}
              className="px-4 py-2 flex flex-row text-sm border-b border-border bg-background font-mono"
            >
              <div
                className={cn(
                  'w-12 shrink-0',
                  consoleStatusClass(consoleOutput.status),
                )}
              >
                [{index + 1}]
              </div>
              {['in_progress', 'loading_packages'].includes(
                consoleOutput.status,
              ) ? (
                <div className="flex flex-row gap-2">
                  <div className="animate-spin size-fit self-center mb-auto mt-0.5">
                    <LoaderIcon />
                  </div>
                  <div className="text-muted-foreground">
                    {consoleOutput.status === 'in_progress'
                      ? 'Initializing...'
                      : consoleOutput.status === 'loading_packages'
                        ? consoleOutput.contents.map((content) =>
                            content.type === 'text' ? content.value : null,
                          )
                        : null}
                  </div>
                </div>
              ) : (
                <div className="text-foreground w-full flex flex-col gap-2 overflow-x-scroll">
                  {consoleOutput.contents.map((content, index) =>
                    content.type === 'image' ? (
                      <picture key={`${consoleOutput.id}-${index}`}>
                        <img
                          src={content.value}
                          alt="output"
                          className="rounded-md max-w-[600px] w-full"
                        />
                      </picture>
                    ) : (
                      <div
                        key={`${consoleOutput.id}-${index}`}
                        className="whitespace-pre-line break-words w-full"
                      >
                        {content.value}
                      </div>
                    ),
                  )}
                </div>
              )}
            </div>
          ))}
          <div ref={consoleEndRef} />
        </div>
      </div>
    </>
  ) : null;
}
