'use client';

import { isToday, isYesterday, subMonths, subWeeks } from 'date-fns';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { memo, useId, useRef, useState } from 'react';
import { toast } from '@/lib/toast';

import type { AuthUser } from '@/lib/auth/types';
import {
  GlobeIcon,
  LockIcon,
  MoreHorizontalIcon,
  ShareIcon,
  TrashIcon,
} from '@/components/icons';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  sidebarDropdownItemClassName,
  sidebarDropdownSubTriggerClassName,
  useSidebar,
} from '@/components/ui/sidebar';
import type { Chat } from '@/lib/db/schema';
import { cn } from '@/lib/utils';
import { useChatVisibility } from '@/hooks/use-chat-visibility';
import { useChatHistory, useDeleteChat } from '@/hooks/use-chat';
import type { VisibilityType } from '@/components/visibility-selector';

// Shared with the contrast harness, so it checks the classes this component really uses.
export const SIDEBAR_GROUP_HEADING_CLASS = 'font-normal text-muted-foreground';

type GroupedChats = {
  today: Chat[];
  yesterday: Chat[];
  lastWeek: Chat[];
  lastMonth: Chat[];
  older: Chat[];
};

const PureChatItem = ({
  chat,
  isActive,
  onDelete,
  setOpenMobile,
}: {
  chat: Chat;
  isActive: boolean;
  onDelete: (chatId: string) => void;
  setOpenMobile: (open: boolean) => void;
}) => {
  const { visibilityType, setVisibilityType } = useChatVisibility({
    chatId: chat.id,
    initialVisibility: chat.visibility,
  });

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={isActive}>
        <Link
          href={`/chat/${chat.id}`}
          title={chat.title}
          data-chat-link={chat.id}
          onClick={() => setOpenMobile(false)}
        >
          <span>{chat.title}</span>
        </Link>
      </SidebarMenuButton>

      <DropdownMenu modal={true}>
        <DropdownMenuTrigger asChild>
          <SidebarMenuAction
            className="data-[state=open]:bg-sidebar-hover data-[state=open]:text-sidebar-hover-foreground mr-0.5"
            showOnHover={!isActive}
          >
            <MoreHorizontalIcon />
            <span className="sr-only">More options for {chat.title}</span>
          </SidebarMenuAction>
        </DropdownMenuTrigger>

        <DropdownMenuContent side="bottom" align="end">
          <DropdownMenuSub>
            <DropdownMenuSubTrigger
              className={cn('cursor-pointer', sidebarDropdownSubTriggerClassName)}
            >
              <ShareIcon />
              <span>Share</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup
                  value={visibilityType}
                  onValueChange={(value) =>
                    setVisibilityType(value as VisibilityType)
                  }
                >
                  <DropdownMenuRadioItem
                    value="private"
                    className={cn('cursor-pointer', sidebarDropdownItemClassName)}
                  >
                    <LockIcon size={12} />
                    <span className="ml-2">Private</span>
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem
                    value="public"
                    className={cn('cursor-pointer', sidebarDropdownItemClassName)}
                  >
                    <GlobeIcon />
                    <span className="ml-2">Public</span>
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>

          <DropdownMenuItem
            className="cursor-pointer text-destructive focus:bg-destructive/15 focus:text-destructive dark:text-red-500"
            onSelect={() => onDelete(chat.id)}
          >
            <TrashIcon />
            <span>Delete</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
};

export const ChatItem = memo(PureChatItem, (prevProps, nextProps) => {
  if (prevProps.isActive !== nextProps.isActive) return false;
  return true;
});

