// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/use-models', () => ({
  useDeploymentLogs: () => ({
    data: {
      deployment: { status: 'running', modelName: 'Llama' },
      logs: { stdout: ['started', 'ready'], stderr: ['warn: slow'] },
    },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

import { DeploymentLogsPanel } from '@/components/deployment-logs-panel';

afterEach(cleanup);
Element.prototype.scrollIntoView = () => {};
window.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList;

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-logs-trigger="dep-1"
        onClick={() => setOpen(true)}
      >
        Logs for Llama
      </button>
      <DeploymentLogsPanel
        open={open}
        onOpenChange={setOpen}
        deploymentId="dep-1"
        modelName="Llama"
      />
    </>
  );
}

describe('DeploymentLogsPanel', () => {
  it('uses tabs for the streams, a non-live log, and named buttons', () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('Logs for Llama'));

    expect(screen.getByRole('tablist', { name: 'Log stream' })).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: /stdout/ }).getAttribute('aria-selected'),
    ).toBe('true');
    const log = screen.getByRole('log', { name: 'stdout for Llama' });
    expect(log.getAttribute('aria-live')).toBe('off');
    expect(log.getAttribute('tabindex')).toBe('0');

    expect(screen.getByRole('button', { name: 'Refresh logs' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Copy stdout logs' }),
    ).toBeTruthy();
    const follow = screen.getByRole('button', { name: 'Follow new output' });
    expect(follow.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(follow);
    expect(follow.getAttribute('aria-pressed')).toBe('false');

    expect(screen.getByRole('status').textContent).toContain('Running');
  });

  it('returns focus to the Logs button when closed, even if it never had focus', async () => {
    render(<Harness />);
    const opener = screen.getByText('Logs for Llama');
    fireEvent.click(opener);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});
