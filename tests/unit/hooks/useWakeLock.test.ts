import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useWakeLock } from "@/lib/hooks/useWakeLock";

class MockWakeLockSentinel extends EventTarget {
  released = false;
  release = vi.fn().mockImplementation(async () => {
    this.released = true;
    this.dispatchEvent(new Event("release"));
  });
}

describe("useWakeLock", () => {
  let mockSentinel: MockWakeLockSentinel;
  let requestMock: ReturnType<typeof vi.fn>;
  const originalWakeLock = (navigator as unknown as { wakeLock?: unknown })
    .wakeLock;
  let originalVisibilityState: PropertyDescriptor | undefined;

  beforeEach(() => {
    mockSentinel = new MockWakeLockSentinel();
    requestMock = vi.fn().mockImplementation(async () => mockSentinel);

    Object.defineProperty(navigator, "wakeLock", {
      value: {
        request: requestMock,
      },
      writable: true,
      configurable: true,
    });

    originalVisibilityState = Object.getOwnPropertyDescriptor(
      document,
      "visibilityState",
    );
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    if (originalWakeLock !== undefined) {
      Object.defineProperty(navigator, "wakeLock", {
        value: originalWakeLock,
        writable: true,
        configurable: true,
      });
    } else {
      delete (navigator as unknown as { wakeLock?: unknown }).wakeLock;
    }

    if (originalVisibilityState !== undefined) {
      Object.defineProperty(
        document,
        "visibilityState",
        originalVisibilityState,
      );
    } else {
      delete (document as unknown as { visibilityState?: unknown })
        .visibilityState;
    }
    vi.restoreAllMocks();
  });

  it("does nothing when disabled", () => {
    renderHook(() => useWakeLock(false));
    expect(requestMock).not.toHaveBeenCalled();
  });

  it("acquires wake lock when enabled is true", async () => {
    renderHook(() => useWakeLock(true));

    await act(async () => {
      await Promise.resolve();
    });

    expect(requestMock).toHaveBeenCalledWith("screen");
    expect(requestMock).toHaveBeenCalledTimes(1);
  });

  it("releases sentinel when enabled transitions from true to false", async () => {
    const { rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useWakeLock(enabled),
      { initialProps: { enabled: true } },
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(mockSentinel.release).not.toHaveBeenCalled();

    rerender({ enabled: false });

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockSentinel.release).toHaveBeenCalledTimes(1);
  });

  it("releases sentinel on unmount", async () => {
    const { unmount } = renderHook(() => useWakeLock(true));

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockSentinel.release).not.toHaveBeenCalled();

    unmount();

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockSentinel.release).toHaveBeenCalledTimes(1);
  });

  it("re-acquires wake lock on visibilitychange when visible", async () => {
    renderHook(() => useWakeLock(true));

    await act(async () => {
      await Promise.resolve();
    });
    expect(requestMock).toHaveBeenCalledTimes(1);

    // Simulate browser releasing the lock on backgrounding
    await act(async () => {
      await mockSentinel.release();
    });

    // When document returns to visible
    const newSentinel = new MockWakeLockSentinel();
    requestMock.mockImplementationOnce(async () => newSentinel);

    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });

    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });

    expect(requestMock).toHaveBeenCalledTimes(2);
  });

  it("does not re-acquire on visibilitychange when hidden", async () => {
    renderHook(() => useWakeLock(true));

    await act(async () => {
      await Promise.resolve();
    });
    expect(requestMock).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });

    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });

    expect(requestMock).toHaveBeenCalledTimes(1);
  });

  it("silently no-ops when navigator.wakeLock is absent", () => {
    delete (navigator as unknown as { wakeLock?: unknown }).wakeLock;

    expect(() => {
      renderHook(() => useWakeLock(true));
    }).not.toThrow();
  });

  it("silently swallows request rejection (e.g. NotAllowedError)", async () => {
    requestMock.mockRejectedValueOnce(
      new DOMException("The request was aborted.", "NotAllowedError"),
    );

    expect(() => {
      renderHook(() => useWakeLock(true));
    }).not.toThrow();

    await act(async () => {
      await Promise.resolve();
    });

    expect(requestMock).toHaveBeenCalledWith("screen");
  });
});
