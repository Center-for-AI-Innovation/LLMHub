'use client';

import * as TabsPrimitive from '@radix-ui/react-tabs';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDownToLine,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Rocket,
  Terminal,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useDeploymentLogs } from '@/hooks/use-models';
import { toast } from '@/lib/toast';
import { cn, preferredScrollBehavior } from '@/lib/utils';

// Shared with the contrast harness, so it checks the classes this component really uses.
export const COPY_SUCCESS_ICON_CLASS = 'size-4 text-status-success';
// Log area background. Plain in light mode: coloured log lines fell below
// 4.5:1 on muted over the sheet's gradient.
export const LOG_VIEWPORT_BG_CLASS =
  'bg-background dark:bg-gradient-to-b dark:from-background dark:via-muted/60 dark:to-background';

export type DeploymentStatus =
  | 'downloading'
  | 'pending'
  | 'launching'
  | 'ready'
  | 'running'
  | 'failed'
  | 'shutdown'
  | 'completed';

interface DeploymentLogsPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deploymentId: string | null;
  modelName?: string;
}

const EMPTY_LOGS: string[] = [];

const statusConfig: Record<
  DeploymentStatus,
  {
    label: string;
    icon: typeof Loader2;
    color: string;
    bgColor: string;
    animate?: boolean;
  }
> = {
  downloading: {
    label: 'Downloading weights',
    icon: Download,
    color: 'text-status-info',
    bgColor: 'bg-status-info/10',
    animate: true,
  },
  pending: {
    label: 'Pending',
    icon: Clock,
    color: 'text-secondary-accessible',
    bgColor: 'bg-secondary/10',
    animate: false,
  },
  launching: {
    label: 'Launching',
    icon: Rocket,
    color: 'text-status-info',
    bgColor: 'bg-status-info/10',
    animate: true,
  },
  ready: {
    label: 'Running',
    icon: CheckCircle2,
    color: 'text-status-success',
    bgColor: 'bg-status-success/10',
  },
  running: {
    label: 'Running',
    icon: CheckCircle2,
    color: 'text-status-success',
    bgColor: 'bg-status-success/10',
  },
  failed: {
    label: 'Failed',
    icon: XCircle,
    color: 'text-destructive-accessible',
    bgColor: 'bg-destructive/10',
  },
  shutdown: {
    label: 'Shutdown',
    icon: AlertTriangle,
    color: 'text-muted-foreground',
    bgColor: 'bg-muted',
  },
  completed: {
    label: 'Completed',
    icon: CheckCircle2,
    color: 'text-muted-foreground',
    bgColor: 'bg-muted',
  },
};

export function StatusBadge({ status }: { status: DeploymentStatus }) {
  const config = statusConfig[status] || statusConfig.pending;
  const Icon = config.icon;

  return (
    <div
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium',
        config.bgColor,
        config.color,
      )}
    >
      <Icon
        className={cn('size-3', config.animate && 'animate-pulse')}
        aria-hidden
      />
      {config.label}
    </div>
  );
}

export function LogLine({ line, index }: { line: string; index: number }) {
  const isError = /error|fail|exception|traceback/i.test(line);
  const isWarning = /warn|warning/i.test(line);
  const isSuccess = /ready|success|complete|started/i.test(line);

  return (
    <div
      className={cn(
        'flex gap-3 px-4 py-1 font-mono text-xs hover:bg-primary/[0.06] dark:hover:bg-muted/80 group',
        isError && 'bg-destructive/10',
        isWarning && 'bg-secondary/10',
        isSuccess && 'bg-status-success/10',
      )}
    >
      <span className="text-muted-foreground select-none w-8 text-right shrink-0">
        {index + 1}
      </span>
      <span
        className={cn(
          'whitespace-pre-wrap break-all',
          isError && 'text-destructive-accessible',
          isWarning && 'text-secondary-accessible',
          isSuccess && 'text-status-success',
          !isError && !isWarning && !isSuccess && 'text-foreground',
        )}
      >
        {line || ' '}
      </span>
    </div>
  );
}

