/**
 * Fullscreen + safe-area control.
 *
 * Telegram Mini Apps Bot API 8.0+ exposes `requestFullscreen` / `exitFullscreen`, a
 * `fullscreenChanged` event and device/TG safe-area insets. Outside Telegram we fall back to the
 * standard browser Fullscreen API. If neither exists the control reports `isSupported: false` so
 * the UI can hide it rather than render a dead button.
 *
 * Safe areas are written to CSS custom properties on <html>; `PhoneFrame` consumes
 * `--app-safe-top`. Values come from Telegram only — never from remote/attacker-controlled data.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { t } from '../i18n';
import { useToast } from '../ui/toast';
import { useTelegram } from './TelegramProvider';
import {
  installTelegramNativeEventBridge,
  subscribeTelegramNativeEvents,
  telegramWebviewProxy,
} from './native-events';
import { lockVerticalSwipes } from './bridge';

export interface SafeAreaInset {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** The subset of the Telegram WebApp we feature-detect. */
export interface FullscreenCapable {
  requestFullscreen?: (() => unknown) | undefined;
  exitFullscreen?: (() => unknown) | undefined;
  isFullscreen?: boolean | undefined;
  isVersionAtLeast?: ((version: string) => boolean) | undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onEvent?: ((event: string, callback: (...args: any[]) => void) => void) | undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  offEvent?: ((event: string, callback: (...args: any[]) => void) => void) | undefined;
  safeAreaInset?: Partial<SafeAreaInset> | undefined;
  contentSafeAreaInset?: Partial<SafeAreaInset> | undefined;
  disableVerticalSwipes?: (() => unknown) | undefined;
}

export { telegramWebviewProxy } from './native-events';
export type { TelegramWebviewProxy } from './native-events';

export interface FullscreenControl {
  isSupported: boolean;
  isFullscreen: boolean;
  toggle: () => void;
}

const FullscreenContext = createContext<FullscreenControl | null>(null);

/**
 * Object existence is the authoritative signal: Telegram only defines `requestFullscreen` /
 * `exitFullscreen` on clients that implement Bot API 8.0+. The version string is treated as
 * advisory (it can lag behind the injected object, especially on mobile clients); requiring it
 * used to hide an otherwise working control.
 */
export function telegramFullscreenSupported(tg: FullscreenCapable | null | undefined): boolean {
  if (!tg) return false;
  return typeof tg.requestFullscreen === 'function' && typeof tg.exitFullscreen === 'function';
}

export const FULLSCREEN_BRIDGE_EVENTS = {
  enter: 'web_app_request_fullscreen',
  exit: 'web_app_exit_fullscreen',
} as const;

/** Bridge methods that ask the client to re-send its current safe-area values. */
export const SAFE_AREA_BRIDGE_EVENTS = {
  safe: 'web_app_request_safe_area',
  content: 'web_app_request_content_safe_area',
} as const;

/**
 * Minimum top clearance while fullscreen is on. Telegram's floating `X InfraBitWallet` / `v` pill
 * bar occupies ~44px, and iOS fires `fullscreenChanged` before it refreshes
 * `contentSafeAreaInset` (and can reset it entirely across a background/unlock transition), so the
 * band is always at least this tall even when the client reports 0.
 */
export const FULLSCREEN_CONTENT_TOP_FALLBACK = 44;

/**
 * Bridge fallback support: a WebView proxy exists AND the client advertises Bot API 8.0+ (older
 * clients ignore the request, so we keep the control hidden there). The version string is only
 * used here because the bridge has no capability object of its own.
 */
