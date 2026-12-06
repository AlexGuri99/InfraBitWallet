/**
 * Telegram BiometricManager is asynchronous: `isBiometricAvailable` is only meaningful after
 * `init(callback)` fires. Reading it synchronously showed "Unavailable" on iOS.
 */
import { describe, expect, it, vi } from 'vitest';
import { initTelegramBiometrics } from '../adapters/biometry';

type Manager = {
  init?: (callback?: () => void) => void;
  isInited?: boolean;
  isBiometricAvailable?: boolean;
};

describe('initTelegramBiometrics', () => {
  it('waits for the async init callback before reporting availability', async () => {
    const manager: Manager = { isInited: false, isBiometricAvailable: false };
    manager.init = (callback) => {
      // The flag only flips once the client answers — the point of the callback.
      setTimeout(() => {
        manager.isInited = true;
        manager.isBiometricAvailable = true;
        callback?.();
      }, 10);
    };
    await expect(initTelegramBiometrics(manager)).resolves.toBe(true);
    expect(manager.isInited).toBe(true);
  });

  it('reports unavailable when the device has no biometrics after init', async () => {
    const manager: Manager = { isInited: false, isBiometricAvailable: false };
    manager.init = (callback) => {
      setTimeout(() => {
        manager.isInited = true;
        callback?.();
      }, 5);
    };
    await expect(initTelegramBiometrics(manager)).resolves.toBe(false);
  });

  it('does not re-init an already initialised manager', async () => {
    const init = vi.fn();
    await expect(
      initTelegramBiometrics({ init, isInited: true, isBiometricAvailable: true }),
    ).resolves.toBe(true);
    expect(init).not.toHaveBeenCalled();
  });

  it('resolves false when Telegram exposes no BiometricManager', async () => {
    await expect(initTelegramBiometrics(null)).resolves.toBe(false);
    await expect(initTelegramBiometrics({})).resolves.toBe(false);
  });

  it('does not hang when the client never calls back', async () => {
    const manager: Manager = { isInited: false, isBiometricAvailable: true };
    manager.init = () => {
      /* never calls back (old clients) */
    };
    await expect(initTelegramBiometrics(manager, 20)).resolves.toBe(true);
  });
});
