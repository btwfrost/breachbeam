#!/usr/bin/env node
/**
 * Manual, opt-in: how accurate is the time-left estimate against the real
 * Pwned Passwords API?
 *
 * Every unique prefix is one range request, so a 5,000-password run is about
 * 5,000 requests and a minute of someone else's bandwidth. It never runs in
 * CI (`npm run check` and the workflows do not reference it) and it does
 * nothing at all without --live.
 *
 *   node serve.mjs &                          # a local copy of the site
 *   node scripts/measure-estimate.mjs --live 5000
 *
 * --latency=<ms> adds that much latency to every request through CDP, so a
 * slow connection can be measured without hunting for one; --down=<kbps> also
 * caps bandwidth. The API is still the real one, only the network in between is
 * emulated.
 *
 *   node scripts/measure-estimate.mjs --live 5000 --latency=80
 *   node scripts/measure-estimate.mjs --live 5000 --latency=150 --down=4000
 *
 * Needs puppeteer-core (already a devDependency) and Chromium: CHROME_PATH, or
 * the usual per-OS locations. BASE points at the local server.
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let puppeteer;
try {
  puppeteer = require('puppeteer-core');
} catch {
  console.error('Missing check tooling. Run: npm install');
  process.exit(1);
}

const args = process.argv.slice(2);
const live = args.includes('--live');
const count = Math.min(5000, Number(args.find((arg) => /^\d+$/.test(arg)) || 1000));
const latency = Number((args.find((arg) => arg.startsWith('--latency=')) || '').split('=')[1]) || 0;
const down = Number((args.find((arg) => arg.startsWith('--down=')) || '').split('=')[1]) || 0;

if (!live) {
  console.log('This measures the time-left estimate against the live Pwned Passwords API.');
  console.log(`It would send about ${count} range requests, which takes about ${Math.round(count / 83) + Math.round(count / 6) * (latency / 1000)} s without a bandwidth cap.`);
  console.log(`Run it deliberately: node scripts/measure-estimate.mjs --live ${count}${latency ? ` --latency=${latency}` : ''}${down ? ` --down=${down}` : ''}`);
  process.exit(0);
}

const CANDIDATES = {
  win32: [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ],
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'],
  linux: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
};

const chrome = process.env.CHROME_PATH || (CANDIDATES[process.platform] || []).find((path) => existsSync(path));
if (!chrome) {
  console.error('No Chromium binary found. Set CHROME_PATH and retry.');
  process.exit(1);
}

const base = process.env.BASE || 'http://127.0.0.1:4517';
try {
  const probe = await fetch(base);
  if (!probe.ok) throw new Error(String(probe.status));
} catch (error) {
  console.error(`No site at ${base} (${error.message}). Start one first: node serve.mjs`);
  process.exit(1);
}

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'new',
  // The scan runs inside one evaluate() call. On a throttled connection a
  // 5,000-password run can outlast Puppeteer's 180 s default.
  protocolTimeout: 600000,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    // Background tabs throttle timers and turns a 60 s scan into minutes.
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
});

const page = await browser.newPage();
if (latency || down) {
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency,
    // -1 disables the bandwidth cap; a cap applies to all six requests at
    // once, so 40 KB padded responses at 1.5 Mbps turn a minute into ten.
    downloadThroughput: down ? (down * 1024) / 8 : -1,
    uploadThroughput: down ? (down * 1024) / 8 : -1,
  });
}
await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });

// Random strings, never real passwords: this measures latency, not anyone's
// credentials. They take the same hashing and range-lookup path.
const list = Array.from({ length: count }, (_, index) => `lat${index}-${Math.random().toString(36).slice(2, 12)}`).join('\n');

const startedAt = Date.now();
const heartbeat = setInterval(() => {
  process.stderr.write(`still running: ${Math.round((Date.now() - startedAt) / 1000)} s\n`);
}, 30000);

const trace = await page.evaluate(async (value) => {
  const line = document.getElementById('progress-eta');
  // The stat tile only fills in when the scan finishes; the label carries the
  // live count while it runs.
  const label = document.getElementById('progress-label');
  const t0 = performance.now();
  const samples = [];
  const counted = () => {
    const match = /([\d,]+) of [\d,]+/.exec(label.textContent);
    return match ? parseInt(match[1].replace(/,/g, ''), 10) : 0;
  };
  document.getElementById('reset-btn').click();
  document.getElementById('paste-area').value = value;
  document.getElementById('paste-scan').click();
  const timer = setInterval(() => {
    samples.push({
      t: performance.now() - t0,
      eta: line.hidden ? '' : line.textContent,
      scanned: counted(),
    });
  }, 250);
  while (document.getElementById('results-state').hidden) {
    await new Promise((done) => setTimeout(done, 100));
    if (performance.now() - t0 > 600000) break;
  }
  clearInterval(timer);
  const finished = !document.getElementById('results-state').hidden;
  const scanned = document.getElementById('stat-scanned');
  const banner = document.getElementById('api-banner');
  const note = document.getElementById('results-note');
  return {
    total: performance.now() - t0,
    samples,
    finished,
    scanned: scanned.textContent,
    banner: banner && !banner.hidden ? banner.textContent.trim() : '',
    note: note && !note.hidden ? note.textContent.trim() : '',
  };
}, list);

clearInterval(heartbeat);
await browser.close();

const parse = (text) => {
  let match = /About (\d+) s left/.exec(text);
  if (match) return Number(match[1]) * 1000;
  match = /About (\d+) min left/.exec(text);
  if (match) return Number(match[1]) * 60000;
  return null;
};

// "A few seconds left" makes no numeric claim, so it cannot be scored.
const floorSamples = trace.samples.filter((sample) => /A few seconds left/.test(sample.eta)).length;

const estimates = trace.samples
  .map((sample) => ({ ...sample, left: parse(sample.eta) }))
  .filter((sample) => sample.left !== null)
  .map((sample) => {
    const actual = trace.total - sample.t;
    return {
      t: sample.t,
      eta: sample.eta,
      left: sample.left,
      actual,
      error: actual > 0 ? Math.round(((sample.left - actual) / actual) * 100) : null,
      minutes: /min left/.test(sample.eta),
      scanned: sample.scanned,
    };
  });

const absolute = estimates.filter((row) => row.error !== null).map((row) => Math.abs(row.error)).sort((a, b) => a - b);
const median = absolute.length ? absolute[Math.floor(absolute.length / 2)] : null;
const minuteBand = estimates.filter((row) => row.minutes);
const seconds = trace.total / 1000;

// How much the displayed figure moves between samples. A burst that the window
// failed to absorb shows up here as a large jump, not as a bad median.
const jumps = [];
for (let index = 1; index < estimates.length; index += 1) {
  const previous = estimates[index - 1];
  const current = estimates[index];
  if (current.t - previous.t > 2000) continue;
  jumps.push(Math.abs(current.left - previous.left) / Math.max(current.left, previous.left, 1));
}
jumps.sort((a, b) => a - b);
const jumpMedian = jumps.length ? Math.round(jumps[Math.floor(jumps.length / 2)] * 100) : null;
const jumpWorst = jumps.length ? Math.round(jumps.at(-1) * 100) : null;

const lastSample = trace.samples.at(-1) || { scanned: 0 };
const scanned = trace.finished ? trace.scanned : String(lastSample.scanned);
if (!trace.finished) {
  console.log(`DID NOT FINISH  ${scanned} of ${count} passwords checked in ${seconds.toFixed(1)} s`);
  console.log('Raise --down or lower --latency; the estimate is not scored.');
  process.exit(1);
}
console.log(`passwords:       ${trace.scanned} in ${seconds.toFixed(1)} s`);
console.log(`latency:         ${latency ? `+${latency} ms per request (emulated)` : 'none added'}`);
console.log(`throughput:      ${(trace.scanned.replace(/,/g, '') / seconds).toFixed(0)} passwords/s`);
console.log(`estimates:       ${estimates.length} of ${trace.samples.length} samples`);
console.log(`median error:    ${median === null ? 'n/a' : `${median}%`}`);
console.log(`first estimate:  ${estimates.length ? `${estimates[0].eta} at ${(estimates[0].t / 1000).toFixed(1)} s, actual ${(estimates[0].actual / 1000).toFixed(1)} s` : 'never shown'}`);
console.log(`last estimate:   ${estimates.length ? `${estimates.at(-1).eta} at ${(estimates.at(-1).t / 1000).toFixed(1)} s, actual ${(estimates.at(-1).actual / 1000).toFixed(1)} s` : 'never shown'}`);
console.log(`minute band:     ${minuteBand.length ? `${minuteBand.length} samples, e.g. ${minuteBand[0].eta} at ${(minuteBand[0].t / 1000).toFixed(1)} s, actual ${(minuteBand[0].actual / 1000).toFixed(1)} s (${minuteBand[0].error}%)` : 'never reached'}`);
console.log(`few-seconds:     ${floorSamples} samples (no number claimed)`);
console.log(`stability:       median ${jumpMedian === null ? 'n/a' : `${jumpMedian}%`} change per sample, worst ${jumpWorst === null ? 'n/a' : `${jumpWorst}%`}`);
if (trace.banner) console.log(`banner:          ${trace.banner}`);
if (trace.note) console.log(`note:            ${trace.note}`);

console.log('t (s)  scanned  estimate             actual  error');
for (let index = 0; index < estimates.length; index += Math.max(1, Math.floor(estimates.length / 12))) {
  const row = estimates[index];
  console.log(
    `${(row.t / 1000).toFixed(1).padStart(5)}  ${String(row.scanned).padStart(7)}  ${row.eta.padEnd(20)} ${(row.actual / 1000).toFixed(1).padStart(6)}  ${row.error === null ? '' : `${row.error}%`}`
  );
}

if (estimates.length < 5) {
  console.log(`\nTOO SHORT  ${estimates.length} numeric estimates; a list this size only shows the few-seconds floor`);
  process.exit(0);
}

const passed = median !== null && median <= 25;
console.log(passed ? '\nPASS  median error within 25%' : '\nFAIL  median error over 25%');
process.exit(passed ? 0 : 1);
