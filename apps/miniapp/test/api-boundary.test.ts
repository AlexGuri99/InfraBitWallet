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
import { readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'api');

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

  it('serves every EVM endpoint from one dynamic function', () => {
    const evmFunctions = readdirSync(resolve(API_DIR, 'evm')).filter((file) =>
      file.endsWith('.ts'),
    );
    expect(evmFunctions).toEqual(['[route].ts']);
  });
});