export function DeploymentLogsPanel({
  open,
  onOpenChange,
  deploymentId,
  modelName,
}: DeploymentLogsPanelProps) {
  const [activeTab, setActiveTab] = useState<'stdout' | 'stderr'>('stdout');
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const logsEndRef = useRef<HTMLDivElement>(null);
  const logsContainerRef = useRef<HTMLDivElement>(null);

  const {
    data: logsData,
    isLoading,
    error,
    refetch,
  } = useDeploymentLogs(deploymentId, open);

  const status = (logsData?.deployment?.status ||
    'pending') as DeploymentStatus;
  const statusKey = status.toLowerCase();
  const stdoutLogs = logsData?.logs?.stdout ?? EMPTY_LOGS;
  const stderrLogs = logsData?.logs?.stderr ?? EMPTY_LOGS;
  const logs = logsData?.logs?.[activeTab] ?? EMPTY_LOGS;
  const displayModelName =
    modelName || logsData?.deployment?.modelName || 'Model';
  const errorMessage = logsData?.deployment?.errorMessage;
  const displayErrorMessage = !errorMessage
    ? null
    : errorMessage.toLowerCase().includes('slurm job failed')
      ? 'Failed to launch model'
      : errorMessage;

  function handleScroll() {
    if (!logsContainerRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } = logsContainerRef.current;
    const isAtBottom = scrollHeight - scrollTop - clientHeight < 50;

    if (!isAtBottom && autoScroll) {
      setAutoScroll(false);
    }
  }

  useEffect(() => {
    if (autoScroll && logsEndRef.current) {
      logsEndRef.current.scrollIntoView({
        behavior: preferredScrollBehavior(),
      });
    }
  }, [logs, autoScroll]);

  useEffect(() => {
    if (open) {
      setActiveTab('stdout');
    }
  }, [open, deploymentId]);

  function toggleFollow() {
    const next = !autoScroll;
    setAutoScroll(next);
    if (next) {
      logsEndRef.current?.scrollIntoView({
        behavior: preferredScrollBehavior(),
      });
    }
  }

  // The sheet is opened from page state, so send focus back to this
  // deployment's Logs button rather than wherever Radix last saw focus.
  function handleCloseAutoFocus(event: Event) {
    if (!deploymentId) return;
    const trigger = document.querySelector<HTMLElement>(
      `[data-logs-trigger="${CSS.escape(deploymentId)}"]`,
    );
    if (trigger) {
      event.preventDefault();
      trigger.focus();
    }
  }

  async function copyLogs() {
    const textToCopy = logs.join('\n');
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy logs:', err);
      toast.error(`Couldn't copy the ${activeTab} logs.`);
    }
  }

  // This panel intentionally keeps illinois-* utilities for dark-mode accents
  // (gradient stop, header icon tile, tab/heading text) instead of the
  // semantic layer. There's no semantic equivalent for these specific solid
  // dark-mode fills/text without adding new tokens, and illinois-* is
  // explicitly allowed for solid (non-opacity) fills per docs/04-design-system.md.
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        onCloseAutoFocus={handleCloseAutoFocus}
        className="w-full sm:max-w-2xl md:max-w-3xl lg:max-w-4xl xl:max-w-5xl p-0 flex flex-col gap-0 bg-gradient-to-b from-muted/50 via-background to-muted/50 dark:from-background dark:via-illinois-blue dark:to-background border-border sm:inset-y-8 sm:h-auto sm:rounded-l-2xl sm:rounded-r-none sm:overflow-hidden [&>button]:size-10 [&>button]:rounded-md [&>button>svg]:size-5"
      >
        {/* Header */}
        <SheetHeader className="p-4 border-b border-border shrink-0 bg-background dark:bg-muted backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary/10 dark:bg-illinois-industrial">
              <Terminal
                className="size-4 text-primary dark:text-secondary"
                aria-hidden
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <SheetTitle className="text-primary dark:text-illinois-white text-left font-display tracking-tight">
                  {displayModelName}
                </SheetTitle>
                {/* Announces status changes, e.g. Pending → Running, and loading. */}
                <div role="status">
                  <span className="sr-only">Status: </span>
                  <StatusBadge status={statusKey as DeploymentStatus} />
                  <span className="sr-only">
                    {isLoading ? '. Loading logs' : ''}
                  </span>
                </div>
              </div>
              <SheetDescription className="text-muted-foreground dark:text-illinois-storm-80 text-left text-xs">
                Deployment Logs
              </SheetDescription>
            </div>
          </div>

          {displayErrorMessage && (
            <div
              role="alert"
              className="mt-3 p-3 rounded-lg bg-destructive/10 border border-destructive/25"
            >
              <div className="flex items-start gap-2">
                <XCircle
                  className="size-4 text-destructive mt-0.5 shrink-0"
                  aria-hidden
                />
                <p className="text-xs text-destructive-accessible">
                  {displayErrorMessage}
                </p>
              </div>
            </div>
          )}
        </SheetHeader>

        <TabsPrimitive.Root
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as 'stdout' | 'stderr')}
          className="flex min-h-0 flex-1 flex-col"
        >
          {/* Tab bar */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 border-b border-border shrink-0 bg-background dark:bg-muted">
            <TabsPrimitive.List
              aria-label="Log stream"
              className="flex items-center gap-4"
            >
              {(
                [
                  { value: 'stdout', icon: Terminal, count: stdoutLogs.length },
                  { value: 'stderr', icon: FileText, count: stderrLogs.length },
                ] as const
              ).map(({ value, icon: Icon, count }) => (
                <TabsPrimitive.Trigger
                  key={value}
                  value={value}
                  className={cn(
                    'relative h-10 px-2 text-sm font-semibold -mb-2.5 transition-colors duration-200 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    activeTab === value
                      ? 'text-primary dark:text-illinois-white'
                      : 'text-muted-foreground hover:text-primary dark:text-illinois-storm-80 dark:hover:text-illinois-white',
                  )}
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Icon className="size-4" aria-hidden />
                    {value}
                    {count > 0 && (
                      <span className="ml-1 text-muted-foreground">
                        ({count}
                        <span className="sr-only"> lines</span>)
                      </span>
                    )}
                  </span>
                  {activeTab === value && (
                    <motion.span
                      layoutId="logs-tab-underline"
                      transition={{
                        type: 'spring',
                        stiffness: 300,
                        damping: 30,
                      }}
                      className="pointer-events-none absolute bottom-0 inset-x-0 h-0.5 rounded-full bg-primary dark:bg-secondary"
                    />
                  )}
                </TabsPrimitive.Trigger>
              ))}
            </TabsPrimitive.List>

            <div className="flex-1" />

            <Button
              variant="ghost"
              size="sm"
              onClick={toggleFollow}
              aria-pressed={autoScroll}
              aria-label="Follow new output"
              className={cn(
                'h-9 px-3 rounded-full gap-1.5',
                autoScroll
                  ? 'text-primary dark:text-illinois-white'
                  : 'text-muted-foreground hover:text-primary dark:text-illinois-storm-80 dark:hover:text-illinois-white',
              )}
            >
              <ArrowDownToLine className="size-4" aria-hidden />
              <span className="hidden sm:inline">Follow</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={copyLogs}
              disabled={logs.length === 0}
              className="h-9 px-3 rounded-full text-muted-foreground hover:text-primary dark:text-illinois-storm-80 dark:hover:text-illinois-white"
              title={`Copy ${activeTab} logs`}
              aria-label={
                copied ? `Copied ${activeTab} logs` : `Copy ${activeTab} logs`
              }
            >
              {copied ? (
                <Check className={COPY_SUCCESS_ICON_CLASS} aria-hidden />
              ) : (
                <Copy className="size-4" aria-hidden />
              )}
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => refetch()}
              disabled={isLoading}
              aria-label="Refresh logs"
              title="Refresh logs"
              className="h-9 px-3 rounded-full text-muted-foreground hover:text-primary dark:text-illinois-storm-80 dark:hover:text-illinois-white"
            >
              <RefreshCw
                className={cn('size-4', isLoading && 'animate-spin')}
                aria-hidden
              />
            </Button>
          </div>

          {(['stdout', 'stderr'] as const).map((tab) => (
            <TabsPrimitive.Content
              key={tab}
              value={tab}
              className="flex min-h-0 flex-1 flex-col focus-visible:outline-none"
              tabIndex={-1}
            >
              {/* Log content: not live (it would read every line); keyboard-scrollable. */}
              <div
                ref={activeTab === tab ? logsContainerRef : undefined}
                role="log"
                aria-live="off"
                aria-label={`${tab} for ${displayModelName}`}
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrollable region must be reachable by keyboard
                tabIndex={0}
                className={`flex-1 overflow-y-auto ${LOG_VIEWPORT_BG_CLASS} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
                onScroll={handleScroll}
              >
                <div className="h-full">
                  {isLoading && logs.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full gap-3">
                      <Loader2
                        className="size-6 animate-spin text-primary dark:text-secondary"
                        aria-hidden
                      />
                      <p className="text-sm text-muted-foreground">
                        Loading logs...
                      </p>
                    </div>
                  ) : error ? (
                    <div className="flex flex-col items-center justify-center h-full gap-3 p-4">
                      <XCircle
                        className="size-6 text-destructive"
                        aria-hidden
                      />
                      <p
                        role="alert"
                        className="text-sm text-destructive-accessible text-center"
                      >
                        {error instanceof Error
                          ? error.message
                          : 'Failed to load logs'}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => refetch()}
                        className="mt-2"
                      >
                        Retry
                      </Button>
                    </div>
                  ) : logs.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full gap-3">
                      {statusKey === 'downloading' ? (
                        <>
                          <Download
                            className="size-8 text-status-info animate-pulse"
                            aria-hidden
                          />
                          <div className="text-center">
                            <p className="text-sm text-status-info font-medium">
                              Downloading model weights
                            </p>
                            <p className="text-xs text-muted-foreground mt-1">
                              The job starts automatically once the download
                              finishes.
                            </p>
                          </div>
                        </>
                      ) : statusKey === 'pending' ||
                        statusKey === 'launching' ? (
                        <>
                          <div className="relative" aria-hidden>
                            <Clock className="size-8 text-secondary/60" />
                            <div className="absolute inset-0 animate-ping">
                              <Clock className="size-8 text-secondary/25" />
                            </div>
                          </div>
                          <div className="text-center">
                            <p className="text-sm text-secondary-accessible font-medium">
                              Job is queued
                            </p>
                            <p className="text-xs text-muted-foreground mt-1">
                              Waiting for resources to become available...
                            </p>
                          </div>
                        </>
                      ) : (
                        <>
                          <Terminal
                            className="size-6 text-muted-foreground"
                            aria-hidden
                          />
                          <p className="text-sm text-muted-foreground">
                            No logs available yet
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Logs will appear here once the deployment starts
                          </p>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="py-2">
                      {logs.map((line, index) => (
                        <LogLine
                          key={`${index}:${line}`}
                          line={line}
                          index={index}
                        />
                      ))}
                      <div ref={logsEndRef} />
                    </div>
                  )}
                </div>
              </div>
            </TabsPrimitive.Content>
          ))}
        </TabsPrimitive.Root>
      </SheetContent>
    </Sheet>
  );
}
