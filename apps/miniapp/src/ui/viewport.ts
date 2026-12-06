/**
 * Visual-viewport height tracking.
 *
 * On iOS Telegram the keyboard shrinks `window.visualViewport` without changing `100dvh`, so a
 * bottom CTA or the amount field can sit under the keyboard. The shell reads `--app-height` (set
 * here) instead of a raw `100dvh` so the frame follows the *visible* height.
 */
export const APP_HEIGHT_VAR = '--app-height';

type VV = {
  height: number;
  addEventListener?: (t: string, cb: () => void) => void;
  removeEventListener?: (t: string, cb: () => void) => void;
};

/** Visible height in px (visualViewport first, window.innerHeight fallback). */
export function computeAppHeight(
  visualViewport: { height?: number | undefined } | null | undefined,
  innerHeight: number,
): number {
  const height = visualViewport?.height;
  return typeof height === 'number' && Number.isFinite(height) && height > 0
    ? Math.round(height)
    : Math.round(innerHeight);
}

/** Write the current visible height to `--app-height`. Returns the value written. */
export function applyAppHeight(
  root: { style: { setProperty(name: string, value: string): void } },
  visualViewport: { height?: number | undefined } | null | undefined,
  innerHeight: number,
): number {
  const height = computeAppHeight(visualViewport, innerHeight);
  root.style.setProperty(APP_HEIGHT_VAR, `${String(height)}px`);
  return height;
}

/**
 * Keep `--app-height` in sync with the visible viewport. Returns a cleanup function; a no-op when
 * neither `visualViewport` nor `window` exists (jsdom without stubs).
 */
export function installViewportHeight(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined;
  const root = document.documentElement;
  const vv = (window as unknown as { visualViewport?: VV | null }).visualViewport ?? null;
  const update = (): void => {
    applyAppHeight(root, vv, window.innerHeight);
  };
  update();
  vv?.addEventListener?.('resize', update);
  vv?.addEventListener?.('scroll', update);
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', update);
  return () => {
    vv?.removeEventListener?.('resize', update);
    vv?.removeEventListener?.('scroll', update);
    window.removeEventListener('resize', update);
    window.removeEventListener('orientationchange', update);
  };
}
