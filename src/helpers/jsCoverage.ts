import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { BrowserContext, CDPSession, Page, test } from '@playwright/test';

/**
 * JavaScript coverage of eduid-front, collected with Chromium's V8 coverage when COVERAGE=1
 * (`npm run test:coverage`). `scripts/js-coverage.mjs` maps the result to eduid-front's source files with
 * the bundle's source map.
 *
 * Every page of a measured browser context is measured: the test's own context and second browsers
 * (`freshBrowser`), including tabs they open. Not measured: the contexts that create accounts.
 *
 * V8 keeps its counts per document: a navigation to another site (the reference IdP, eIDAS, the SAML hops)
 * loses everything the page ran before it left, and DevTools holds back messages to a page while such a
 * navigation is pending. So each measured document gets a `beforeunload` listener that pauses in the
 * debugger; while paused, before the navigation starts, the counts are read, then the page resumes. This
 * catches `location.assign`, form posts, `page.goto` and reloads alike. The counts are also read before a
 * measured page or context is closed and when the test ends. Each read adds the executed byte ranges of
 * the app bundle to the worker's memory; the worker writes the union to `coverage/raw/` when it ends.
 */
export const COVERAGE_DIR = path.join(process.cwd(), 'coverage', 'raw');
const APP_BUNDLE = /\/static\/front-build\/[^/]+\.js(\?|$)/;
/** How long a page may stay paused for a read before the session is detached (see `onPaused`). */
const PAUSE_LIMIT_MS = 3_000;

type V8Function = { ranges: Array<{ startOffset: number; endOffset: number; count: number }> };
type ScriptCoverage = { scriptId: string; url: string; functions: V8Function[] };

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
/** Bundle sha per V8 script hash, so the source is fetched and hashed once per build. */
const shaByV8Hash = new Map<string, string>();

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

function currentTestId(): string | undefined {
  try {
    return test.info().testId;
  } catch {
    return undefined; // outside a test (worker fixture)
  }
}

/** Coverage of one page through its own CDP session. */
class PageCoverage {
  private session?: CDPSession;
  /** V8 script hash per script id, from `Debugger.scriptParsed`. */
  private hashes = new Map<string, string>();
  private reading: Promise<void> = Promise.resolve();

  constructor(private readonly page: Page, private readonly testId: string | undefined) {}

  async start(): Promise<void> {
    const session = await this.page.context().newCDPSession(this.page);
    this.session = session;
    session.on('Debugger.scriptParsed', (e: { scriptId: string; url: string; hash: string }) => {
      if (APP_BUNDLE.test(e.url)) this.hashes.set(e.scriptId, e.hash);
    });
    session.on('Debugger.paused', () => this.onPaused(session));
    await session.send('Debugger.enable');
    await session.send('Profiler.enable');
    await session.send('Profiler.startPreciseCoverage', { callCount: false, detailed: true });
  }

  /**
   * Paused by the `beforeunload` listener (or any other pause): read, then resume. If a navigation is
   * already pending, DevTools may hold both messages back until it commits, which waits for the paused
   * page (seen once in accessibility-027). Detaching the session always resumes the page, so when the
   * read and resume have not answered in time, detach and measure on with a new session; only that
   * document's counts are lost.
   */
  private async onPaused(session: CDPSession): Promise<void> {
    const answered = this.read().then(() => session.send('Debugger.resume')).then(() => true, () => true);
    const timeout = new Promise<false>((resolve) => setTimeout(() => resolve(false), PAUSE_LIMIT_MS));
    if ((await Promise.race([answered, timeout])) || this.session !== session) return;
    this.session = undefined;
    await session.detach().catch(() => {});
    if (!this.page.isClosed()) await this.start().catch(() => {});
  }

  /** Reads (and resets) V8's counts and adds the app bundle's to the worker's union. Never throws. */
  read(): Promise<void> {
    this.reading = this.reading.then(() => this.readNow().catch(() => {}));
    return this.reading;
  }

