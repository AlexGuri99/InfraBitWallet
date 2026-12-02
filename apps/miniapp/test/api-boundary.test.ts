/**
 * Vercel treats every `.ts` file under `apps/miniapp/api/` as a serverless function and compiles
 * it during the deployment build. Two invariants keep deployments healthy:
 *
 * 1. Tests must live outside `api/` (they are in `test/api/`), or the build fails on Vitest /
 *    Testing Library types.
 * 2. The Hobby plan allows 12 serverless functions per deployment. The four EVM endpoints share
 *    one dynamic route so new chains can be added without exhausting the budget.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API_DIR = resolve(APP_DIR, 'api');
// Two configs exist: the repository root file and the one in apps/miniapp, which is the Vercel
// project's Root Directory config and therefore the one that actually deploys. Both must keep
// /api/* out of the SPA fallback.
const VERCEL_CONFIGS = [
  resolve(APP_DIR, '..', '..', 'vercel.json'),
  resolve(APP_DIR, 'vercel.json'),
];

function walk(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    const path = resolve(directory, entry);
    if (statSync(path).isDirectory()) files.push(...walk(path));
    else files.push(path);
  }
  return files;
}

describe('Vercel functions boundary', () => {
  it('keeps test and spec files out of apps/miniapp/api', () => {
    const offenders = walk(API_DIR).filter((file) => /\.(test|spec)\.tsx?$/.test(file));
    expect(offenders).toEqual([]);
  });

  it('stays within the Vercel Hobby plan serverless function limit', () => {
    const functions = walk(API_DIR).filter((file) => file.endsWith('.ts'));
    expect(functions.length).toBeGreaterThan(0);
    expect(functions.length).toBeLessThanOrEqual(12);
  });

  it('serves EVM, Solana, Bitcoin and XRP from one chain router', () => {
    expect(readdirSync(resolve(API_DIR, 'chain'))).toEqual(['[chain]']);
    expect(readdirSync(resolve(API_DIR, 'chain', '[chain]'))).toEqual(['[route].ts']);
    // The legacy per-chain function directories are gone (they would consume budget again).
    expect(() => readdirSync(resolve(API_DIR, 'evm'))).toThrow();
    expect(() => readdirSync(resolve(API_DIR, 'sol'))).toThrow();
  });
});

describe('Vercel routing', () => {
  interface RewriteRule {
    source?: unknown;
    destination?: unknown;
  }

  it('never rewrites /api/* requests to the SPA entry', () => {
    for (const configPath of VERCEL_CONFIGS) {
      const raw = JSON.parse(readFileSync(configPath, 'utf8')) as { rewrites?: RewriteRule[] };
      const rewrites = raw.rewrites ?? [];
      const spaRules = rewrites.filter(
        (rule) => rule.destination === '/index.html' || rule.destination === '/',
      );
      expect(spaRules.length, configPath).toBeGreaterThan(0);

      for (const rule of spaRules) {
        // The historical shadowing bug: "/(.*)" -> "/" served index.html for /api/evm/*.
        expect(rule.source, configPath).not.toBe('/(.*)');
        // Vercel supports a negative lookahead in the path matcher; the SPA fallback must exclude
        // /api/ so every /api/ton/*, /api/evm/* and future /api/sol/* reaches its function.
        expect(String(rule.source), configPath).toContain('(?!api/');
      }

      for (const rule of rewrites) {
        if (typeof rule.source === 'string' && rule.source.startsWith('/api')) {
          expect(rule.destination, configPath).not.toBe('/index.html');
          expect(rule.destination, configPath).not.toBe('/');
        }
      }
    }
  });
});
