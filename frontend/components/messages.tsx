import type { ChatRequestOptions, UIMessage } from 'ai';
import { ArrowDownIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PreviewMessage } from './message';
import { useScrollToBottom } from './use-scroll-to-bottom';
import { Overview } from './overview';
import { Button } from './ui/button';
import type { Vote } from '@/lib/db/schema';

interface MessagesProps {
  chatId: string;
  isLoading: boolean;
  votes: Array<Vote> | undefined;
  messages: Array<UIMessage>;
  setMessages: (
    messages: UIMessage[] | ((messages: UIMessage[]) => UIMessage[]),
  ) => void;
  sendMessage: (message?: any, options?: ChatRequestOptions) => Promise<void>;
  isReadonly: boolean;
  isArtifactVisible: boolean;
}

const scrollAreaClassName =
  'flex-1 overflow-y-auto py-8 space-y-6 scrollbar-thin scrollbar-thumb-primary/10 hover:scrollbar-thumb-primary/20 scrollbar-track-transparent';

export function Messages({
  chatId,
  isLoading,
  votes,
  messages,
  setMessages,
  sendMessage,
  isReadonly,
  isArtifactVisible,
}: MessagesProps) {
  const isTemporaryChat = chatId === 'new';
  const [containerRef, endRef, isAtBottom, scrollToBottom] =
    useScrollToBottom<HTMLDivElement>();
  const latestMessage = messages.at(-1);
  const latestMessageId = latestMessage?.id;

  // One polite announcement per reply. The response text itself is not read
  // out: screen reader users read it in the log when they choose to.
  const [announcement, setAnnouncement] = useState('');
  const [wasLoading, setWasLoading] = useState(isLoading);
  if (isLoading !== wasLoading) {
    setWasLoading(isLoading);
    setAnnouncement(
      isLoading ? 'Assistant is responding' : 'Response complete',
    );
  }

  // Sending a message always brings the conversation back to the bottom.
  const messageCount = useRef(messages.length);
  useEffect(() => {
    if (
      messages.length > messageCount.current &&
      latestMessage?.role === 'user'
    ) {
      scrollToBottom();
    }
    messageCount.current = messages.length;
  }, [messages.length, latestMessage?.role, scrollToBottom]);

  const hasMessages = messages.length > 0;

  // One scroll container in both states, so the scroll hook stays attached to it.
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <div
        ref={containerRef}
        {...(hasMessages && {
          role: 'log',
          'aria-label': 'Conversation',
          'aria-live': 'off' as const,
          tabIndex: 0,
        })}
        className={`${scrollAreaClassName} ${hasMessages ? 'my-8' : ''} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
      >
        {hasMessages ? (
          messages.map((message) => (
            <PreviewMessage
              key={message.id}
              chatId={chatId}
              message={message}
              vote={
                isTemporaryChat
                  ? undefined
                  : votes?.find((v) => v.messageId === message.id)
              }
              isLoading={isLoading && message.id === latestMessageId}
              setMessages={setMessages}
              sendMessage={sendMessage}
              isReadonly={isReadonly}
            />
          ))
        ) : (
          <Overview isArtifactVisible={isArtifactVisible} />
        )}
        <div ref={endRef} className="h-[24px]" />
      </div>

      {hasMessages && !isAtBottom && (
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Scroll to latest message"
          className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full shadow-md"
          onClick={() => {
            scrollToBottom({ smooth: true });
            // The button disappears once at the bottom; keep focus in the conversation.
            containerRef.current?.focus({ preventScroll: true });
          }}
        >
          <ArrowDownIcon aria-hidden />
        </Button>
      )}
    </div>
  );
}
