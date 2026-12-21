// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActiveModelCard } from '@/components/model-card/active-model-card';
import type { ModelDeployment, ModelInfo } from '@/hooks/use-models';
import type { DeploymentStatusInfo } from '@/lib/models/deployment-status';

// The dialogs pull in data hooks that are irrelevant to the card's buttons.
vi.mock('@/components/public-api-dialog', () => ({
  PublicApiDialog: ({ trigger }: { trigger: React.ReactNode }) => trigger,
}));
vi.mock('@/components/share-deployment-dialog', () => ({
  ShareDeploymentDialog: () => null,
}));

const deployment = {
  id: 'dep-1',
  modelId: 'model-1',
  modelName: 'model-1',
  userId: 'user-1',
  slurmJobId: '1',
  status: 'ready',
} as ModelDeployment;

function renderCard(
  modelType: string | undefined,
  {
    name = 'model-1',
    handleStopModel = async () => {},
  }: {
    name?: string;
    handleStopModel?: (id: string, name: string) => Promise<void>;
  } = {},
) {
  const model = {
    id: name,
    modelName: name,
    description: '',
    status: 'warm',
    type: 'Small',
    family: 'family',
    variant: 'variant',
    modelType,
    specs: { gpus: 1, nodes: 1, contextLength: 4096, parallelism: false },
  } as ModelInfo;

  return render(
    <ActiveModelCard
      model={model}
      getModelDeployment={() => deployment}
      getStatusInfo={() =>
        ({
          label: 'Ready',
          colorClass: '',
          icon: () => null,
        }) as unknown as DeploymentStatusInfo
      }
      handleStopModel={handleStopModel}
      openLogsPanel={() => {}}
      stoppingDeploymentId={null}
      currentUserId="user-1"
    />,
  );
}

/** jsdom drops the leading space of an sr-only span in a name; browsers keep it. */
const named = (name: string) =>
  new RegExp(
    `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*')}$`,
  );

afterEach(cleanup);

describe('ActiveModelCard Chat button', () => {
  it.each(['LLM', 'VLM', undefined])('is shown for %s models', (modelType) => {
    renderCard(modelType);
    expect(screen.getByRole('link', { name: /chat/i })).toHaveProperty(
      'href',
      expect.stringContaining('/chat?deployment=dep-1'),
    );
  });

  it.each([
    'Text_Embedding',
    'Reward_Modeling',
  ])('is hidden for %s models', (modelType) => {
    renderCard(modelType);
    expect(screen.queryByText(/chat/i)).toBeNull();
    expect(
      screen.getByRole('button', { name: named('API for model-1') }),
    ).toBeTruthy();
  });
});

describe('ActiveModelCard actions', () => {
  it('names every action with the model, so names are unique across cards', () => {
    renderCard('LLM', { name: 'alpha' });
    renderCard('LLM', { name: 'beta' });
    // textContent keeps the sr-only text's spaces, as a browser's name does.
    const names = [
      ...screen.getAllByRole('button'),
      ...screen.getAllByRole('link'),
    ].map((el) => el.textContent?.replace(/\s+/g, ' ').trim());
    expect(names).toContain('Stop alpha');
    expect(names).toContain('Logs for beta');
    expect(names).toContain('Chat with alpha');
    expect(new Set(names).size).toBe(names.length);
  });

  it('asks for confirmation before stopping', () => {
    const stop = vi.fn(async () => {});
    renderCard('LLM', { handleStopModel: stop });
    fireEvent.click(
      screen.getByRole('button', { name: named('Stop model-1') }),
    );
    expect(
      screen.getByRole('alertdialog', { name: 'Stop model-1?' }),
    ).toBeTruthy();
    expect(stop).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Stop model' }));
    expect(stop).toHaveBeenCalledWith('dep-1', 'model-1');
  });

  it('does not stop when the confirmation is cancelled', () => {
    const stop = vi.fn(async () => {});
    renderCard('LLM', { handleStopModel: stop });
    fireEvent.click(
      screen.getByRole('button', { name: named('Stop model-1') }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Keep running' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(stop).not.toHaveBeenCalled();
  });
});
