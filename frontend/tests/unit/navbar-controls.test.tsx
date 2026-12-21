// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const setTheme = vi.fn();
let resolvedTheme = 'dark';
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme, theme: 'system', setTheme }),
}));
vi.mock('@/hooks/use-models', () => ({
  useChatModels: () => ({
    data: [
      { id: 'a', name: 'Alpha', description: 'First' },
      { id: 'b', name: 'Beta', description: 'Second' },
    ],
  }),
}));

import { ModelSelector } from '@/components/model-selector';
import { ThemeToggle } from '@/components/theme-toggle';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useModelSelector } from '@/hooks/use-model-selector';

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => {};
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

describe('ThemeToggle', () => {
  it('names the theme it switches to, based on the resolved theme', () => {
    resolvedTheme = 'dark';
    render(
      <TooltipProvider>
        <ThemeToggle />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    expect(setTheme).toHaveBeenCalledWith('light');
  });
});

describe('ModelSelector', () => {
  it('exposes models as radio items and says which is selected', () => {
    useModelSelector.setState({ selectedModel: 'b' });
    render(<ModelSelector />);
    const trigger = screen.getByRole('button', { name: /Model:\s*Beta/ });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });

    const beta = screen.getByRole('menuitemradio', { name: /Beta/ });
    expect(beta.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('menuitemradio', { name: /Alpha/ }).getAttribute('aria-checked')).toBe(
      'false',
    );
    expect(screen.getByRole('menuitem', { name: 'Request Model' }).getAttribute('href')).toBe(
      '/request-model',
    );
  });
});
