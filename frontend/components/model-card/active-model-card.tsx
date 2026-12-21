import { memo } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { PublicApiDialog } from '@/components/public-api-dialog';
import { ShareDeploymentDialog } from '@/components/share-deployment-dialog';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import {
  Loader2,
  Calendar,
  Square,
  ArrowRight,
  Share2,
  Terminal,
} from 'lucide-react';
import { modelCardGradient } from '@/lib/models/utils';
import { isChatModelType } from '@/lib/models/types';
import { ModelCardIcon } from './model-card-icon';
import { ModelSpecChips } from './model-metadata-chips';
import { CountryOfConcernNotice } from './country-of-concern-notice';
import { ClampedDescription } from './clamped-description';
import type { DeploymentStatusInfo } from '@/lib/models/deployment-status';
import type { ModelInfo, ModelDeployment } from '@/hooks/use-models';

// Shared with the contrast harness, so it checks the classes this component really uses.
export const EXPIRY_TEXT_CLASS =
  'mb-2 flex items-center gap-1 text-sm font-semibold text-status-neutral';

// Stable class names for buttons
const outlineButtonHoverClass =
  'text-foreground transition-colors hover:bg-white/80 hover:text-foreground hover:shadow-sm dark:hover:bg-white/15 dark:hover:text-foreground dark:hover:shadow-none';
const halfWidthOutlineButtonClass = cn(
  'w-1/2 bg-white/50 dark:bg-white/5 border-0',
  outlineButtonHoverClass,
);
const flexOutlineButtonClass = cn(
  'flex-1 bg-white/50 dark:bg-white/5 border-0',
  outlineButtonHoverClass,
);

