/**
 * Moves focus to an element and places its start just below the sticky header, which the page's
 * scroll padding allows for. The page around it has usually just changed, so animating the
 * scroll would only blur the change.
 */
export function reveal(element?: HTMLElement | null) {
  if (!element) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView?.({ block: 'start', behavior: 'instant' });
}
