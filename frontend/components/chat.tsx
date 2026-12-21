'use client';

import type { ChatRequestOptions, UIMessage } from 'ai';
import { DefaultChatTransport } from 'ai';
import { useChat } from '@ai-sdk/react';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { useQueryClient } from '@tanstack/react-query';

import type { Vote } from '@/lib/db/schema';
import { fetcher, generateUUID } from '@/lib/utils';
import type { UploadedAttachment } from '@/lib/chat-attachments';

import { MultimodalInput } from './multimodal-input';
import { Messages } from './messages';
import type { VisibilityType } from '@/lib/chat-visibility';
import { toast } from '@/components/ui/use-toast';
import {
  isGuestLimitErrorMessage,
  normalizeChatRequestError,
} from '@/lib/chat-client-errors';
import {
  GUEST_CHAT_MAX_MESSAGES,
  getGuestMessageCount,
} from '@/lib/guest-chat';
import { useModelSelector } from '@/hooks/use-model-selector';
import { getVllmChatEndpoint } from '@/hooks/use-vllm-deployment';
import { useNewChat } from '@/hooks/use-new-chat';
import { usePendingChat } from '@/hooks/use-pending-chat';

const VLLM_DEPLOYMENT_PREFIX = 'vllm-deployment:';

function getSelectedVllmDeploymentId(model: string): string | null {
  if (!model.startsWith(VLLM_DEPLOYMENT_PREFIX)) {
    return null;
  }

  const deploymentId = model.slice(VLLM_DEPLOYMENT_PREFIX.length).trim();
  return deploymentId.length > 0 ? deploymentId : null;
}

function isAlwaysOnModel(model: string): boolean {
  return model === 'always-on-model';
}

// Helper to determine API endpoint based on the selected model
const getApiEndpoint = (model: string) => {
  if (isAlwaysOnModel(model)) {
    return '/api/public/chat';
  }

  const selectedDeploymentId = getSelectedVllmDeploymentId(model);
  if (selectedDeploymentId) {
    return getVllmChatEndpoint(selectedDeploymentId);
  }

  // Chat models are always the always-on model or a deployment
  // (/api/chat/models), so anything else falls back to the default.
  return '/api/public/chat';
};

const showErrorToast = (message: string) => {
  toast({
    title: 'Request failed',
    description: message,
    variant: 'destructive',
  });
};

const areMessagesEquivalent = (left: UIMessage, right: UIMessage): boolean => {
  if (left.id === right.id) {
    return true;
  }

  return left.role === right.role && JSON.stringify(left.parts) === JSON.stringify(right.parts);
};

const isPrefixOf = (candidate: UIMessage[], full: UIMessage[]): boolean => {
  if (candidate.length > full.length) {
    return false;
  }

  return candidate.every((message, index) => {
    const target = full[index];
    return target ? areMessagesEquivalent(message, target) : false;
  });
};

function getGuestMessageCountFromCookie(): number {
  if (typeof document === 'undefined') {
    return 0;
  }
  return getGuestMessageCount(document.cookie);
}

function handleChatRequestError({
  error,
  isGuestMode,
  onGuestLimitReached,
}: {
  error: unknown;
  isGuestMode: boolean;
  onGuestLimitReached?: () => void;
}) {
  const errorMessage = normalizeChatRequestError(error);
  if (isGuestMode && isGuestLimitErrorMessage(errorMessage)) {
    onGuestLimitReached?.();
    return;
  }
  showErrorToast(errorMessage);
}

