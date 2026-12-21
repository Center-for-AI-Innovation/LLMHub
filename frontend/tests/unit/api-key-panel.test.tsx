// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mutateAsync = vi.fn(async () => ({
  apiKey: 'sk-new-key',
  expiresAt: '2027-01-01T00:00:00Z',
}));
vi.mock('@/hooks/use-api-key', () => ({
  useGenerateApiKey: () => ({ mutateAsync, isPending: false }),
}));
vi.mock('@/hooks/use-models', () => ({
  useModelDeployments: () => ({ data: [] }),
}));
vi.mock('@/components/public-api-dialog', () => ({
  PublicApiDialog: ({ trigger }: { trigger: React.ReactNode }) => trigger,
}));

import { ApiKeyPanel } from '@/components/user-profile/api-key-panel';

afterEach(() => {
  cleanup();
  mutateAsync.mockClear();
});

describe('ApiKeyPanel', () => {
  it('confirms before replacing an existing key', async () => {
    render(<ApiKeyPanel hasApiKey expiresAt={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate API Key' }));
    expect(
      screen.getByRole('alertdialog', { name: 'Replace your API key?' }),
    ).toBeTruthy();
    expect(mutateAsync).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Generate new key' }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
  });

  it('puts the new key in a labelled field and focuses it', async () => {
    render(<ApiKeyPanel hasApiKey={false} expiresAt={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Generate API Key' }));
    const field = await screen.findByLabelText('Your new API key');
    expect((field as HTMLInputElement).value).toBe('sk-new-key');
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(screen.getByRole('heading', { name: 'API examples' })).toBeTruthy();
  });
});
