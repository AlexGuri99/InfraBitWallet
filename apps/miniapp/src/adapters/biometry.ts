/**
 * Thin adapter over the Telegram SDK biometry component.
 *
 * Feature-detected at every call; outside Telegram every method resolves to unavailable/false
 * instead of throwing. Injectable for component tests.
 *
 * Source: @telegram-apps/sdk biometry component (Mini Apps ≥ 7.2) and
 * https://core.telegram.org/bots/webapps (BiometricManager): authenticate releases a token that
 * was previously saved with updateBiometricToken.
 */
import {
  authenticateBiometry,
  biometryState,
  isBiometryAvailable,
  isBiometryMounted,
  mountBiometry,
  openBiometrySettings,
  requestBiometryAccess,
  updateBiometryToken,
} from '@telegram-apps/sdk';

export interface BiometryApi {
  /** Whether biometrics is available on this device (mounts the component when needed). */
  available(): Promise<boolean>;
  /** Whether a biometric token is stored on the device. */
  tokenSaved(): boolean;
  requestAccess(reason: string): Promise<boolean>;
  /** Returns the stored token after a successful biometric check, or undefined. */
  authenticate(reason: string): Promise<string | undefined>;
  updateToken(token: string | null): Promise<boolean>;
  openSettings(): void;
}

/** The raw Bot API `BiometricManager` injected by Telegram (before the SDK wrapper). */
interface RawBiometricManager {
  init?: ((callback?: () => void) => void) | undefined;
  isInited?: boolean | undefined;
  isBiometricAvailable?: boolean | undefined;
}

/**
 * Bot API 7.2 `BiometricManager.init(callback)` is ASYNC: `isBiometricAvailable` is only
 * meaningful after the callback fires. Reading it synchronously reports "unavailable" on iOS,
 * which is why biometrics showed as Unavailable. This resolves once init completes (or after a
 * short timeout on clients that never call back) and reports the post-init availability.
 */
export async function initTelegramBiometrics(
  manager: RawBiometricManager | null | undefined,
  timeoutMs = 1500,
): Promise<boolean> {
  const init = manager?.init;
  if (!manager || typeof init !== 'function') return false;
  if (manager.isInited !== true) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };
      try {
        init(done);
      } catch {
        done();
      }
      setTimeout(done, timeoutMs);
    });
  }
  return manager.isBiometricAvailable === true;
}

async function ensureMounted(): Promise<boolean> {
  try {
    const raw = (
      window as unknown as { Telegram?: { WebApp?: { BiometricManager?: RawBiometricManager } } }
    ).Telegram?.WebApp?.BiometricManager;
    const rawAvailable = await initTelegramBiometrics(raw);
    if (rawAvailable) return true;
    if (!isBiometryMounted() && mountBiometry.isAvailable()) await mountBiometry(undefined);
    return isBiometryAvailable();
  } catch {
    return false;
  }
}

export function createSdkBiometryApi(): BiometryApi {
  return {
    async available() {
      return ensureMounted();
    },
    tokenSaved() {
      try {
        return biometryState().tokenSaved;
      } catch {
        return false;
      }
    },
    async requestAccess(reason) {
      try {
        if (!(await ensureMounted())) return false;
        if (!requestBiometryAccess.isAvailable()) return false;
        return await requestBiometryAccess({ reason });
      } catch {
        return false;
      }
    },
    async authenticate(reason) {
      try {
        if (!(await ensureMounted())) return undefined;
        if (!authenticateBiometry.isAvailable()) return undefined;
        const { token } = await authenticateBiometry({ reason });
        return token;
      } catch {
        return undefined;
      }
    },
    async updateToken(token) {
      try {
        if (!(await ensureMounted())) return false;
        if (!updateBiometryToken.isAvailable()) return false;
        const status = await updateBiometryToken(token ? { token } : {});
        return status === 'updated';
      } catch {
        return false;
      }
    },
    openSettings() {
      try {
        if (openBiometrySettings.isAvailable()) openBiometrySettings();
      } catch {
        // Unavailable outside Telegram; nothing to do.
      }
    },
  };
}
