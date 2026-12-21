// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const users = [
  { id: 'u1', name: 'Ada Lovelace', email: 'ada@example.edu' },
  { id: 'u2', name: 'Alan Turing', email: 'alan@example.edu' },
];

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('@/hooks/use-models', () => ({
  useShareDeployment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUserSearch: (query: string) => ({
    data: query
      ? users.filter((u) => u.name.toLowerCase().includes(query.toLowerCase()))
      : [],
    isFetching: false,
  }),
  useDeploymentSharing: () => ({
    data: { authorizedUsers: [], pendingInvites: [] },
    isLoading: false,
  }),
}));

import { ShareDeploymentDialog } from '@/components/share-deployment-dialog';

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);

function openDialog() {
  render(
    <ShareDeploymentDialog
      deploymentId="dep-1"
      modelName="Llama"
      trigger={<button type="button">Share Llama</button>}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Share Llama' }));
  return screen.getByRole('combobox', { name: 'Add people' });
}

describe('ShareDeploymentDialog search', () => {
  it('works by keyboard: results status, arrows, Enter, chip removal', () => {
    const input = openDialog();
    fireEvent.change(input, { target: { value: 'a' } });

    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(
      screen.getByRole('listbox', { name: 'Matching users' }),
    ).toBeTruthy();
    expect(screen.getByText(/2 users found/)).toBeTruthy();

    const options = screen.getAllByRole('option');
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe(options[1].id);
    expect(options[1].getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(
      screen.getByRole('list', { name: 'People to add' }).textContent,
    ).toContain('Alan Turing');
    expect(screen.queryByRole('listbox')).toBeNull();

    const remove = screen.getByRole('button', { name: 'Remove Alan Turing' });
    remove.focus();
    fireEvent.click(remove);
    expect(document.activeElement).toBe(input);
  });

  it('closes only the suggestions on the first Escape, then the dialog', async () => {
    const input = openDialog();
    fireEvent.change(input, { target: { value: 'a' } });
    expect(screen.getByRole('listbox')).toBeTruthy();

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('dialog')).toBeTruthy();

    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('uses headings for its sections', () => {
    openDialog();
    expect(
      screen.getByRole('heading', { name: 'People with access' }),
    ).toBeTruthy();
  });
});
