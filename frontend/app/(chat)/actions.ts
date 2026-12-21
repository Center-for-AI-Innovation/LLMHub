'use server';

import { cookies } from 'next/headers';
import { auth } from '@/app/(auth)/auth';
import { randomUUID } from 'node:crypto';

import {
  deleteMessagesByChatIdAfterTimestamp,
  getMessageById,
  updateChatVisiblityById,
  saveChat,
} from '@/lib/db/queries';
import type { VisibilityType } from '@/lib/chat-visibility';

export async function createChat() {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error('Not authenticated');
  }

  const id = randomUUID();
  await saveChat({
    id,
    userId: session.user.id,
    title: 'New Chat',
    isBrowserChat: true,
  });

  return { id };
}

export async function saveChatModelAsCookie(model: string) {
  const cookieStore = await cookies();
  cookieStore.set('chat-model', model);
}

export async function deleteTrailingMessages({ id }: { id: string }) {
  const [message] = await getMessageById({ id });

  await deleteMessagesByChatIdAfterTimestamp({
    chatId: message.chatId,
    timestamp: message.createdAt,
  });
}

export async function updateChatVisibility({
  chatId,
  visibility,
}: {
  chatId: string;
  visibility: VisibilityType;
}) {
  await updateChatVisiblityById({ chatId, visibility });
}
