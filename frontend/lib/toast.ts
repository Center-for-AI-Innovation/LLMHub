import { toast as sonnerToast } from 'sonner';

type ErrorArgs = Parameters<typeof sonnerToast.error>;

/**
 * Sonner's `toast`, except that error toasts stay until dismissed, so screen
 * reader users can reach them (WCAG 2.2.1). Import toasts from here, not
 * from 'sonner'.
 */
export const toast = Object.assign(
  (...args: Parameters<typeof sonnerToast>) => sonnerToast(...args),
  sonnerToast,
  {
    error: (message: ErrorArgs[0], data?: ErrorArgs[1]) =>
      sonnerToast.error(message, { duration: Infinity, ...data }),
  },
);
