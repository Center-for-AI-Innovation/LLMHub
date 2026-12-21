// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Markdown } from '@/components/markdown';

afterEach(cleanup);

describe('Markdown accessibility', () => {
  it('renders inline code as <code> inside the paragraph, not a block', () => {
    const { container } = render(
      <Markdown>{'Use `npm install` first.'}</Markdown>,
    );
    const p = container.querySelector('p');
    expect(p?.querySelector('code')?.textContent).toBe('npm install');
    expect(p?.querySelector('div, pre')).toBeNull();
  });

  it('renders fenced code as a focusable, labelled region with a copy button', () => {
    render(<Markdown>{'```ts\nconst x = 1;\n```'}</Markdown>);
    const region = screen.getByRole('region', { name: 'Code, ts' });
    expect(region.tagName).toBe('PRE');
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(region.textContent).toBe('const x = 1;');
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy();
  });

  it('renders a fenced block without a language', () => {
    render(<Markdown>{'```\nplain\n```'}</Markdown>);
    expect(screen.getByRole('region', { name: 'Code' }).textContent).toBe(
      'plain',
    );
  });

  it('marks links as opening in a new tab, safely', () => {
    render(<Markdown>{'[docs](https://example.com)'}</Markdown>);
    const link = screen.getByRole('link', {
      name: /^docs\s*\(opens in new tab\)$/,
    });
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.className).toContain('underline');
  });

  it('uses bulleted lists, <strong>, and headings below the message heading', () => {
    const { container } = render(
      <Markdown>{'# Title\n\n**bold**\n\n- a\n- b'}</Markdown>,
    );
    expect(container.querySelector('ul')?.className).toContain('list-disc');
    expect(container.querySelector('strong')?.textContent).toBe('bold');
    expect(screen.getByRole('heading', { name: 'Title' }).tagName).toBe('H3');
  });

  it('wraps each table in a numbered, keyboard-scrollable region', () => {
    const table = '| a | b |\n| - | - |\n| 1 | 2 |';
    render(<Markdown>{`${table}\n\ntext\n\n${table}`}</Markdown>);
    for (const name of ['Table 1', 'Table 2']) {
      const region = screen.getByRole('region', { name });
      expect(region.getAttribute('tabindex')).toBe('0');
      expect(region.querySelector('table')).not.toBeNull();
    }
  });
});
