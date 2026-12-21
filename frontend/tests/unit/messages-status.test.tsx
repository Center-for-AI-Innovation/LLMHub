// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import type { UIMessage } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/message', () => ({
  PreviewMessage: ({ message }: { message: UIMessage }) => (
    <article>{message.id}</article>
  ),
}));
vi.mock('@/components/overview', () => ({
  Overview: () => <div>overview</div>,
}));

import { Messages } from '@/components/messages';

const msg = (id: string, role: 'user' | 'assistant'): UIMessage => ({
  id,
  role,
  parts: [{ type: 'text', text: id }],
});

function renderMessages(isLoading: boolean, messages: UIMessage[]) {
  return (
    <Messages
      chatId="c1"
      isLoading={isLoading}
      votes={[]}
      messages={messages}
      setMessages={() => {}}
      sendMessage={async () => {}}
      isReadonly={false}
      isArtifactVisible={false}
    />
  );
}

afterEach(cleanup);
// jsdom has no layout, so scrolling is a no-op.
Element.prototype.scrollIntoView = () => {};
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

describe('Messages announcements', () => {
  it('announces when a reply starts and when it completes, without the text', () => {
    const user = [msg('hello', 'user')];
    const { rerender } = render(renderMessages(false, user));
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');

    rerender(renderMessages(true, user));
    expect(status.textContent).toBe('Assistant is responding');

    const done = [...user, msg('the answer', 'assistant')];
    rerender(renderMessages(true, done));
    expect(status.textContent).toBe('Assistant is responding');

    rerender(renderMessages(false, done));
    expect(status.textContent).toBe('Response complete');
    expect(status.textContent).not.toContain('the answer');
  });

  it('exposes the conversation as a non-live, focusable log', () => {
    render(renderMessages(false, [msg('hello', 'user')]));
    const log = screen.getByRole('log', { name: 'Conversation' });
    expect(log.getAttribute('aria-live')).toBe('off');
    expect(log.getAttribute('tabindex')).toBe('0');
  });
});
