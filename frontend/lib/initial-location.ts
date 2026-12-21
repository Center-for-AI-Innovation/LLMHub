/**
 * The URL the page was first loaded at, captured when this module is first
 * evaluated. It is imported by the app's providers so that this happens during
 * the initial page load, not after a later client-side navigation.
 */
const initialHref = typeof window === 'undefined' ? null : window.location.href;

/** True until the user has navigated within the app (client-side) to another URL. */
export function isInitialPageLoad(): boolean {
  return typeof window === 'undefined' || window.location.href === initialHref;
}
