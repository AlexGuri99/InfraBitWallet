/**
 * Vercel treats every `.ts` file under `apps/miniapp/api/` as a serverless function and compiles
 * it during the deployment build. Tests must live outside that directory (they are in
 * `src/test/api/`), or the deployment fails on Vitest/Testing Library types.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
    const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'api');
    const offenders = walk(apiDir).filter((file) => /\.(test|spec)\.tsx?$/.test(file));
    expect(offenders).toEqual([]);
  });
});
