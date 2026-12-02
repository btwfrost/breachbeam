#!/usr/bin/env node
/**
 * End-to-end scanner test: the real page, the real parsing and rendering, with
 * Pwned Passwords and /api/email answered from this process.
 *
 * Three shipped bugs would have been caught here: the truncation note stacking
 * up, a padded password being checked as its trimmed form, and a comma-heavy
 * passphrase being cut into a fragment. `scripts/test-parser.mjs` covers the
 * parser's contract; this covers what the visitor actually sees.
 *
 *   node scripts/check-scanner.mjs
 *
 * Needs puppeteer-core (a devDependency) and a Chromium binary: CHROME_PATH, or
 * the usual per-OS locations. Exit code 1 on any failed expectation.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, extname, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let puppeteer;
try {
  puppeteer = require('puppeteer-core');
} catch {
  console.error('Missing check tooling. Run: npm install');
  process.exit(1);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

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

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
};

const server = createServer(async (request, response) => {
  let target = request.url.split('?')[0];
  if (target === '/') target = '/index.html';
  if (target.endsWith('/')) target += 'index.html';
  for (const candidate of [join(ROOT, target), join(ROOT, `${target}.html`)]) {
    try {
      const body = await readFile(candidate);
      response.writeHead(200, { 'content-type': TYPES[extname(candidate)] || 'application/octet-stream', 'cache-control': 'no-store' });
      response.end(body);
      return;
    } catch {
      /* try the next form */
    }
  }
  response.writeHead(404, { 'content-type': 'text/plain' });
  response.end('not found');
});

const port = await new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));
const base = `http://127.0.0.1:${port}`;

const sha1 = (value) => createHash('sha1').update(value, 'utf8').digest('hex').toUpperCase();
const breached = new Set(['hunter2', 'summer2019', 'correct,horse,battery,staple']);
const ranges = new Map();
for (const password of breached) {
  const hash = sha1(password);
  const prefix = hash.slice(0, 5);
  ranges.set(prefix, `${ranges.get(prefix) || ''}${hash.slice(5)}:42\n`);
}

let emailPayload = { breaches: [], truncated: false };
// Locally the range stub answers instantly, which is nothing like a real list.
let rangeDelay = 0;

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
});

const browserPage = await browser.newPage();
await browserPage.setRequestInterception(true);
browserPage.on('request', async (request) => {
  const url = request.url();
  if (url.startsWith('https://api.pwnedpasswords.com/range/')) {
    const prefix = url.split('/range/')[1];
    if (rangeDelay) await new Promise((done) => setTimeout(done, rangeDelay));
    request.respond({
      status: 200,
      contentType: 'text/plain',
      // Cross-origin, and the client sends `Add-Padding`, so the browser
      // preflights this and the stub has to allow the header as well.
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'Add-Padding',
        'access-control-allow-methods': 'GET, OPTIONS',
      },
      body: ranges.get(prefix) || '',
    });
    return;
  }
  if (url.endsWith('/api/email')) {
    request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(emailPayload) });
    return;
  }
  request.continue();
});

