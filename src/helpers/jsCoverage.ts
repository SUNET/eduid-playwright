import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { Page, TestInfo } from '@playwright/test';

/**
 * JavaScript coverage of eduid-front, collected with Chromium's V8 coverage when COVERAGE=1
 * (`npm run test:coverage`). Each test adds the byte ranges of the app bundle it executed to the worker's
 * memory; each worker writes the union to `coverage/raw/` when it ends; `scripts/js-coverage.mjs` maps them to eduid-front's source files with the bundle's
 * source map. Only the test's own `page` is measured, not second browsers (`freshBrowser`) or the
 * contexts that create accounts.
 */
export const COVERAGE_DIR = path.join(process.cwd(), 'coverage', 'raw');
const APP_BUNDLE = /\/static\/front-build\/[^/]+\.js(\?|$)/;

type V8Function = { ranges: Array<{ startOffset: number; endOffset: number; count: number }> };

export function coverageEnabled(browserName: string): boolean {
  return !!process.env.COVERAGE && browserName === 'chromium';
}

/** Writes `data` atomically, so parallel workers never read a half-written file. */
function writeOnce(file: string, data: string | Buffer): void {
  if (fs.existsSync(file)) return;
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/** What this worker's tests executed, per bundle build (sha1 of the source). */
const executedByBuild = new Map<string, { url: string; executed: Uint8Array; tests: Set<string> }>();

/**
 * Marks the executed characters of one script. V8 reports nested ranges (function, then blocks inside
 * it); the innermost range decides, so paint outer ranges first and inner ones over them.
 */
function markExecuted(target: Uint8Array, functions: V8Function[]): void {
  const ranges = functions.flatMap((f) => f.ranges);
  ranges.sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  const executed = new Uint8Array(target.length);
  for (const r of ranges) executed.fill(r.count > 0 ? 1 : 0, r.startOffset, Math.min(r.endOffset, target.length));
  for (let i = 0; i < target.length; i++) target[i] |= executed[i];
}

function intervals(executed: Uint8Array): Array<[number, number]> {
  const result: Array<[number, number]> = [];
  for (let i = 0; i < executed.length; ) {
    if (!executed[i]) { i++; continue; }
    const start = i;
    while (i < executed.length && executed[i]) i++;
    result.push([start, i]);
  }
  return result;
}

export async function startJsCoverage(page: Page): Promise<void> {
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
}

export async function saveJsCoverage(page: Page, testInfo: TestInfo): Promise<void> {
  const entries = await page.coverage.stopJSCoverage().catch(() => []);
  for (const entry of entries.filter((e) => APP_BUNDLE.test(e.url) && e.source)) {
    const source = entry.source!;
    const sha = createHash('sha1').update(source).digest('hex').slice(0, 12);
    let build = executedByBuild.get(sha);
    if (!build) {
      fs.mkdirSync(COVERAGE_DIR, { recursive: true });
      const bundle = path.join(COVERAGE_DIR, `bundle-${sha}.js`);
      if (!fs.existsSync(`${bundle}.map`)) {
        // The map is fetched now, while it still belongs to the bundle the test ran.
        const map = await page.request.get(`${entry.url.split('?')[0]}.map`).catch(() => null);
        if (map?.ok()) writeOnce(`${bundle}.map`, await map.body());
      }
      writeOnce(bundle, source);
      build = { url: entry.url.split('?')[0], executed: new Uint8Array(source.length), tests: new Set() };
      executedByBuild.set(sha, build);
    }
    markExecuted(build.executed, entry.functions);
    build.tests.add(testInfo.testId);
  }
}

/** Writes the worker's union to `coverage/raw/` (called when the worker ends). */
export function flushJsCoverage(project: string, workerIndex: number): void {
  if (!executedByBuild.size) return;
  const scripts = [...executedByBuild].map(([sha, b]) => ({ url: b.url, sha, tests: [...b.tests], executed: intervals(b.executed) }));
  fs.mkdirSync(COVERAGE_DIR, { recursive: true });
  fs.writeFileSync(path.join(COVERAGE_DIR, `${project}-worker${workerIndex}-${process.pid}.json.gz`), gzipSync(JSON.stringify({ project, scripts })));
  executedByBuild.clear();
}
