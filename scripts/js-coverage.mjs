#!/usr/bin/env node
/**
 * Turns the raw coverage from `COVERAGE=1 playwright test` (coverage/raw/, see src/helpers/jsCoverage.ts)
 * into line coverage of eduid-front's source files, using the bundle's source map. No dependencies.
 *
 * A source line counts as coverable if the bundle has code mapped to it, and as covered if any test ran
 * the start of that code. This is close to Istanbul's line coverage, but a line whose code runs only
 * partly (`a && b()`) counts as covered.
 *
 * Output: coverage/js-coverage.md (summary), coverage/js-coverage.json (uncovered lines per file),
 * coverage/js-coverage.html (the sources with uncovered lines marked).
 */
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const RAW = path.join('coverage', 'raw');
const OUT = 'coverage';
const APP_PREFIX = 'webpack://eduid-front/./';
const isAppSource = (s) => s.startsWith(`${APP_PREFIX}src/`) && !/\.(css|scss)$/.test(s);

if (!fs.existsSync(RAW)) {
  console.error(`No ${RAW}: run "npm run test:coverage" first.`);
  process.exit(1);
}

// 1. Merge what all tests executed, per bundle build.
const builds = new Map(); // sha -> { url, source, executed: Uint8Array, tests, projects }
for (const file of fs.readdirSync(RAW).filter((f) => f.endsWith('.json.gz'))) {
  const raw = JSON.parse(gunzipSync(fs.readFileSync(path.join(RAW, file))).toString('utf8'));
  for (const script of raw.scripts) {
    let build = builds.get(script.sha);
    if (!build) {
      const source = fs.readFileSync(path.join(RAW, `bundle-${script.sha}.js`), 'utf8');
      build = { url: script.url, sha: script.sha, source, executed: new Uint8Array(source.length), tests: new Set(), projects: new Set() };
      builds.set(script.sha, build);
    }
    for (const [start, end] of script.executed) build.executed.fill(1, start, end);
    for (const t of script.tests) build.tests.add(`${raw.project}:${t}`);
    build.projects.add(raw.project);
  }
}
if (!builds.size) {
  console.error('No coverage of the app bundle was recorded.');
  process.exit(1);
}

// 2. Source map decoding (Base64 VLQ).
const B64 = new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c, i]));
function decodeVlq(segment) {
  const values = [];
  let value = 0;
  let shift = 0;
  for (const c of segment) {
    const digit = B64.get(c);
    value += (digit & 31) << shift;
    if (digit & 32) { shift += 5; continue; }
    values.push(value & 1 ? -(value >>> 1) : value >>> 1);
    value = 0;
    shift = 0;
  }
  return values;
}

function lineCoverage(build) {
  const map = JSON.parse(fs.readFileSync(path.join(RAW, `bundle-${build.sha}.js.map`), 'utf8'));
  const lineStarts = [0];
  for (let i = 0; i < build.source.length; i++) if (build.source.charCodeAt(i) === 10) lineStarts.push(i + 1);
  const files = new Map(); // source index -> Map(line -> covered)
  let src = 0;
  let srcLine = 0;
  map.mappings.split(';').forEach((line, genLine) => {
    let genCol = 0;
    for (const seg of line.split(',')) {
      if (!seg) continue;
      const v = decodeVlq(seg);
      genCol += v[0];
      if (v.length < 4) continue;
      src += v[1];
      srcLine += v[2];
      if (!isAppSource(map.sources[src])) continue;
      const offset = lineStarts[genLine] + genCol;
      let lines = files.get(src);
      if (!lines) files.set(src, (lines = new Map()));
      lines.set(srcLine + 1, (lines.get(srcLine + 1) ?? false) || build.executed[offset] === 1);
    }
  });
  return [...files].map(([i, lines]) => {
    const name = map.sources[i].slice(APP_PREFIX.length);
    const all = [...lines.keys()].sort((a, b) => a - b);
    const uncovered = all.filter((l) => !lines.get(l));
    return { file: name, lines: all.length, covered: all.length - uncovered.length, uncovered, content: map.sourcesContent?.[i] ?? '' };
  }).sort((a, b) => a.file.localeCompare(b.file));
}

const pct = (c, t) => (t ? ((100 * c) / t).toFixed(1) : '–');
const dirOf = (f) => f.split('/').slice(0, f.startsWith('src/components/') ? 3 : 2).join('/');

