import { useEffect, useRef, useCallback } from "react";

interface CloseWatcherInstance extends EventTarget {
  destroy(): void;
  close(): void;
  requestClose(): void;
}

interface CloseWatcherConstructor {
  new (options?: { signal?: AbortSignal }): CloseWatcherInstance;
}

function getCloseWatcher(): CloseWatcherConstructor | null {
  if (typeof window === "undefined") return null;
  const ctor = (window as Window & { CloseWatcher?: CloseWatcherConstructor })
    .CloseWatcher;
  return typeof ctor === "function" ? ctor : null;
}

// Global stack and history coordinator for the history.pushState fallback
// (used only when the browser does not support CloseWatcher).
const modalStack: number[] = [];
let modalIdCounter = 0;
let pendingBackTimer: ReturnType<typeof setTimeout> | null = null;
let pendingBackModalId: number | null = null;
let inFlightBack = false;
const pendingPushes: Array<() => void> = [];

function mergeHistoryState(modalId: number): Record<string, unknown> {
  const current = window.history.state;
  if (current && typeof current === "object") {
    return { ...(current as Record<string, unknown>), modalId };
  }
  return { modalId };
}

function flushPendingPushes() {
  while (pendingPushes.length > 0) {
    const push = pendingPushes.shift();
    push?.();
  }
}

function scheduleProgrammaticBack(myId: number) {
  if (pendingBackTimer !== null) {
    clearTimeout(pendingBackTimer);
    pendingBackTimer = null;
    pendingBackModalId = null;
  }

  pendingBackModalId = myId;
  pendingBackTimer = setTimeout(() => {
    const targetId = pendingBackModalId;
    pendingBackTimer = null;
    pendingBackModalId = null;

    if (
      typeof window === "undefined" ||
      window.history.state?.modalId !== targetId
    ) {
      return;
    }

    inFlightBack = true;
    const settle = () => {
      if (!inFlightBack) return;
      inFlightBack = false;
      window.removeEventListener("popstate", settle);
      clearTimeout(safetyTimer);
      flushPendingPushes();
    };
    const safetyTimer = setTimeout(settle, 250);
    window.addEventListener("popstate", settle, { once: true });
    window.history.back();
  }, 0);
}

/**
 * Wires the mobile back gesture / platform close request to close a modal/drawer.
 *
 * Uses the native `CloseWatcher` API when available (Chrome Android 126+,
 * Firefox Android 149+, Samsung Internet 28+) so Android Chrome Predictive Back
 * never treats a modal dismissal as a history navigation or plays a full-page
 * swipe-away animation. Falls back to a coordinated `history.pushState` stack
 * on browsers without `CloseWatcher`.
 */
export function useBackNavigation(isOpen: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  const modalIdRef = useRef<number | null>(null);
  const historyPushedRef = useRef(false);
  const isClosingViaBackRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const handlePopState = useCallback(() => {
    const myId = modalIdRef.current;

    // If we just landed ON this modal's history entry, don't close it.
    // This happens when a child modal closes programmatically and calls history.back()
    if (window.history.state?.modalId === myId) {
      return;
    }

    const topModalId = modalStack[modalStack.length - 1];

    if (
      myId === topModalId &&
      historyPushedRef.current &&
      !isClosingViaBackRef.current
    ) {
      isClosingViaBackRef.current = true;
      historyPushedRef.current = false;
      modalStack.pop();
      onCloseRef.current();

      // Deferred so a re-open in the same tick isn't mistaken for the old close.
      setTimeout(() => {
        isClosingViaBackRef.current = false;
      }, 0);
    }
  }, []);

  useEffect(() => {
    const CloseWatcherCtor = getCloseWatcher();
    if (CloseWatcherCtor) {
      if (!isOpen) return;

      const controller = new AbortController();
      const watcher = new CloseWatcherCtor({ signal: controller.signal });
      const handleClose = () => {
        onCloseRef.current();
      };
      watcher.addEventListener("close", handleClose);

      return () => {
        watcher.removeEventListener("close", handleClose);
        controller.abort();
      };
    }

    if (isOpen) {
      if (!historyPushedRef.current) {
        const myId = ++modalIdCounter;
        modalIdRef.current = myId;
        modalStack.push(myId);
        historyPushedRef.current = true;

        if (pendingBackTimer !== null) {
          // A sibling modal closed in the same tick — cancel its pending back()
          // and reuse its history entry instead of racing back() vs pushState().
          clearTimeout(pendingBackTimer);
          pendingBackTimer = null;
          pendingBackModalId = null;
          window.history.replaceState(mergeHistoryState(myId), "");
        } else if (inFlightBack) {
          // Wait for the in-flight history.back() to settle so it doesn't pop us.
          pendingPushes.push(() => {
            if (historyPushedRef.current && modalIdRef.current === myId) {
              window.history.pushState(mergeHistoryState(myId), "");
            }
          });
        } else {
          window.history.pushState(mergeHistoryState(myId), "");
        }
      }

      window.addEventListener("popstate", handlePopState, { passive: true });

      return () => {
        window.removeEventListener("popstate", handlePopState);
      };
    } else {
      // Closed programmatically (not via back button) — clean up the history
      // entry we pushed.
      if (historyPushedRef.current && !isClosingViaBackRef.current) {
        const myId = modalIdRef.current!;
        historyPushedRef.current = false;

        const idx = modalStack.indexOf(myId);
        if (idx !== -1) modalStack.splice(idx, 1);

        // Only go back if we are still on the entry we pushed
        // This prevents cancelling a concurrent forward navigation
        if (window.history.state?.modalId === myId) {
          scheduleProgrammaticBack(myId);
        }
      }
    }
  }, [isOpen, handlePopState]);

  // Clean up if the component unmounts while open (fallback path).
  useEffect(() => {
    return () => {
      if (historyPushedRef.current && !isClosingViaBackRef.current) {
        const myId = modalIdRef.current!;
        historyPushedRef.current = false;

        const idx = modalStack.indexOf(myId);
        if (idx !== -1) modalStack.splice(idx, 1);

        if (
          typeof window !== "undefined" &&
          window.history.state?.modalId === myId
        ) {
          scheduleProgrammaticBack(myId);
        }
      }
    };
  }, []);
}

/**
 * Closing a modal tracked by the history fallback invokes history.back().
 * If an action opens another modal or navigates immediately, the pending
 * popstate event cancels or dismisses it. This helper defers the action until
 * after the popstate has landed if a modal history entry is active.
 * When `CloseWatcher` is active, no history entry is pushed so `action` runs
 * immediately.
 */
export function runAfterModalBack(action: () => void): void {
  if (
    typeof window !== "undefined" &&
    (window.history.state?.modalId !== undefined ||
      pendingBackTimer !== null ||
      inFlightBack)
  ) {
    window.addEventListener("popstate", () => setTimeout(action), {
      once: true,
    });
  } else {
    action();
  }
}