  private async readNow(): Promise<void> {
    if (!this.session || this.page.isClosed()) return;
    const { result } = (await this.session.send('Profiler.takePreciseCoverage')) as { result: ScriptCoverage[] };
    for (const script of result.filter((s) => APP_BUNDLE.test(s.url))) {
      const v8Hash = this.hashes.get(script.scriptId);
      let sha = v8Hash ? shaByV8Hash.get(v8Hash) : undefined;
      if (!sha) {
        const { scriptSource } = (await this.session.send('Debugger.getScriptSource', { scriptId: script.scriptId })) as { scriptSource: string };
        sha = await this.register(script.url, scriptSource);
        if (v8Hash) shaByV8Hash.set(v8Hash, sha);
      }
      const build = executedByBuild.get(sha)!;
      markExecuted(build.executed, script.functions);
      if (this.testId) build.tests.add(this.testId);
    }
  }

  /** Saves a bundle build (source and source map) the first time it is seen; returns its sha. */
  private async register(url: string, source: string): Promise<string> {
    const sha = createHash('sha1').update(source).digest('hex').slice(0, 12);
    if (!executedByBuild.has(sha)) {
      fs.mkdirSync(COVERAGE_DIR, { recursive: true });
      const bundle = path.join(COVERAGE_DIR, `bundle-${sha}.js`);
      if (!fs.existsSync(`${bundle}.map`)) {
        // The map is fetched now, while it still belongs to the bundle the test ran.
        const map = await this.page.request.get(`${url.split('?')[0]}.map`).catch(() => null);
        if (map?.ok()) writeOnce(`${bundle}.map`, await map.body());
      }
      writeOnce(bundle, source);
      executedByBuild.set(sha, { url: url.split('?')[0], executed: new Uint8Array(source.length), tests: new Set() });
    }
    return sha;
  }
}

/** Measured contexts of the running test, read once more when it ends (`finishJsCoverage`). */
const measured = new Set<() => Promise<void>>();

/**
 * Measures every page of `context`, now and later, until the test ends. Call it before the first page of
 * the context navigates.
 */
export async function measureContext(context: BrowserContext): Promise<void> {
  const testId = currentTestId();
  const pages = new Map<Page, PageCoverage>();
  const pending: Promise<void>[] = [];
  const track = (page: Page) => {
    if (pages.has(page)) return;
    const coverage = new PageCoverage(page, testId);
    pages.set(page, coverage);
    pending.push(coverage.start().catch(() => {}));
    const close = page.close.bind(page);
    page.close = async (...args) => {
      await coverage.read();
      return close(...args);
    };
  };
  // Runs in every document before its own scripts; `debugger` only pauses while DevTools listens.
  await context.addInitScript(() => addEventListener('beforeunload', function eduidCoverageRead() { debugger; }));
  context.pages().forEach(track);
  context.on('page', track);
  await Promise.all(pending);

  const readAll = () => Promise.all([...pages.values()].map((c) => c.read())).then(() => {});
  const close = context.close.bind(context);
  context.close = async (...args) => {
    measured.delete(readAll);
    await readAll();
    return close(...args);
  };
  measured.add(readAll);
}

/** Reads every page still measured by the running test (called when the test's `page` fixture ends). */
export async function finishJsCoverage(): Promise<void> {
  await Promise.all([...measured].map((read) => read()));
  measured.clear();
}

/** Writes the worker's union to `coverage/raw/` (called when the worker ends). */
export function flushJsCoverage(project: string, workerIndex: number): void {
  if (!executedByBuild.size) return;
  const scripts = [...executedByBuild].map(([sha, b]) => ({ url: b.url, sha, tests: [...b.tests], executed: intervals(b.executed) }));
  fs.mkdirSync(COVERAGE_DIR, { recursive: true });
  fs.writeFileSync(path.join(COVERAGE_DIR, `${project}-worker${workerIndex}-${process.pid}.json.gz`), gzipSync(JSON.stringify({ project, scripts })));
  executedByBuild.clear();
}
