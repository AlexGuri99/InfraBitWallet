/**
 * Visual-viewport height tracking: `--app-height` follows the visible viewport so the iOS
 * keyboard cannot cover the bottom CTA.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_HEIGHT_VAR,
  applyAppHeight,
  computeAppHeight,
  installViewportHeight,
} from '../ui/viewport';

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty(APP_HEIGHT_VAR);
});

describe('computeAppHeight', () => {
  it('prefers the visual viewport height', () => {
    expect(computeAppHeight({ height: 612.4 }, 900)).toBe(612);
  });

  it('falls back to innerHeight when the visual viewport is missing or invalid', () => {
    expect(computeAppHeight(null, 812)).toBe(812);
    expect(computeAppHeight({ height: 0 }, 812)).toBe(812);
    expect(computeAppHeight({ height: Number.NaN }, 812)).toBe(812);
  });
});

describe('applyAppHeight', () => {
  it('writes the visible height to the CSS variable', () => {
    const calls: Array<[string, string]> = [];
    const root = {
      style: {
        setProperty: (name: string, value: string) => {
          calls.push([name, value]);
        },
      },
    };
    expect(applyAppHeight(root, { height: 540 }, 900)).toBe(540);
    expect(calls).toEqual([[APP_HEIGHT_VAR, '540px']]);
  });
});

describe('installViewportHeight', () => {
  it('tracks visualViewport resize and stops on cleanup', () => {
    const listeners = new Map<string, () => void>();
    const visualViewport = {
      height: 700,
      addEventListener: (type: string, cb: () => void) => listeners.set(type, cb),
      removeEventListener: (type: string) => listeners.delete(type),
    };
    vi.stubGlobal('visualViewport', visualViewport);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });

    const cleanup = installViewportHeight();
    expect(document.documentElement.style.getPropertyValue(APP_HEIGHT_VAR)).toBe('700px');

    visualViewport.height = 420;
    listeners.get('resize')?.();
    expect(document.documentElement.style.getPropertyValue(APP_HEIGHT_VAR)).toBe('420px');

    cleanup();
    expect(listeners.has('resize')).toBe(false);
  });
});
