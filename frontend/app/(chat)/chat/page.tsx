'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Chat } from '@/components/chat';
import { Loader2 } from 'lucide-react';
import { useSession } from '@/hooks/use-auth';
import { toast } from '@/lib/toast';
import { useModelSelector } from '@/hooks/use-model-selector';
import { useChatModels } from '@/hooks/use-models';
import { useNewChat } from '@/hooks/use-new-chat';
import { pickChatModel } from '@/lib/chat-model-selection';
import { getLoginPath } from '@/lib/auth/paths';
import { navigateToLogin } from '@/lib/auth/navigation';

export default function ChatPage() {
  const searchParams = useSearchParams();
  const query = searchParams?.get('query');
  const deploymentIdFromUrl = searchParams?.get('deployment')?.trim() || null;
  const { setSelectedModel } = useModelSelector();
  const resetVersion = useNewChat((state) => state.resetVersion);
  const [activeChatId, setActiveChatId] = useState('new');
  const {
    data: chatModelOptions = [],
    isFetchedAfterMount,
    isSuccess,
    isError,
  } = useChatModels();
  // The URL deployment (null: no ?deployment=) whose selection has been
  // resolved. Deliberately starts `undefined` — not `null` — so that even a
  // no-param URL starts unresolved and sends wait for the options fetch.
  // Client navigation between query strings keeps this page mounted, so a
  // different ?deployment= must re-enter the unresolved state; comparing
  // against the current URL id does that during render, before ChatInner's
  // effects could fire against a stale resolution.
  const [resolvedDeploymentId, setResolvedDeploymentId] = useState<
    string | null | undefined
  >();
  const isModelResolved = resolvedDeploymentId === deploymentIdFromUrl;

  // Optimistic pre-selection; validated (or replaced) by the pick effect
  // once the options fetch settles.
  useEffect(() => {
    if (deploymentIdFromUrl) {
      setSelectedModel(`vllm-deployment:${deploymentIdFromUrl}`);
    }
  }, [deploymentIdFromUrl, setSelectedModel]);

  const currentPath = searchParams?.toString()
    ? `/chat?${searchParams.toString()}`
    : '/chat';
  const { data: session, isLoading } = useSession();

  const handleGuestLimitReached = () => {
    toast.error('Guest chat limit reached. Please sign in to continue.');
    navigateToLogin(getLoginPath(currentPath));
  };

  // Guests always chat with the hardcoded always-on model, so they never wait
  // on the options fetch.
  const isModelReady = isModelResolved || !session?.user;
  // A successful fetch with zero options: no model to send to. Keep the
  // composer disabled with a no-models message instead of a "Loading..." one.
  const hasNoModels =
    !isModelReady &&
    isFetchedAfterMount &&
    isSuccess &&
    chatModelOptions.length === 0;

  useEffect(() => {
    // Select once per URL deployment, from this mount's successful fetch: a
    // cached list may not yet include a deployment that just became ready, and
    // later refetches must not override a model the user picked by hand.
    if (isModelResolved || !isFetchedAfterMount || !isSuccess) {
      return;
    }

    const { modelId, deploymentUnavailable } = pickChatModel(
      chatModelOptions,
      deploymentIdFromUrl,
    );
    if (!modelId) {
      // No options: nothing to select or fall back to. Stay unresolved so
      // sends stay disabled; a later refetch with options resolves here.
      return;
    }
    setSelectedModel(modelId);
    if (deploymentUnavailable) {
      toast.info(
        "That deployment isn't available. It may have stopped, or you may not have access.",
      );
    }
    // Sends (including the ?query= auto-send) wait for this: the picked model
    // is guaranteed to come from the fetched options.
    setResolvedDeploymentId(deploymentIdFromUrl);
  }, [
    chatModelOptions,
    deploymentIdFromUrl,
    isFetchedAfterMount,
    isModelResolved,
    isSuccess,
    setSelectedModel,
  ]);

  // Never block sends forever: when the options fetch fails, fall back to the
  // current selection (default, previous, or URL deployment). The mount-time
  // initializer only covers the first URL deployment, so select a later one here.
  useEffect(() => {
    if (!isError || isModelResolved) {
      return;
    }
    if (deploymentIdFromUrl) {
      setSelectedModel(`vllm-deployment:${deploymentIdFromUrl}`);
    }
    setResolvedDeploymentId(deploymentIdFromUrl);
  }, [deploymentIdFromUrl, isError, isModelResolved, setSelectedModel]);

  // Check authentication
  if (isLoading) {
    return (
      <div className="flex flex-col h-full bg-gradient-to-b from-background via-primary/5 to-background rounded-xl">
        <div className="flex-1 overflow-hidden pt-2">
          <div className="flex flex-col items-center justify-center h-full">
            <Loader2 className="size-8 animate-spin text-primary" aria-hidden />
            <p role="status" className="mt-2 text-sm text-muted-foreground">
              Loading chat...
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-gradient-to-b from-background via-primary/5 to-background rounded-xl">
      <h1 className="sr-only">New chat</h1>
      <div className="flex-1 overflow-hidden rounded-xl">
        <Chat
          resetVersion={resetVersion}
          id="new"
          onResolvedChatId={setActiveChatId}
          initialMessages={[]}
          selectedVisibilityType="private"
          isReadonly={false}
          isGuestMode={!session?.user}
          isModelReady={isModelReady}
          hasNoModels={hasNoModels}
          onGuestLimitReached={handleGuestLimitReached}
          initialPrompt={query || undefined}
        />
      </div>
    </div>
  );
}
