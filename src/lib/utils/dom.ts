// Overlay scrollbars don't shrink clientWidth/clientHeight, so hit-test an inner edge zone instead.
const OVERLAY_SCROLLBAR_HIT_ZONE = 16;

export function isScrollbarClick(
  e: PointerEvent,
  target: HTMLElement,
): boolean {
  const rect = target.getBoundingClientRect();
  const hasVerticalScrollbar = target.scrollHeight > target.clientHeight;
  const hasHorizontalScrollbar = target.scrollWidth > target.clientWidth;

  if (hasVerticalScrollbar) {
    const classicRight = rect.left + target.clientLeft + target.clientWidth;
    const isOverlay = rect.right - classicRight <= 1;
    const threshold = isOverlay
      ? rect.right - OVERLAY_SCROLLBAR_HIT_ZONE
      : classicRight;
    if (e.clientX >= threshold) {
      return true;
    }
  }

  if (hasHorizontalScrollbar) {
    const classicBottom = rect.top + target.clientTop + target.clientHeight;
    const isOverlay = rect.bottom - classicBottom <= 1;
    const threshold = isOverlay
      ? rect.bottom - OVERLAY_SCROLLBAR_HIT_ZONE
      : classicBottom;
    if (e.clientY >= threshold) {
      return true;
    }
  }

  return false;
}
