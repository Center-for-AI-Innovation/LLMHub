import type { UIMessage } from 'ai';
import { toast } from '@/lib/toast';
import { useSWRConfig } from 'swr';

import type { Vote } from '@/lib/db/schema';

import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { CopyIcon } from './icons';
import { Button } from './ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from './ui/tooltip';
import { memo } from 'react';
import equal from 'fast-deep-equal';
import { cn, getTextFromUIMessage } from '@/lib/utils';

export function PureMessageActions({
  chatId,
  message,
  vote,
  isLoading,
}: {
  chatId: string;
  message: UIMessage;
  vote: Vote | undefined;
  isLoading: boolean;
}) {
  const { mutate } = useSWRConfig();

  if (isLoading) return null;
  if (message.role === 'user') return null;
  if (
    message.parts.some(
      (part) => part.type.startsWith('tool-') || part.type === 'dynamic-tool',
    )
  )
    return null;

  const isUpvoted = vote?.isUpvoted === true;
  const isDownvoted = vote !== undefined && !vote.isUpvoted;

  return (
    <TooltipProvider delayDuration={0}>
      <div className="flex flex-row gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              className="py-1 px-2 h-fit text-muted-foreground"
              variant="outline"
              aria-label="Copy response"
              onClick={async () => {
                await navigator.clipboard.writeText(
                  getTextFromUIMessage(message),
                );
                toast.success('Copied to clipboard!');
              }}
            >
              <CopyIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Copy response</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              className={cn(
                'py-1 px-2 h-fit text-muted-foreground',
                isUpvoted && 'bg-accent text-foreground',
              )}
              variant="outline"
              aria-label="Upvote response"
              aria-pressed={isUpvoted}
              onClick={async () => {
                if (isUpvoted) return;
                const upvote = fetch('/api/vote', {
                  method: 'PATCH',
                  body: JSON.stringify({
                    chatId,
                    messageId: message.id,
                    type: 'up',
                  }),
                });

                toast.promise(upvote, {
                  loading: 'Upvoting Response...',
                  success: () => {
                    mutate<Array<Vote>>(
                      `/api/vote?chatId=${chatId}`,
                      (currentVotes) => {
                        if (!currentVotes) return [];

                        const votesWithoutCurrent = currentVotes.filter(
                          (vote) => vote.messageId !== message.id,
                        );

                        return [
                          ...votesWithoutCurrent,
                          {
                            chatId,
                            messageId: message.id,
                            isUpvoted: true,
                          },
                        ];
                      },
                      { revalidate: false },
                    );

                    return 'Upvoted Response!';
                  },
                  error: 'Failed to upvote response.',
                });
              }}
            >
              <ThumbsUp
                aria-hidden
                className={cn(isUpvoted && 'fill-current')}
              />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Upvote response</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              className={cn(
                'py-1 px-2 h-fit text-muted-foreground',
                isDownvoted && 'bg-accent text-foreground',
              )}
              variant="outline"
              aria-label="Downvote response"
              aria-pressed={isDownvoted}
              onClick={async () => {
                if (isDownvoted) return;
                const downvote = fetch('/api/vote', {
                  method: 'PATCH',
                  body: JSON.stringify({
                    chatId,
                    messageId: message.id,
                    type: 'down',
                  }),
                });

                toast.promise(downvote, {
                  loading: 'Downvoting Response...',
                  success: () => {
                    mutate<Array<Vote>>(
                      `/api/vote?chatId=${chatId}`,
                      (currentVotes) => {
                        if (!currentVotes) return [];

                        const votesWithoutCurrent = currentVotes.filter(
                          (vote) => vote.messageId !== message.id,
                        );

                        return [
                          ...votesWithoutCurrent,
                          {
                            chatId,
                            messageId: message.id,
                            isUpvoted: false,
                          },
                        ];
                      },
                      { revalidate: false },
                    );

                    return 'Downvoted Response!';
                  },
                  error: 'Failed to downvote response.',
                });
              }}
            >
              <ThumbsDown
                aria-hidden
                className={cn(isDownvoted && 'fill-current')}
              />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Downvote response</TooltipContent>
        </Tooltip>
      </div>
    </TooltipProvider>
  );
}

export const MessageActions = memo(
  PureMessageActions,
  (prevProps, nextProps) => {
    if (!equal(prevProps.vote, nextProps.vote)) return false;
    if (prevProps.isLoading !== nextProps.isLoading) return false;

    return true;
  },
);