// 3. Reports.
fs.mkdirSync(OUT, { recursive: true });
const md = [];
const json = [];
let html = '';
for (const build of builds.values()) {
  const files = lineCoverage(build);
  // Chunks loaded on demand (e.g. the password-strength library) contain no eduid-front sources.
  if (!files.length) continue;
  const total = files.reduce((a, f) => a + f.lines, 0);
  const covered = files.reduce((a, f) => a + f.covered, 0);
  const dirs = new Map();
  for (const f of files) {
    const d = dirs.get(dirOf(f.file)) ?? { lines: 0, covered: 0, files: 0 };
    d.lines += f.lines; d.covered += f.covered; d.files++;
    dirs.set(dirOf(f.file), d);
  }
  const summary = `eduid-front line coverage: ${pct(covered, total)} % (${covered} of ${total} lines in ${files.length} files)`;
  console.log(`${summary}\n  bundle ${build.url} (${build.sha}), ${build.tests.size} tests, projects: ${[...build.projects].join(', ')}`);

  md.push(`# JavaScript coverage of eduid-front`, '', `**${summary}.**`, '',
    `Bundle \`${build.url}\` (sha1 \`${build.sha}\`), measured in ${build.tests.size} tests in the projects ${[...build.projects].join(', ')}. Generated ${new Date().toISOString()}.`, '',
    'Line coverage starts high: importing a module runs its top-level lines (imports, component and slice definitions), so every file the bundle contains has some covered lines as soon as the app loads. Compare files and directories with each other rather than reading the total as "how much is tested".', '',
    '## By directory', '', '| Directory | Files | Lines | Covered | % |', '|---|---:|---:|---:|---:|',
    ...[...dirs].sort((a, b) => a[0].localeCompare(b[0])).map(([d, v]) => `| ${d} | ${v.files} | ${v.lines} | ${v.covered} | ${pct(v.covered, v.lines)} |`), '',
    '## Most uncovered lines', '', '| File | Lines | Uncovered | % covered |', '|---|---:|---:|---:|',
    ...[...files].sort((a, b) => b.uncovered.length - a.uncovered.length).slice(0, 30)
      .map((f) => `| ${f.file} | ${f.lines} | ${f.uncovered.length} | ${pct(f.covered, f.lines)} |`), '',
    '## All files', '', '| File | Lines | Covered | % |', '|---|---:|---:|---:|',
    ...files.map((f) => `| ${f.file} | ${f.lines} | ${f.covered} | ${pct(f.covered, f.lines)} |`), '');
  json.push({ bundle: build.url, sha: build.sha, lines: total, covered, files: files.map(({ content, ...f }) => f) });

  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  html += `<h1>${esc(summary)}</h1>` + files.map((f) => {
    const unc = new Set(f.uncovered);
    const body = f.content.split('\n').map((text, i) => `<span${unc.has(i + 1) ? ' class="u"' : ''}><i>${i + 1}</i>${esc(text)}</span>`).join('\n');
    return `<details><summary><b>${pct(f.covered, f.lines)} %</b> ${esc(f.file)} <small>(${f.uncovered.length} of ${f.lines} lines uncovered)</small></summary><pre>${body}</pre></details>`;
  }).join('\n');
}
fs.writeFileSync(path.join(OUT, 'js-coverage.md'), md.join('\n'));
fs.writeFileSync(path.join(OUT, 'js-coverage.json'), JSON.stringify(json.length === 1 ? json[0] : json, null, 1));
if (!json.length) { console.error('No eduid-front sources found in the measured bundles.'); process.exit(1); }
fs.writeFileSync(path.join(OUT, 'js-coverage.html'), `<!doctype html><meta charset="utf-8"><title>eduid-front coverage</title>
<style>body{font:14px system-ui;margin:16px}summary{cursor:pointer;padding:2px 0}pre{font:12px ui-monospace,monospace;background:#fafafa;padding:8px;overflow:auto}
pre span{display:block}pre .u{background:#fdd}pre i{display:inline-block;width:4em;color:#999;font-style:normal;user-select:none}</style>${html}`);
const urls = [...builds.values()].map((b) => b.url);
if (new Set(urls).size < urls.length) console.warn('Warning: one bundle was measured in more than one build (dev was redeployed during the run); each build is reported on its own.');
console.log(`Reports: ${OUT}/js-coverage.md, ${OUT}/js-coverage.json, ${OUT}/js-coverage.html`);