// Inner component that handles the actual chat logic.
function ChatInner({
  chatId,
  apiEndpoint,
  selectedModel,
  initialMessages,
  initialVotes,
  isTemporaryChat,
  isReadonly,
  isGuestMode,
  isModelReady,
  hasNoModels,
  onGuestLimitReached,
  initialPrompt,
}: {
  chatId: string;
  apiEndpoint: string;
  selectedModel: string;
  initialMessages: Array<UIMessage>;
  initialVotes?: Array<Vote>;
  isTemporaryChat: boolean;
  isReadonly: boolean;
  isGuestMode: boolean;
  isModelReady: boolean;
  hasNoModels: boolean;
  onGuestLimitReached?: () => void;
  initialPrompt?: string;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [votes, setVotes] = useState<Array<Vote>>(initialVotes || []);
  const [attachments, setAttachments] = useState<Array<UploadedAttachment>>([]);
  const [input, setInput] = useState('');
  const hasAutoSentInitialPrompt = useRef(false);
  const autoSentPendingRef = useRef(false);
  const setHasDraftMessages = useNewChat((state) => state.setHasDraftMessages);

  const routeAwareChatId = useMemo(
    () => `${chatId}:${selectedModel}:${apiEndpoint}`,
    [chatId, selectedModel, apiEndpoint],
  );

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: apiEndpoint,
        headers: {
          // This header specifies that the API should return the response in the streaming format
          'x-response-format': 'ai-sdk',
        },
        prepareSendMessagesRequest: ({
          messages,
          trigger,
          messageId,
          body,
          headers,
          credentials,
        }) => {
          return {
            api: apiEndpoint,
            headers,
            credentials,
            body: {
              ...body,
              id: chatId,
              messages,
              trigger,
              messageId,
              selectedChatModel: selectedModel,
            },
          };
        },
      }),
    [apiEndpoint, chatId, selectedModel],
  );

  const {
    messages,
    setMessages,
    sendMessage,
    stop,
    status,
  } = useChat({
    id: routeAwareChatId,
    transport,
    messages: initialMessages,
    generateId: generateUUID,
    onFinish: () => {
      queryClient.invalidateQueries({ queryKey: ['chatHistory'] });
    },
    onError: (error) => {
      handleChatRequestError({ error, isGuestMode, onGuestLimitReached });
    },
  });

  const isLoading = status === 'submitted' || status === 'streaming';

  const guardedSendMessage = async (
    message?: any,
    options?: ChatRequestOptions,
  ): Promise<void> => {
    if (!isModelReady) {
      showErrorToast('Model options are still loading. Please try again shortly.');
      return;
    }

    if (
      isGuestMode &&
      getGuestMessageCountFromCookie() >= GUEST_CHAT_MAX_MESSAGES
    ) {
      onGuestLimitReached?.();
      return;
    }

    // For the first message of a logged-in temporary chat, stash the payload
    // and redirect to the real /chat/[id] route so that the stream starts there
    // rather than on the transient /chat page.
    if (isTemporaryChat && !isGuestMode && messages.length === 0) {
      usePendingChat.getState().set(chatId, { message, options });
      router.replace(`/chat/${chatId}`);
      return;
    }

    try {
      await sendMessage(message, options);
    } catch (error) {
      handleChatRequestError({ error, isGuestMode, onGuestLimitReached });
    }
  };

  const lastNonEmptyMessagesRef = useRef<Array<UIMessage>>(initialMessages);
  const previousSessionRouteRef = useRef(`${selectedModel}|${apiEndpoint}`);

  useEffect(() => {
    if (messages.length === 0) {
      return;
    }

    const snapshot = lastNonEmptyMessagesRef.current;
    const isTruncatedRouteTransition =
      snapshot.length > messages.length && isPrefixOf(messages, snapshot);

    if (isTruncatedRouteTransition) {
      return;
    }

    lastNonEmptyMessagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    const currentSessionRoute = `${selectedModel}|${apiEndpoint}`;
    if (previousSessionRouteRef.current === currentSessionRoute) {
      return;
    }

    previousSessionRouteRef.current = currentSessionRoute;
    const previousMessages = lastNonEmptyMessagesRef.current;

    if (previousMessages.length === 0) {
      return;
    }

    setMessages((currentMessages) => {
      if (currentMessages.length === 0) {
        return previousMessages;
      }

      const isPrefixOfPrevious =
        currentMessages.length < previousMessages.length &&
        isPrefixOf(currentMessages, previousMessages);

      return isPrefixOfPrevious ? previousMessages : currentMessages;
    });
  }, [selectedModel, apiEndpoint, setMessages]);

  useEffect(() => {
    if (!isTemporaryChat) {
      setHasDraftMessages(false);
      return;
    }

    setHasDraftMessages(messages.length > 0);
  }, [isTemporaryChat, messages.length, setHasDraftMessages]);

  useEffect(() => {
    // Wait until the page has resolved the model to send to: firing earlier
    // would race the options fetch and target a default or stale model.
    if (!isModelReady) {
      return;
    }

    if (!initialPrompt || hasAutoSentInitialPrompt.current) {
      return;
    }

    if (messages.length > 0) {
      return;
    }

    hasAutoSentInitialPrompt.current = true;
    // Route through guardedSendMessage so that logged-in temporary chats
    // redirect to /chat/[id] before streaming begins.
    void guardedSendMessage({ text: initialPrompt });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt, isModelReady, messages.length]);

  // On the real /chat/[id] route, fire the stashed payload from a prior redirect
  // and immediately clear the store so it never runs twice.
  useEffect(() => {
    if (isTemporaryChat || autoSentPendingRef.current || messages.length > 0) {
      return;
    }
    const pending = usePendingChat.getState().pending[chatId];
    if (!pending) return;
    autoSentPendingRef.current = true;
    usePendingChat.getState().clear(chatId);
    void guardedSendMessage(pending.message, pending.options);
    // guardedSendMessage is stable for the lifetime of this ChatInner mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTemporaryChat, chatId, messages.length]);

  const { data: fetchedVotes } = useSWR<Array<Vote>>(
    !isTemporaryChat && !initialVotes ? `/api/vote?chatId=${chatId}` : null,
    fetcher,
  );

  useEffect(() => {
    if (fetchedVotes) {
      setVotes(fetchedVotes);
    }
  }, [fetchedVotes]);

  return (
    <>
      <div className="flex flex-col min-w-0 h-full bg-transparent">
        <div className="relative flex-1 overflow-hidden">
          <div className="absolute inset-0 flex flex-col">
            <Messages
              chatId={chatId}
              isLoading={isLoading}
              votes={votes}
              messages={messages}
              setMessages={setMessages}
              sendMessage={guardedSendMessage}
              isReadonly={isReadonly}
            />

            <div className="shrink-0 bg-transparent">
              <div className="max-w-3xl mx-auto px-4">
                <div className="flex pb-4 md:pb-6 gap-2 w-full">
                  {!isReadonly && (
                    <MultimodalInput
                      input={input}
                      setInput={setInput}
                      isLoading={isLoading}
                      stop={stop}
                      attachments={attachments}
                      setAttachments={setAttachments}
                      messages={messages}
                      setMessages={setMessages}
                      sendMessage={guardedSendMessage}
                      isGuestMode={isGuestMode}
                      disabled={!isModelReady}
                      hasNoModels={hasNoModels}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

    </>
  );
}

export function Chat({
  id,
  initialMessages,
  initialVotes,
  selectedVisibilityType: _selectedVisibilityType,
  isReadonly,
  isGuestMode = false,
  isModelReady = true,
  hasNoModels = false,
  onGuestLimitReached,
  initialPrompt,
  resetVersion = 0,
  onResolvedChatId,
}: {
  id: string;
  initialMessages: Array<UIMessage>;
  initialVotes?: Array<Vote>;
  selectedVisibilityType: VisibilityType;
  isReadonly: boolean;
  isGuestMode?: boolean;
  isModelReady?: boolean;
  hasNoModels?: boolean;
  onGuestLimitReached?: () => void;
  initialPrompt?: string;
  resetVersion?: number;
  onResolvedChatId?: (chatId: string) => void;
}) {
  const { selectedModel, setSelectedModel } = useModelSelector();
  const effectiveSelectedModel = isGuestMode ? 'always-on-model' : selectedModel;
  const isTemporaryChat = id === 'new';
  const chatKey = isTemporaryChat ? `new:${resetVersion}` : `id:${id}`;
  const [chatIdentity, setChatIdentity] = useState(() => ({
    key: chatKey,
    chatId: isTemporaryChat ? generateUUID() : id,
  }));

  useEffect(() => {
    setChatIdentity((prev) => {
      if (prev.key === chatKey) return prev;
      return { key: chatKey, chatId: isTemporaryChat ? generateUUID() : id };
    });
  }, [chatKey, isTemporaryChat, id]);

  const chatId = chatIdentity.chatId;

  // Determine API endpoint based on the selected model
  const apiEndpoint = getApiEndpoint(effectiveSelectedModel);

  useEffect(() => {
    onResolvedChatId?.(chatId);
  }, [chatId, onResolvedChatId]);

  useEffect(() => {
    if (isGuestMode) {
      setSelectedModel('always-on-model');
    }
  }, [isGuestMode, setSelectedModel]);

  return (
    <ChatInner
      key={chatId}
      chatId={chatId}
      apiEndpoint={apiEndpoint}
      selectedModel={effectiveSelectedModel}
      initialMessages={initialMessages}
      initialVotes={initialVotes}
      isTemporaryChat={isTemporaryChat}
      isReadonly={isReadonly}
      isGuestMode={isGuestMode}
      isModelReady={isModelReady}
      hasNoModels={hasNoModels}
      onGuestLimitReached={onGuestLimitReached}
      initialPrompt={initialPrompt}
    />
  );
}
