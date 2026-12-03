export function isScrollbarClick(
  e: PointerEvent,
  target: HTMLElement,
): boolean {
  const rect = target.getBoundingClientRect();
  const hasVerticalScrollbar = target.scrollHeight > target.clientHeight;
  const hasHorizontalScrollbar = target.scrollWidth > target.clientWidth;
  if (hasVerticalScrollbar && e.clientX >= rect.left + target.clientWidth) {
    return true;
  }
  if (hasHorizontalScrollbar && e.clientY >= rect.top + target.clientHeight) {
    return true;
  }
  return false;
}
