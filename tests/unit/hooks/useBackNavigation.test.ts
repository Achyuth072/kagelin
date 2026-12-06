import { renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  useBackNavigation,
  runAfterModalBack,
} from "@/lib/hooks/useBackNavigation";

class MockCloseWatcher extends EventTarget {
  static instances: MockCloseWatcher[] = [];
  destroyed = false;

  constructor(options?: { signal?: AbortSignal }) {
    super();
    MockCloseWatcher.instances.push(this);
    options?.signal?.addEventListener("abort", () => {
      this.destroyed = true;
    });
  }

  destroy() {
    this.destroyed = true;
  }

  close() {
    this.dispatchEvent(new Event("close"));
    this.destroyed = true;
  }

  requestClose() {
    this.close();
  }
}

describe("useBackNavigation", () => {
  const originalCloseWatcher = (window as Window & { CloseWatcher?: unknown })
    .CloseWatcher;

  beforeEach(() => {
    vi.useFakeTimers();
    MockCloseWatcher.instances = [];
    window.history.replaceState(null, "", "/");
    delete (window as Window & { CloseWatcher?: unknown }).CloseWatcher;
  });

  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
    if (originalCloseWatcher !== undefined) {
      (window as Window & { CloseWatcher?: unknown }).CloseWatcher =
        originalCloseWatcher;
    } else {
      delete (window as Window & { CloseWatcher?: unknown }).CloseWatcher;
    }
    vi.restoreAllMocks();
  });

  describe("CloseWatcher primary path", () => {
    beforeEach(() => {
      (window as Window & { CloseWatcher?: unknown }).CloseWatcher =
        MockCloseWatcher;
    });

    it("uses CloseWatcher without touching window.history when supported", () => {
      const pushStateSpy = vi.spyOn(window.history, "pushState");
      const backSpy = vi.spyOn(window.history, "back");
      const onClose = vi.fn();

      const { rerender } = renderHook(
        ({ open }) => useBackNavigation(open, onClose),
        { initialProps: { open: true } },
      );

      expect(MockCloseWatcher.instances).toHaveLength(1);
      expect(pushStateSpy).not.toHaveBeenCalled();

      act(() => {
        MockCloseWatcher.instances[0].close();
      });
      expect(onClose).toHaveBeenCalledTimes(1);

      rerender({ open: false });
      vi.runAllTimers();
      expect(backSpy).not.toHaveBeenCalled();
      expect(MockCloseWatcher.instances[0].destroyed).toBe(true);
    });

    it("aborts CloseWatcher on unmount while open", () => {
      const onClose = vi.fn();
      const { unmount } = renderHook(() => useBackNavigation(true, onClose));

      expect(MockCloseWatcher.instances).toHaveLength(1);
      expect(MockCloseWatcher.instances[0].destroyed).toBe(false);

      unmount();
      expect(MockCloseWatcher.instances[0].destroyed).toBe(true);
    });

    it("runs runAfterModalBack immediately when CloseWatcher is used", () => {
      const action = vi.fn();
      renderHook(() => useBackNavigation(true, vi.fn()));

      runAfterModalBack(action);
      expect(action).toHaveBeenCalledTimes(1);
    });
  });

  describe("history.pushState fallback path (no CloseWatcher)", () => {
    it("preserves existing history.state when pushing a modal entry", () => {
      window.history.replaceState({ __NA: true, tree: ["root"] }, "", "/");

      renderHook(() => useBackNavigation(true, vi.fn()));

      expect(window.history.state).toMatchObject({
        __NA: true,
        tree: ["root"],
      });
      expect(typeof window.history.state.modalId).toBe("number");
    });

    it("closes the topmost modal on popstate", () => {
      const onClose = vi.fn();
      renderHook(() => useBackNavigation(true, onClose));

      window.history.replaceState(null, "", "/");
      act(() => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("cancels pending history.back() and reuses the entry on same-tick close -> open", () => {
      const backSpy = vi.spyOn(window.history, "back");
      const replaceStateSpy = vi.spyOn(window.history, "replaceState");

      const first = renderHook(({ open }) => useBackNavigation(open, vi.fn()), {
        initialProps: { open: true },
      });
      const firstId = window.history.state.modalId;

      // Close modal A programmatically (schedules deferred history.back())
      first.rerender({ open: false });

      // Open modal B in the same tick before deferred history.back() fires
      const second = renderHook(
        ({ open }) => useBackNavigation(open, vi.fn()),
        { initialProps: { open: true } },
      );

      vi.runAllTimers();

      expect(backSpy).not.toHaveBeenCalled();
      expect(replaceStateSpy).toHaveBeenCalled();
      expect(window.history.state.modalId).toBeGreaterThan(firstId);

      second.unmount();
    });

    it("cleans up modalStack on unmount while open so underlying modal still closes on back", () => {
      const onCloseBase = vi.fn();
      const base = renderHook(() => useBackNavigation(true, onCloseBase));
      const baseId = window.history.state.modalId;

      const child = renderHook(() => useBackNavigation(true, vi.fn()));
      child.unmount();

      // Simulate landing back on base entry, then pressing back again
      window.history.replaceState({ modalId: baseId }, "", "/");
      act(() => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      expect(onCloseBase).not.toHaveBeenCalled();

      window.history.replaceState(null, "", "/");
      act(() => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      expect(onCloseBase).toHaveBeenCalledTimes(1);

      base.unmount();
    });
  });
});