const failures = [];
function check(name, condition, detail) {
  if (condition) {
    console.log(`ok   ${name}`);
  } else {
    console.log(`FAIL ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
    failures.push(name);
  }
}

await browserPage.goto(`${base}/`, { waitUntil: 'domcontentloaded' });

/** Reset to the input phase, paste, scan, and read what the visitor sees. */
async function scan(text) {
  return browserPage.evaluate(async (value) => {
    const results = document.getElementById('results-state');
    document.getElementById('reset-btn').click();
    await new Promise((done) => setTimeout(done, 100));
    document.getElementById('paste-area').value = value;
    document.getElementById('paste-scan').click();
    // The table keeps its last rows while hidden, so wait for the panel rather
    // than for rows: reset hides it and the new scan shows it.
    for (let attempt = 0; attempt < 80; attempt += 1) {
      await new Promise((done) => setTimeout(done, 50));
      if (!results.hidden) break;
    }
    await new Promise((done) => setTimeout(done, 150));
    const note = document.getElementById('results-note');
    return {
      note: (note ? note.textContent : '').trim(),
      rows: [...document.querySelectorAll('#results-body tr')].map((row) => ({
        length: row.querySelector('.pw__len').textContent,
        labels: (row.querySelector('.labels') || {}).textContent || '',
        signals: row.querySelectorAll('td')[1].textContent.trim(),
        risk: row.className,
      })),
    };
  }, text);
}

const padded = await scan(' hunter2 ');
check('a padded password keeps its own row', padded.rows.some((row) => row.length === '9'), padded.rows);
check(
  'the unquoted reading is checked and reported leaked',
  padded.rows.some((row) => row.length === '7' && row.labels === 'unquoted' && /leaked/.test(row.signals)),
  padded.rows
);
check(
  'the note explains the unquoted row and the cap',
  /unquoted reading/.test(padded.note) && /count toward the [\d,]+-password cap/.test(padded.note),
  padded.note
);

const passphrase = await scan('correct,horse,battery,staple\nTr0ub4dor&3,again\nNuMb3r,Two\nlast,one');
check('a comma-heavy passphrase is checked whole', passphrase.rows[0] && passphrase.rows[0].length === '28', passphrase.rows);
check('the leaked passphrase is reported leaked', /leaked/.test(passphrase.rows[0].signals), passphrase.rows[0]);
check('passphrase rows carry no CSV labels', passphrase.rows.every((row) => row.labels === ''), passphrase.rows);

await scan('hunter2');

/* ---------------------------------------------------------------- estimate */

// A fast local stub finishes 2,000 lookups in well under a second, so a small
// delay stands in for a real list long enough for the estimate to appear.
rangeDelay = 20;
const estimate = await browserPage.evaluate(async (value) => {
  document.getElementById('reset-btn').click();
  await new Promise((done) => setTimeout(done, 100));
  document.getElementById('paste-area').value = value;
  document.getElementById('paste-scan').click();
  const line = document.getElementById('progress-eta');
  let seen = '';
  for (let attempt = 0; attempt < 80; attempt += 1) {
    await new Promise((done) => setTimeout(done, 100));
    if (!line.hidden && /left/.test(line.textContent)) {
      seen = line.textContent;
      break;
    }
  }
  document.getElementById('cancel-scan').click();
  return { seen };
}, Array.from({ length: 2000 }, (_, index) => `eta-${index}-${index * 7919}`).join('\n'));
check('a large list gets a time estimate', /left/.test(estimate.seen), estimate);
rangeDelay = 0;

const oversize = await browserPage.evaluate(async () => {
  document.getElementById('reset-btn').click();
  await new Promise((done) => setTimeout(done, 50));
  const area = document.getElementById('paste-area');
  area.value = 'x'.repeat(3 * 1024 * 1024);
  area.dispatchEvent(new Event('input', { bubbles: true }));
  const counter = document.getElementById('paste-count');
  const warned = /over the 2 MB limit/.test(counter.textContent) && counter.classList.contains('micro--warn');
  document.getElementById('paste-scan').click();
  await new Promise((done) => setTimeout(done, 300));
  return {
    counter: counter.textContent,
    warned,
    error: (document.getElementById('input-error').textContent || '').trim(),
    stillInput: !document.getElementById('input-state').hidden,
  };
});
check('the counter warns before the scan is refused', oversize.warned, oversize.counter);
check('an oversize paste is refused, not parsed', /2 MB/.test(oversize.error) && oversize.stillInput, oversize);

/* ------------------------------------------------------------- email check */

const email = async (payload) => {
  emailPayload = payload;
  return browserPage.evaluate(async () => {
    const list = document.getElementById('email-results');
    const before = list.innerHTML;
    document.getElementById('email-input').value = 'someone@example.com';
    document.getElementById('email-form').requestSubmit();
    for (let attempt = 0; attempt < 80; attempt += 1) {
      await new Promise((done) => setTimeout(done, 50));
      if (!list.hidden && list.innerHTML !== before) break;
    }
    await new Promise((done) => setTimeout(done, 150));
    return {
      rows: [...document.querySelectorAll('#email-results .breach')].map((item) => ({
        title: (item.querySelector('.breach__title') || {}).textContent,
        links: [...item.querySelectorAll('a')].map((anchor) => anchor.getAttribute('href')),
      })),
      truncationNotes: document.querySelectorAll('#email-truncated').length,
      more: !document.getElementById('email-more').hidden,
    };
  });
};

const mixed = await email({
  truncated: true,
  breaches: [
    { name: 'Adobe', title: 'Adobe', date: '2013-10-04', pwnCount: 152445165, dataClasses: ['Passwords'], verified: true },
    { name: 'NotARealBreachAtAll', title: 'Not A Real Breach', date: '2020-01-01', pwnCount: 1, dataClasses: ['Email addresses'], verified: true },
    { name: 'Suno', title: 'Suno', date: '2025-11-25', pwnCount: 1, dataClasses: ['Passwords'], verified: true },
  ],
});
check('a mapped breach links to its directory page', mixed.rows.some((row) => row.links.includes('/breaches/adobe')), mixed.rows);
check('an unmapped breach gets no link', mixed.rows.some((row) => row.title === 'Not A Real Breach' && row.links.length === 0), mixed.rows);
check('a truncated answer shows one truncation note', mixed.truncationNotes === 1, mixed.truncationNotes);

const truncatedAgain = await email({ truncated: true, breaches: [{ name: 'Adobe', title: 'Adobe', date: '2013-10-04', pwnCount: 1, dataClasses: ['Passwords'], verified: true }] });
check('a second truncated answer does not stack a second note', truncatedAgain.truncationNotes === 1, truncatedAgain.truncationNotes);

const clean = await email({ truncated: false, breaches: [{ name: 'Suno', title: 'Suno', date: '2025-11-25', pwnCount: 1, dataClasses: ['Passwords'], verified: true }] });
check('a complete answer clears the truncation note', clean.truncationNotes === 0, clean.truncationNotes);
check('the directory hint stays available', clean.more === true, clean.more);

await browser.close();
server.close();

console.log(failures.length ? `\n${failures.length} scanner check(s) failed` : '\nscanner checks passed');
process.exit(failures.length ? 1 : 0);