export function telegramBridgeFullscreenSupported(
  tg: FullscreenCapable | null | undefined,
): boolean {
  if (telegramWebviewProxy() === null) return false;
  if (typeof tg?.isVersionAtLeast === 'function') {
    try {
      return tg.isVersionAtLeast('8.0');
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Post a fullscreen request through the bridge. Event names and the empty payload match the
 * official telegram-web-app.js bridge (it calls `TelegramWebviewProxy.postEvent(eventType,
 * JSON.stringify(params))` with no params for these methods). Returns false when unreachable.
 */
export function requestBridgeFullscreen(enter: boolean): boolean {
  const proxy = telegramWebviewProxy();
  if (!proxy?.postEvent) return false;
  try {
    proxy.postEvent(enter ? FULLSCREEN_BRIDGE_EVENTS.enter : FULLSCREEN_BRIDGE_EVENTS.exit);
    return true;
  } catch {
    return false;
  }
}

/** Ask the client to send fresh safe-area values through `Telegram.WebView.receiveEvent`. */
export function requestBridgeSafeArea(which: 'safe' | 'content'): boolean {
  const proxy = telegramWebviewProxy();
  if (!proxy?.postEvent) return false;
  try {
    proxy.postEvent(
      which === 'safe' ? SAFE_AREA_BRIDGE_EVENTS.safe : SAFE_AREA_BRIDGE_EVENTS.content,
    );
    return true;
  } catch {
    return false;
  }
}

/** Browser fallback: standard Fullscreen API on the document element. */
export function browserFullscreenSupported(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.fullscreenEnabled &&
    typeof document.documentElement.requestFullscreen === 'function' &&
    typeof document.exitFullscreen === 'function'
  );
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** Reads and normalizes Telegram's two inset objects. */
export function readSafeInsets(tg: FullscreenCapable | null | undefined): {
  safe: SafeAreaInset;
  content: SafeAreaInset;
} {
  const read = (value: Partial<SafeAreaInset> | undefined): SafeAreaInset => ({
    top: numberOrZero(value?.top),
    bottom: numberOrZero(value?.bottom),
    left: numberOrZero(value?.left),
    right: numberOrZero(value?.right),
  });
  return { safe: read(tg?.safeAreaInset), content: read(tg?.contentSafeAreaInset) };
}

/**
 * Writes the insets to <html>.
 *
 * - `--tg-safe-area-inset-top` is `max(Telegram's safeAreaInset.top, env(safe-area-inset-top))`
 *   so an iPhone Dynamic Island (~59px) is always cleared even when Telegram under-reports.
 * - `--tg-content-safe-area-inset-top` is the band Telegram's floating fullscreen controls occupy:
 *   `max(contentSafeAreaInset.top, FULLSCREEN_CONTENT_TOP_FALLBACK)` in fullscreen, `0` in sheet
 *   mode (no wasted whitespace). Never negative, never remote-controlled.
 * - `--app-safe-top` is the sum of both (kept for older consumers).
 */
export function applySafeAreaVars(
  safe: SafeAreaInset,
  content: SafeAreaInset,
  isFullscreen: boolean = false,
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  // CSS `max()` reads env() at paint time, giving the JS-side `Math.max(safeAreaInset.top, env)`
  // the spec asks for without ever trusting Telegram alone.
  const safeTop = `max(${String(safe.top)}px, env(safe-area-inset-top, 0px))`;
  const safeBottom =
    safe.bottom > 0 ? `${String(safe.bottom)}px` : 'env(safe-area-inset-bottom, 0px)';
  const contentTop = isFullscreen ? Math.max(content.top, FULLSCREEN_CONTENT_TOP_FALLBACK) : 0;
  const contentBottom = isFullscreen ? content.bottom : 0;

  root.style.setProperty('--tg-safe-area-inset-top', safeTop);
  root.style.setProperty('--tg-safe-area-inset-bottom', safeBottom);
  root.style.setProperty('--tg-safe-area-inset-left', `${String(safe.left)}px`);
  root.style.setProperty('--tg-safe-area-inset-right', `${String(safe.right)}px`);
  root.style.setProperty('--tg-content-safe-area-inset-top', `${String(contentTop)}px`);
  root.style.setProperty('--tg-content-safe-area-inset-bottom', `${String(contentBottom)}px`);
  // Short aliases used by the header offset (`SAFE_AREA_TOP_PADDING`).
  root.style.setProperty('--tg-safe-top', safeTop);
  root.style.setProperty('--tg-content-safe-top', `${String(contentTop)}px`);
  root.style.setProperty(
    '--app-safe-top',
    'calc(var(--tg-safe-top, env(safe-area-inset-top, 0px)) + var(--tg-content-safe-top, 0px))',
  );
  root.style.setProperty(
    '--app-safe-bottom',
    `calc(var(--tg-safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)) + ${String(contentBottom)}px)`,
  );
}

/** Clears TG-derived values so they cannot leak into a different session/screen. */
export function resetSafeAreaVars(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const name of [
    '--tg-safe-area-inset-top',
    '--tg-safe-area-inset-bottom',
    '--tg-safe-area-inset-left',
    '--tg-safe-area-inset-right',
    '--tg-content-safe-area-inset-top',
    '--tg-content-safe-area-inset-bottom',
    '--tg-safe-top',
    '--tg-content-safe-top',
  ]) {
    root.style.removeProperty(name);
  }
  root.style.setProperty('--app-safe-top', 'env(safe-area-inset-top)');
  root.style.setProperty('--app-safe-bottom', 'env(safe-area-inset-bottom)');
}

/**
 * Re-apply Telegram's safe-area insets from the live WebApp object.
 *
 * iOS drops (or zeroes) `safeAreaInset` / `contentSafeAreaInset` while the app is backgrounded or
 * when the lock screen is shown, and only refreshes them a few milliseconds *after* the app is
 * activated again. If we do not re-read, the header slides up behind Telegram's native
 * `X Close` / `v` pills after a background → foreground or lock → unlock transition.
 *
 * Called on `visibilitychange` (visible), on Telegram `activated`, and immediately after a vault
 * unlock. Follow-up reads at 100ms and 400ms cover the delayed iOS inset update. When fullscreen
 * is active, `requestFullscreen()` is re-applied to re-assert the native chrome/inset protocol.
 */
export function resyncTelegramSafeArea(
  webApp?: FullscreenCapable | null,
  followUpMs: readonly number[] = [100, 400],
): void {
  if (typeof document === 'undefined') return;
  const tg =
    webApp ??
    (typeof window === 'undefined'
      ? null
      : ((window as unknown as { Telegram?: { WebApp?: FullscreenCapable } }).Telegram?.WebApp ??
        null));
  if (!tg) return;

  const apply = (): void => {
    const insets = readSafeInsets(tg);
    applySafeAreaVars(insets.safe, insets.content, tg.isFullscreen === true);
  };
  const reassertFullscreen = (): void => {
    if (tg.isFullscreen !== true) return;
    try {
      tg.requestFullscreen?.();
    } catch {
      // Older clients reject a duplicate request; the bridge request below still applies.
    }
  };

  apply();
  reassertFullscreen();
  requestBridgeSafeArea('safe');
  requestBridgeSafeArea('content');

  for (const ms of followUpMs) {
    const id = setTimeout(() => {
      apply();
      reassertFullscreen();
    }, ms);
    // Node timers carry unref; browser timers do not. Nothing to clean up if the page unloads.
    if (typeof (id as { unref?: () => void }).unref === 'function') {
      (id as { unref: () => void }).unref();
    }
  }
}

function boolFromPayload(payload: unknown): boolean {
  if (typeof payload === 'boolean') return payload;
  if (payload !== null && typeof payload === 'object' && 'isFullscreen' in payload) {
    return Boolean((payload as { isFullscreen?: unknown }).isFullscreen);
  }
  return Boolean(payload);
}

function catchAsync(result: unknown, onError: () => void): void {
  if (result !== null && typeof result === 'object' && 'catch' in result) {
    const promise = result as Promise<unknown>;
    promise.catch(() => {
      onError();
    });
  }
}

export function FullscreenProvider({ children }: { children: ReactNode }) {
  const { webApp } = useTelegram();
  const toast = useToast();
  const tg = webApp as unknown as FullscreenCapable | null;
  // TelegramProvider resolves the WebApp (possibly after first paint), and some clients attach
  // the fullscreen methods after the object exists. Re-check for a short window instead of
  // freezing "unsupported" on the first render.
  const [tgSupported, setTgSupported] = useState(() => telegramFullscreenSupported(tg));
  const [bridgeSupported, setBridgeSupported] = useState(() =>
    telegramBridgeFullscreenSupported(tg),
  );
  const browserSupported = browserFullscreenSupported();
  const [isFullscreen, setIsFullscreen] = useState(
    () => tg?.isFullscreen === true || (browserSupported && document.fullscreenElement !== null),
  );
  // Bridge requests are optimistic: if no confirmation event arrives, we revert and explain.
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearConfirmTimer = useCallback(() => {
    if (confirmTimer.current !== null) {
      clearTimeout(confirmTimer.current);
      confirmTimer.current = null;
    }
  }, []);
  useEffect(() => clearConfirmTimer, [clearConfirmTimer]);

  // Latest Telegram insets and fullscreen state, kept in refs so event handlers and the
  // fullscreen change effect always apply consistent values.
  const insetsRef = useRef(readSafeInsets(tg));
  const isFullscreenRef = useRef(isFullscreen);
  isFullscreenRef.current = isFullscreen;

  const applyInsets = useCallback(() => {
    applySafeAreaVars(insetsRef.current.safe, insetsRef.current.content, isFullscreenRef.current);
  }, []);

  const setFullscreen = useCallback(
    (next: boolean) => {
      isFullscreenRef.current = next;
      setIsFullscreen(next);
      applyInsets();
    },
    [applyInsets],
  );

  const isSupported = tgSupported || bridgeSupported || browserSupported;

  // Adopt Telegram's current state once the WebApp object becomes available.
  useEffect(() => {
    if (tgSupported) setFullscreen(tg?.isFullscreen === true);
  }, [tg, tgSupported, setFullscreen]);

  // Recompute the clearance whenever fullscreen flips (enter: content band applies; exit: 0).
  useEffect(() => {
    isFullscreenRef.current = isFullscreen;
    applyInsets();
    if (!tgSupported && !bridgeSupported) return;
    // Ask the client for fresh values; iOS answers through Telegram.WebView.receiveEvent.
    requestBridgeSafeArea('safe');
    requestBridgeSafeArea('content');
  }, [isFullscreen, tgSupported, bridgeSupported, applyInsets]);

  // Follow the live object: false → true when Telegram (or a late script) attaches the methods.
  // The bridge is re-checked under the same window because some mobile clients create the proxy
  // (and the WebApp object) slightly after the first React render.
  useEffect(() => {
    const supported = telegramFullscreenSupported(tg);
    setTgSupported(supported);
    const bridge = telegramBridgeFullscreenSupported(tg);
    setBridgeSupported(bridge);
    if ((supported && bridge) || !tg) return undefined;
    let attempts = 0;
    const id = window.setInterval(() => {
      attempts += 1;
      if (telegramFullscreenSupported(tg)) setTgSupported(true);
      if (telegramBridgeFullscreenSupported(tg)) setBridgeSupported(true);
      if (
        (telegramFullscreenSupported(tg) && telegramBridgeFullscreenSupported(tg)) ||
        attempts >= 25
      ) {
        window.clearInterval(id);
      }
    }, 200);
    return () => {
      window.clearInterval(id);
    };
  }, [tg]);

  const notifyUnavailable = useCallback(() => {
    toast.show(t('home.fullscreenUnavailable'));
  }, [toast]);

  const syncInsets = useCallback(() => {
    if (tg) insetsRef.current = readSafeInsets(tg);
    applyInsets();
  }, [tg, applyInsets]);

  /**
   * Re-assert native fullscreen after a foreground/unlock transition. iOS can leave the app in
   * fullscreen state while reporting zeroed insets; re-issuing the request re-triggers the native
   * inset protocol (the floating `X`/`v` pills re-anchor above the content band).
   */
  const reassertFullscreen = useCallback(() => {
    if (tg?.isFullscreen !== true) return;
    try {
      tg.requestFullscreen?.();
    } catch {
      // Ignored: re-asserting is best-effort and must never surface a toast on every foreground.
    }
  }, [tg]);

  const followUpTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearFollowUps = useCallback(() => {
    for (const id of followUpTimers.current) clearTimeout(id);
    followUpTimers.current = [];
  }, []);
  /** iOS delivers refreshed insets 100–400ms after the transition; re-read on both ticks. */
  const scheduleFollowUps = useCallback(() => {
    clearFollowUps();
    followUpTimers.current = [100, 400].map((ms) =>
      setTimeout(() => {
        if (tg) insetsRef.current = readSafeInsets(tg);
        applyInsets();
        if (isFullscreenRef.current) reassertFullscreen();
      }, ms),
    );
  }, [clearFollowUps, tg, applyInsets, reassertFullscreen]);
  useEffect(() => clearFollowUps, [clearFollowUps]);

  const applyBridgeInset = useCallback(
    (kind: 'safe' | 'content', inset: Partial<SafeAreaInset>) => {
      const normalized: SafeAreaInset = {
        top: numberOrZero(inset.top),
        bottom: numberOrZero(inset.bottom),
        left: numberOrZero(inset.left),
        right: numberOrZero(inset.right),
      };
      insetsRef.current = {
        ...insetsRef.current,
        [kind]: normalized,
      };
      applyInsets();
    },
    [applyInsets],
  );

  // Native Telegram events arrive through the early-boot dispatcher (TelegramGameProxy.
  // receiveEvent on iOS, Telegram.WebView.receiveEvent elsewhere, iframe messages on Web).
  // `fullscreen_changed` is authoritative evidence: clear the optimistic timer immediately.
  useEffect(() => {
    installTelegramNativeEventBridge();
    return subscribeTelegramNativeEvents((event) => {
      if (event.type === 'fullscreen_changed') {
        clearConfirmTimer();
        setFullscreen(event.isFullscreen);
        syncInsets();
        // iOS can re-enable vertical swipes across a fullscreen transition; re-assert the lock.
        lockVerticalSwipes(tg);
        if (event.isFullscreen) {
          // Replace the 44px fallback with the exact iOS insets as soon as possible; the client
          // often sends them one tick later, so re-read again shortly after.
          requestBridgeSafeArea('safe');
          requestBridgeSafeArea('content');
          scheduleFollowUps();
        }
        return;
      }
      if (event.type === 'fullscreen_failed') {
        clearConfirmTimer();
        notifyUnavailable();
        return;
      }
      applyBridgeInset(event.type === 'safe_area_changed' ? 'safe' : 'content', event.inset);
    });
  }, [
    applyBridgeInset,
    clearConfirmTimer,
    notifyUnavailable,
    scheduleFollowUps,
    setFullscreen,
    syncInsets,
    tg,
  ]);

  // Telegram events: fullscreen state, failures and safe-area changes. The bridge path needs the
  // fullscreenChanged event even when the high-level methods are missing.
  useEffect(() => {
    if (!tg || (!tgSupported && !bridgeSupported)) return;
    const onFullscreenChanged = (payload: unknown): void => {
      clearConfirmTimer();
      setFullscreen(boolFromPayload(payload));
      syncInsets();
      lockVerticalSwipes(tg);
    };
    const onFailed = (): void => {
      notifyUnavailable();
    };
    const onSafeArea = (): void => {
      syncInsets();
      scheduleFollowUps();
    };
    // `activated` fires when the Mini App returns to the foreground (after a lock screen, an app
    // switch or Telegram's own backgrounding). iOS resets the insets in that window.
    const onActivated = (): void => {
      syncInsets();
      requestBridgeSafeArea('safe');
      requestBridgeSafeArea('content');
      reassertFullscreen();
      scheduleFollowUps();
    };
    tg.onEvent?.('fullscreenChanged', onFullscreenChanged);
    tg.onEvent?.('fullscreenFailed', onFailed);
    tg.onEvent?.('safeAreaChanged', onSafeArea);
    tg.onEvent?.('contentSafeAreaChanged', onSafeArea);
    tg.onEvent?.('activated', onActivated);
    syncInsets();

    return () => {
      tg.offEvent?.('fullscreenChanged', onFullscreenChanged);
      tg.offEvent?.('fullscreenFailed', onFailed);
      tg.offEvent?.('safeAreaChanged', onSafeArea);
      tg.offEvent?.('contentSafeAreaChanged', onSafeArea);
      tg.offEvent?.('activated', onActivated);
      resetSafeAreaVars();
    };
  }, [
    tg,
    tgSupported,
    bridgeSupported,
    syncInsets,
    notifyUnavailable,
    clearConfirmTimer,
    setFullscreen,
    scheduleFollowUps,
    reassertFullscreen,
  ]);

  // Foreground re-sync: iOS zeroes the insets while backgrounded and only refreshes them shortly
  // after `visibilitychange`. Re-read immediately and again at 100ms/400ms.
  useEffect(() => {
    const onVisible = (): void => {
      if (document.hidden) return;
      if (tg) insetsRef.current = readSafeInsets(tg);
      applyInsets();
      reassertFullscreen();
      requestBridgeSafeArea('safe');
      requestBridgeSafeArea('content');
      scheduleFollowUps();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [tg, applyInsets, reassertFullscreen, scheduleFollowUps]);

  // Browser fallback: mirror the standard event.
  useEffect(() => {
    if (!browserSupported) return;
    const onChange = (): void => {
      setFullscreen(document.fullscreenElement !== null);
    };
    document.addEventListener('fullscreenchange', onChange);
    onChange();
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
    };
  }, [browserSupported, setFullscreen]);

  const toggle = useCallback(() => {
    if (tgSupported) {
      try {
        const result = isFullscreen ? tg?.exitFullscreen?.() : tg?.requestFullscreen?.();
        catchAsync(result, notifyUnavailable);
      } catch {
        notifyUnavailable();
      }
      return;
    }
    if (bridgeSupported) {
      // Mobile clients can expose the WebView bridge without the high-level methods. Post the
      // documented event and trust `fullscreenChanged`; if it never arrives, revert and say so.
      const next = !isFullscreen;
      if (!requestBridgeFullscreen(next)) {
        notifyUnavailable();
        return;
      }
      setFullscreen(next);
      clearConfirmTimer();
      confirmTimer.current = setTimeout(() => {
        confirmTimer.current = null;
        // Only revert if Telegram never confirmed the transition.
        if (isFullscreenRef.current === next) setFullscreen(!next);
        notifyUnavailable();
      }, 1500);
      return;
    }
    if (!browserSupported) return;
    try {
      const result = isFullscreen
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
      catchAsync(result, notifyUnavailable);
    } catch {
      notifyUnavailable();
    }
  }, [
    tgSupported,
    bridgeSupported,
    browserSupported,
    isFullscreen,
    tg,
    notifyUnavailable,
    clearConfirmTimer,
    setFullscreen,
  ]);

  const value = useMemo<FullscreenControl>(
    () => ({ isSupported, isFullscreen, toggle }),
    [isSupported, isFullscreen, toggle],
  );

  return <FullscreenContext.Provider value={value}>{children}</FullscreenContext.Provider>;
}

export function useFullscreenControl(): FullscreenControl {
  const ctx = useContext(FullscreenContext);
  if (!ctx) throw new Error('useFullscreenControl must be used inside FullscreenProvider');
  return ctx;
}
