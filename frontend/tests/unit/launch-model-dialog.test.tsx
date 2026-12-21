// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/use-models', () => ({
  SKIP_SLURM_ACCOUNT_PICKER: true,
  useSlurmAccounts: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
  }),
}));

import { ModelCard } from '@/components/model-card/model-card';
import { ModelContext } from '@/components/model-card/model-context';
import type { ModelInfo } from '@/hooks/use-models';

/** jsdom drops the leading space of an sr-only span in a name; browsers keep it. */
const named = (name: string) =>
  new RegExp(
    `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*')}$`,
  );

afterEach(cleanup);
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const model = {
  id: 'llama',
  modelName: 'Llama Test',
  description: 'A model',
  status: 'warm',
  family: 'llama',
  variant: 'v',
  specs: { gpus: 1, nodes: 1, contextLength: 4096, parallelism: false },
} as unknown as ModelInfo;

function renderCard() {
  return render(
    <ModelContext.Provider
      value={{
        models: [model],
        isLoadingModels: false,
        launchModel: vi.fn(),
        launchingModelId: null,
      }}
    >
      <ModelCard modelId="llama" />
    </ModelContext.Provider>,
  );
}

describe('Run Now and the launch dialog', () => {
  it('names Run Now with the model and returns focus to it when the dialog closes', async () => {
    renderCard();
    const run = screen.getByRole('button', {
      name: named('Run Now Llama Test'),
    });
    // A click without focus, as in Safari: Radix alone would return focus to <body>.
    fireEvent.click(run);
    expect(document.activeElement).not.toBe(run);
    const dialog = screen.getByRole('dialog', { name: 'Set Model Lifetime' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(run));
  });

  it('explains out-of-range hours and links the message to the fields', () => {
    renderCard();
    fireEvent.click(
      screen.getByRole('button', { name: named('Run Now Llama Test') }),
    );
    expect(screen.getByRole('group', { name: 'Duration' })).toBeTruthy();

    const hours = screen.getByLabelText('Hours');
    fireEvent.change(hours, { target: { value: '30' } });
    const message = screen.getByText('Hours must be between 0 and 23.');
    expect(hours.getAttribute('aria-invalid')).toBe('true');
    expect(hours.getAttribute('aria-describedby')).toContain(message.id);
    expect(screen.getByRole('button', { name: 'Launch' })).toHaveProperty(
      'disabled',
      true,
    );
  });
});
