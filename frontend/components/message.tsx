'use client';

import type { ChatRequestOptions, UIMessage } from 'ai';
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

import type { Vote } from '@/lib/db/schema';

import { PencilEditIcon, SparklesIcon } from './icons';
import { Markdown } from './markdown';
import { MessageActions } from './message-actions';
import { PreviewAttachment } from './preview-attachment';
import {
  cn,
  getDisplayContentFromUIMessage,
  getFilePartsFromUIMessage,
} from '@/lib/utils';
import { Button } from './ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { MessageEditor } from './message-editor';
import { MessageReasoning } from './message-reasoning';
import type { UploadedAttachment } from '@/lib/chat-attachments';

const PurePreviewMessage = ({
  chatId,
  message,
  vote,
  isLoading,
  setMessages,
  sendMessage,
  isReadonly,
}: {
  chatId: string;
  message: UIMessage;
  vote: Vote | undefined;
  isLoading: boolean;
  setMessages: (
    messages: UIMessage[] | ((messages: UIMessage[]) => UIMessage[]),
  ) => void;
  sendMessage: (message?: any, options?: ChatRequestOptions) => Promise<void>;
  isReadonly: boolean;
}) => {
  const [mode, setMode] = useState<'view' | 'edit'>('view');
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  // Leaving edit mode (cancel, Escape or send) returns focus to Edit.
  useEffect(() => {
    if (mode === 'view' && wasEditing.current) {
      editButtonRef.current?.focus();
    }
    wasEditing.current = mode === 'edit';
  }, [mode]);
  const {
    text: messageText,
    reasoning: reasoningText,
    hasStreamingThinkTag,
  } = getDisplayContentFromUIMessage(message);
  const hasReasoningPart = message.parts.some(
    (part) => part.type === 'reasoning',
  );
  const hasActiveReasoningPart = message.parts.some(
    (part) => part.type === 'reasoning' && part.state !== 'done',
  );
  const isActiveAssistantMessage =
    isLoading && message.role === 'assistant' && messageText.length === 0;
  const isReasoningStreaming =
    isLoading &&
    (hasStreamingThinkTag ||
      hasActiveReasoningPart ||
      hasReasoningPart ||
      isActiveAssistantMessage);
  const shouldShowReasoning = reasoningText.length > 0 || isReasoningStreaming;
  const fileParts = getFilePartsFromUIMessage(message);

  return (
    <AnimatePresence>
      <motion.article
        className="w-full mx-auto max-w-3xl px-4 group/message"
        initial={{ y: 5, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        data-role={message.role}
        aria-busy={isLoading && message.role === 'assistant' ? true : undefined}
      >
        <h2 className="sr-only">
          {message.role === 'user' ? 'You said' : 'Assistant said'}
        </h2>
        <div
          className={cn(
            'flex gap-4 w-full group-data-[role=user]/message:ml-auto group-data-[role=user]/message:max-w-[min(42rem,100%)]',
            {
              'w-full': mode === 'edit',
              'group-data-[role=user]/message:w-fit': mode !== 'edit',
            },
          )}
        >
          {message.role === 'assistant' && (
            <div
              aria-hidden="true"
              className="size-8 flex items-center rounded-full justify-center ring-1 shrink-0 ring-border bg-background"
            >
              <div className="translate-y-px">
                <SparklesIcon size={14} />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-4 w-full min-w-0">
            {fileParts.length > 0 && (
              <div className="flex flex-row justify-end gap-2">
                {fileParts.map((filePart) => (
                  <PreviewAttachment
                    key={filePart.url}
                    attachment={
                      {
                        url: filePart.url,
                        name: filePart.filename,
                        contentType: filePart.mediaType,
                      } satisfies UploadedAttachment
                    }
                  />
                ))}
              </div>
            )}

            {shouldShowReasoning && (
              <MessageReasoning
                isStreaming={isReasoningStreaming}
                reasoning={reasoningText}
              />
            )}

            {messageText && mode === 'view' && (
              <div className="flex flex-row gap-2 items-start">
                {message.role === 'user' && !isReadonly && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        ref={editButtonRef}
                        variant="ghost"
                        aria-label="Edit message"
                        className="px-2 h-fit rounded-full text-muted-foreground opacity-0 group-hover/message:opacity-100 group-focus-within/message:opacity-100 focus-visible:opacity-100"
                        onClick={() => {
                          setMode('edit');
                        }}
                      >
                        <PencilEditIcon />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Edit message</TooltipContent>
                  </Tooltip>
                )}

                <div
                  className={cn('flex flex-col gap-4 min-w-0', {
                    // Links inherit the bubble's text colour so they stay readable.
                    'bg-primary text-primary-foreground px-3 py-2 rounded-xl [&_a]:text-primary-foreground':
                      message.role === 'user',
                  })}
                >
                  <Markdown>{messageText}</Markdown>
                </div>
              </div>
            )}

            {message.role === 'user' && messageText && mode === 'edit' && (
              <div className="flex flex-row gap-2 items-start">
                <div className="size-8" />

                <MessageEditor
                  key={message.id}
                  message={message}
                  setMode={setMode}
                  setMessages={setMessages}
                  sendMessage={sendMessage}
                />
              </div>
            )}

            {!isReadonly && (
              <MessageActions
                key={`action-${message.id}`}
                chatId={chatId}
                message={message}
                vote={vote}
                isLoading={isLoading}
              />
            )}
          </div>
        </div>
      </motion.article>
    </AnimatePresence>
  );
};

export const PreviewMessage = PurePreviewMessage;
