import { beforeEach, describe, expect, it, vi } from 'vitest';

const sonner = vi.hoisted(() => {
  const fn = vi.fn() as ReturnType<typeof vi.fn> & Record<string, unknown>;
  fn.error = vi.fn();
  fn.success = vi.fn();
  return fn;
});
vi.mock('sonner', () => ({ toast: sonner }));

import { toast } from '@/lib/toast';

describe('lib/toast', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps error toasts until they are dismissed', () => {
    toast.error('Share failed');
    expect(sonner.error).toHaveBeenCalledWith('Share failed', {
      duration: Infinity,
    });
  });

  it('lets a caller override the error duration', () => {
    toast.error('Share failed', { duration: 3000 });
    expect(sonner.error).toHaveBeenCalledWith('Share failed', {
      duration: 3000,
    });
  });

  it('passes other toasts straight through to sonner', () => {
    toast('Saved');
    toast.success('Copied');
    expect(sonner).toHaveBeenCalledWith('Saved');
    expect(sonner.success).toHaveBeenCalledWith('Copied');
  });
});