export function SidebarHistory({ user }: { user: AuthUser | undefined }) {
  const { setOpenMobile } = useSidebar();
  const { id } = useParams();
  const pathname = usePathname();
  
  const {
    data: history,
    isLoading,
  } = useChatHistory(!!user);
  
  const deleteChat = useDeleteChat();

  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const router = useRouter();
  // Where to put focus once the delete dialog closes, since the deleted
  // item's menu trigger no longer exists.
  // undefined: nothing pending; null: no neighbour, so focus "New chat".
  const focusAfterDeleteRef = useRef<string | null | undefined>(undefined);
  const groupIdPrefix = useId();

  const handleDelete = async () => {
    if (!deleteId) return;

    deleteChat.mutate(deleteId, {
      onSuccess: () => {
        toast.success('Chat deleted successfully');
        const ids = history?.map((chat) => chat.id) ?? [];
        const index = ids.indexOf(deleteId);
        focusAfterDeleteRef.current =
          ids[index + 1] ?? ids[index - 1] ?? null;
        setShowDeleteDialog(false);

        if (deleteId === id) {
          router.push('/');
        }
      },
      onError: () => {
        toast.error('Failed to delete chat');
      }
    });
  };

  if (!user) {
    return (
      <SidebarGroup>
        <SidebarGroupContent>
          <div className="px-2 text-muted-foreground w-full flex flex-row justify-center items-center text-sm gap-2">
            Login to see previous chats and deploy different models
          </div>
        </SidebarGroupContent>
      </SidebarGroup>
    );
  }

  if (isLoading) {
    return (
      <SidebarGroup>
        <div className="px-2 py-1 text-xs text-muted-foreground">
          Today
        </div>
        <SidebarGroupContent>
          <div className="flex flex-col">
            {[44, 32, 28, 64, 52].map((item) => (
              <div
                key={item}
                className="rounded-md h-8 flex gap-2 px-2 items-center"
              >
                <div
                  className="h-4 rounded-md flex-1 max-w-[--skeleton-width] bg-sidebar-accent-foreground/10"
                  style={
                    {
                      '--skeleton-width': `${item}%`,
                    } as React.CSSProperties
                  }
                />
              </div>
            ))}
          </div>
        </SidebarGroupContent>
      </SidebarGroup>
    );
  }

  if (history?.length === 0) {
    return (
      <SidebarGroup>
        <SidebarGroupContent>
          <div className="px-2 text-muted-foreground w-full flex flex-row justify-center items-center text-sm gap-2">
            Your conversations will appear here once you start chatting!
          </div>
        </SidebarGroupContent>
      </SidebarGroup>
    );
  }

  const groupChatsByDate = (chats: Chat[]): GroupedChats => {
    const now = new Date();
    const oneWeekAgo = subWeeks(now, 1);
    const oneMonthAgo = subMonths(now, 1);

    return chats.reduce(
      (groups, chat) => {
        const chatDate = new Date(chat.createdAt);

        if (isToday(chatDate)) {
          groups.today.push(chat);
        } else if (isYesterday(chatDate)) {
          groups.yesterday.push(chat);
        } else if (chatDate > oneWeekAgo) {
          groups.lastWeek.push(chat);
        } else if (chatDate > oneMonthAgo) {
          groups.lastMonth.push(chat);
        } else {
          groups.older.push(chat);
        }

        return groups;
      },
      {
        today: [],
        yesterday: [],
        lastWeek: [],
        lastMonth: [],
        older: [],
      } as GroupedChats,
    );
  };

  const groupedChats = history ? groupChatsByDate(history) : null;
  const groups = groupedChats
    ? [
        { key: 'today', label: 'Today', chats: groupedChats.today },
        { key: 'yesterday', label: 'Yesterday', chats: groupedChats.yesterday },
        { key: 'lastWeek', label: 'Last 7 days', chats: groupedChats.lastWeek },
        { key: 'lastMonth', label: 'Last 30 days', chats: groupedChats.lastMonth },
        { key: 'older', label: 'Older', chats: groupedChats.older },
      ].filter((group) => group.chats.length > 0)
    : [];

  return (
    <>
      {groups.map((group, index) => {
        const labelId = `${groupIdPrefix}-${group.key}`;
        return (
          <SidebarGroup
            key={group.key}
            role="group"
            aria-labelledby={labelId}
            className={cn('py-0', index > 0 && 'mt-4')}
          >
            <SidebarGroupLabel asChild>
              <h3 id={labelId} className={SIDEBAR_GROUP_HEADING_CLASS}>
                {group.label}
              </h3>
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.chats.map((chat) => (
                  <ChatItem
                    key={chat.id}
                    chat={chat}
                    isActive={chat.id === id}
                    onDelete={(chatId) => {
                      setDeleteId(chatId);
                      setShowDeleteDialog(true);
                    }}
                    setOpenMobile={setOpenMobile}
                  />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        );
      })}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            const nextId = focusAfterDeleteRef.current;
            if (nextId === undefined) return;
            focusAfterDeleteRef.current = undefined;
            event.preventDefault();
            const target =
              (nextId &&
                document.querySelector<HTMLElement>(
                  `[data-chat-link="${nextId}"]`,
                )) ||
              document.querySelector<HTMLElement>('[data-new-chat]');
            target?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. This will permanently delete your
              chat and remove it from our servers.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>
              Continue
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
