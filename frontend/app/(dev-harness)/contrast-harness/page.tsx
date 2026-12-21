import { notFound } from 'next/navigation';

import { ContrastHarness } from './harness';

/**
 * Dev-only contrast harness: see harness.tsx. 404s in production builds
 * unless ENABLE_DEV_HARNESS=1 (the Playwright suite sets it).
 */
export default function ContrastHarnessPage() {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.ENABLE_DEV_HARNESS !== '1'
  ) {
    notFound();
  }
  return <ContrastHarness />;
}
