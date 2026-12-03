import { describe, it, expect } from "vitest";
import { isScrollbarClick } from "@/lib/utils/dom";

function makeTarget({
  left = 0,
  top = 0,
  clientWidth = 200,
  clientHeight = 200,
  scrollWidth = 200,
  scrollHeight = 200,
}: Partial<{
  left: number;
  top: number;
  clientWidth: number;
  clientHeight: number;
  scrollWidth: number;
  scrollHeight: number;
}>): HTMLElement {
  const el = document.createElement("div");
  Object.defineProperties(el, {
    clientWidth: { value: clientWidth },
    clientHeight: { value: clientHeight },
    scrollWidth: { value: scrollWidth },
    scrollHeight: { value: scrollHeight },
  });
  el.getBoundingClientRect = () =>
    ({
      left,
      top,
      right: left + clientWidth + 16,
      bottom: top + clientHeight + 16,
      width: clientWidth + 16,
      height: clientHeight + 16,
      x: left,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;
  return el;
}

describe("isScrollbarClick", () => {
  it("returns true when clicking the vertical scrollbar track", () => {
    const target = makeTarget({ clientHeight: 200, scrollHeight: 500 });
    const event = { clientX: 205, clientY: 100 } as PointerEvent;
    expect(isScrollbarClick(event, target)).toBe(true);
  });

  it("returns true when clicking the horizontal scrollbar track", () => {
    const target = makeTarget({ clientWidth: 200, scrollWidth: 600 });
    const event = { clientX: 100, clientY: 205 } as PointerEvent;
    expect(isScrollbarClick(event, target)).toBe(true);
  });

  it("returns false when clicking inside content area", () => {
    const target = makeTarget({
      clientWidth: 200,
      clientHeight: 200,
      scrollWidth: 600,
      scrollHeight: 500,
    });
    const event = { clientX: 100, clientY: 100 } as PointerEvent;
    expect(isScrollbarClick(event, target)).toBe(false);
  });

  it("returns true when clicking an overlay horizontal scrollbar (0px gutter)", () => {
    const target = makeTarget({ clientWidth: 200, scrollWidth: 600 });
    target.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 200,
        bottom: 200,
        width: 200,
        height: 200,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    const event = { clientX: 100, clientY: 192 } as PointerEvent;
    expect(isScrollbarClick(event, target)).toBe(true);
  });

  it("returns true when clicking an overlay vertical scrollbar (0px gutter)", () => {
    const target = makeTarget({ clientHeight: 200, scrollHeight: 500 });
    target.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 200,
        bottom: 200,
        width: 200,
        height: 200,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    const event = { clientX: 192, clientY: 100 } as PointerEvent;
    expect(isScrollbarClick(event, target)).toBe(true);
  });
});
