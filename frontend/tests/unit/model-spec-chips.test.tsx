// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ModelSpecChips } from '@/components/model-card/model-metadata-chips';
import type { ModelInfo } from '@/hooks/use-models';

afterEach(cleanup);

function renderChips(modelType: string, gpus: number, nodes: number) {
  const model = {
    id: 'm',
    name: 'm',
    modelType,
    specs: { gpus, nodes, contextLength: 4096, parallelism: false },
  } as unknown as ModelInfo;
  render(<ModelSpecChips model={model} />);
}

describe('ModelSpecChips', () => {
  it('shows total GPUs across nodes, the same count the GPU filter uses', () => {
    renderChips('LLM', 4, 2);
    expect(screen.getByText('8')).toBeTruthy();
  });

  it('labels types the same way as the type filter', () => {
    renderChips('Text_Embedding', 1, 1);
    expect(screen.getByText('Embedding')).toBeTruthy();
  });
});