function formatLocalDateTime(value: string) {
  const normalizedValue = /(?:[zZ]|[+-]\d{2}:\d{2})$/.test(value)
    ? value
    : `${value.replace(' ', 'T')}Z`;
  const date = new Date(normalizedValue);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

// Memoized Active Model Card component
const ActiveModelCard = memo(
  ({
    model,
    getModelDeployment,
    getStatusInfo,
    handleStopModel,
    openLogsPanel,
    stoppingDeploymentId,
    currentUserId,
  }: {
    model: ModelInfo;
    getModelDeployment: (model: ModelInfo) => ModelDeployment | undefined;
    getStatusInfo: (status: string) => DeploymentStatusInfo;
    handleStopModel: (deploymentId: string, modelName: string) => Promise<void>;
    openLogsPanel: (deploymentId: string, modelName: string) => void;
    stoppingDeploymentId: string | null;
    currentUserId?: string;
  }) => {
    const gradient = modelCardGradient;
    const deployment = getModelDeployment(model);
    const statusInfo = deployment ? getStatusInfo(deployment.status) : null;
    const isDeploymentReady = Boolean(
      deployment &&
        ['ready', 'running'].includes(deployment.status.toLowerCase()),
    );
    const apiDeployments = deployment && isDeploymentReady ? [deployment] : [];
    const isStoppingCurrentDeployment = Boolean(
      deployment?.id && stoppingDeploymentId === deployment.id,
    );
    const isDeploymentOwner = Boolean(
      deployment?.id && currentUserId && deployment.userId === currentUserId,
    );
    const isChatModel = isChatModelType(model.modelType);
    const displayModelName =
      (model as unknown as { name?: string }).name ??
      model.modelName ??
      model.id;

    function handleOpenLogs() {
      if (deployment?.id) {
        openLogsPanel(deployment.id, deployment.modelName || displayModelName);
      }
    }

    return (
      <div
        key={model.id}
        className={cn(
          'relative p-6 rounded-2xl bg-gradient-to-br',
          gradient,
          'shadow-[0_2px_10px_rgba(0,0,0,0.08)] dark:shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)]',
          'backdrop-blur-sm flex flex-col h-full',
        )}
      >
        <ModelCardIcon model={model} displayModelName={displayModelName} />

        {/* Wraps at narrow widths: the name is never truncated. */}
        <div className="mb-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <h3 className="min-w-0 flex-1 basis-40 text-xl font-semibold break-words">
            {displayModelName}
          </h3>
          {statusInfo && (
            // Opaque backing: the tinted chip alone fails contrast on the card gradient.
            <div className="shrink-0 rounded-full bg-background">
              <div
                className={cn(
                  'rounded-full px-2 py-1 text-xs font-medium flex items-center gap-1',
                  statusInfo.colorClass,
                )}
              >
                <statusInfo.icon
                  className={cn('size-3', statusInfo.iconClassName)}
                  aria-hidden
                />
                {statusInfo.label}
              </div>
            </div>
          )}
        </div>

        {deployment?.expiresAt && (
          <p className={EXPIRY_TEXT_CLASS}>
            <Calendar className="size-3 shrink-0" aria-hidden />
            <span>
              Expires{' '}
              <span suppressHydrationWarning>
                {formatLocalDateTime(deployment.expiresAt)}
              </span>
            </span>
          </p>
        )}

        <ClampedDescription
          text={model.description}
          modelName={displayModelName}
        />

        <CountryOfConcernNotice model={model} />

        <div className="mb-6 flex flex-wrap gap-2">
          <ModelSpecChips model={model} />
        </div>

        <div className="mt-auto flex w-full flex-wrap gap-3">
          <PublicApiDialog
            deployments={apiDeployments}
            defaultDeploymentId={isDeploymentReady ? deployment?.id : undefined}
            trigger={
              <Button
                type="button"
                variant="outline"
                className={
                  isChatModel
                    ? halfWidthOutlineButtonClass
                    : flexOutlineButtonClass
                }
                disabled={!isDeploymentReady}
              >
                API
                <span className="sr-only"> for {displayModelName}</span>
              </Button>
            }
          />
          {isChatModel && (
            <Button
              type="button"
              className="w-1/2 group transition-colors hover:bg-primary/90 hover:shadow-sm"
              disabled={!isDeploymentReady}
              asChild={isDeploymentReady}
            >
              {isDeploymentReady && deployment ? (
                <Link href={`/chat?deployment=${deployment.id}`}>
                  Chat
                  <span className="sr-only"> with {displayModelName}</span>
                  <ArrowRight
                    className="ml-2 size-4 transition-transform group-hover:translate-x-1"
                    aria-hidden
                  />
                </Link>
              ) : (
                <>
                  Chat
                  <span className="sr-only"> with {displayModelName}</span>
                  <ArrowRight
                    className="ml-2 size-4 transition-transform group-hover:translate-x-1"
                    aria-hidden
                  />
                </>
              )}
            </Button>
          )}
        </div>

        <div className="mt-3 flex w-full flex-wrap gap-3">
          {isDeploymentOwner && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  className={flexOutlineButtonClass}
                  onClick={(event) => event.stopPropagation()}
                  disabled={Boolean(stoppingDeploymentId) || !deployment?.id}
                >
                  {isStoppingCurrentDeployment ? (
                    <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                  ) : (
                    <Square className="mr-2 size-4" aria-hidden />
                  )}
                  {isStoppingCurrentDeployment ? 'Stopping' : 'Stop'}
                  <span className="sr-only"> {displayModelName}</span>
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Stop {displayModelName}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    The deployment shuts down and its API and chat stop working
                    for everyone using it. You can launch it again from the
                    Model Library.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep running</AlertDialogCancel>
                  <AlertDialogAction
                    className={buttonVariants({ variant: 'destructive' })}
                    onClick={() => {
                      if (deployment?.id) {
                        void handleStopModel(deployment.id, displayModelName);
                      }
                    }}
                  >
                    Stop model
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          <Button
            type="button"
            variant="outline"
            className={flexOutlineButtonClass}
            onClick={handleOpenLogs}
            disabled={!deployment?.id}
            // The logs sheet returns focus here when it closes.
            data-logs-trigger={deployment?.id}
          >
            <Terminal className="mr-2 size-4" aria-hidden />
            Logs
            <span className="sr-only"> for {displayModelName}</span>
          </Button>
          {isDeploymentOwner && (
            <ShareDeploymentDialog
              deploymentId={deployment?.id}
              modelName={deployment?.modelName || displayModelName}
              disabled={!deployment?.id}
              trigger={
                <Button
                  type="button"
                  variant="outline"
                  className={flexOutlineButtonClass}
                  disabled={!deployment?.id}
                >
                  <Share2 className="mr-2 size-4" aria-hidden />
                  Share
                  <span className="sr-only"> {displayModelName}</span>
                </Button>
              }
            />
          )}
        </div>
      </div>
    );
  },
);
ActiveModelCard.displayName = 'ActiveModelCard';

export { ActiveModelCard };
