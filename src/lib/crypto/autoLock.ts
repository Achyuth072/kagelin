const LAST_ACTIVE_KEY = "kagelin-last-active";

export function recordActivity(): void {
  try {
    localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors (private browsing, quota).
  }
}

export function getIdleMs(): number {
  try {
    const raw = localStorage.getItem(LAST_ACTIVE_KEY);
    if (!raw) return 0;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return 0;
    return Math.max(0, Date.now() - ts);
  } catch {
    return 0;
  }
}

export function shouldAutoLockNow(
  autoLock: { enabled: boolean; minutes: number },
  wouldUnlock: boolean,
): boolean {
  const safeMinutes = Number.isFinite(autoLock.minutes)
    ? Math.max(1, autoLock.minutes)
    : 1;
  return (
    wouldUnlock &&
    autoLock.enabled &&
    // Prevent non-positive or NaN values from locking immediately or disabling lock.
    getIdleMs() >= safeMinutes * 60_000
  );
}
