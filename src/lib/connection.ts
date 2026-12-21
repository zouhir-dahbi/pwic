/**
 * Detects real connectivity (not just the browser's `navigator.onLine`) by fetching a
 * tiny same-origin file, and reports recovery so the display can refresh itself.
 */

const PING_PATH = '/favicon.png';

export async function isReachable(timeoutMs = 8000): Promise<boolean> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${PING_PATH}?ping=${Date.now()}`, { method: 'HEAD', cache: 'no-store', signal: ctrl?.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface ConnectionHandlers {
  onChange?: (online: boolean) => void;
  /** Called when connectivity returns; offlineMs is how long it was down. */
  onRecover?: (offlineMs: number) => void;
}

export function watchConnection({ onChange, onRecover }: ConnectionHandlers, intervalMs = 30_000) {
  let online = true;
  let offlineSince = 0;

  async function check() {
    const ok = await isReachable();
    if (ok === online) return;
    online = ok;
    onChange?.(ok);
    if (!ok) {
      offlineSince = Date.now();
    } else {
      onRecover?.(Date.now() - offlineSince);
    }
  }

  window.addEventListener('online', check);
  window.addEventListener('offline', check);
  setInterval(check, intervalMs);
  return { check, isOnline: () => online };
}

/** Reloads only if the network is up, so an offline reload never leaves a blank page. */
export async function safeReload(retryMs = 30_000) {
  if (await isReachable()) {
    location.reload();
  } else {
    setTimeout(() => safeReload(retryMs), retryMs);
  }
}
