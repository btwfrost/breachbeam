/* ==========================================================================
   Breachbeam — client-only password breach scanner.
   No passwords are uploaded, stored or logged. Ever.
   ========================================================================== */
'use strict';

const RANGE_ENDPOINT = 'https://api.pwnedpasswords.com/range/';
const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB of text
const MAX_PASSWORDS = 1000; // per scan, keeps the API calls polite
const CONCURRENCY = 6;
const RISK_ORDER = { critical: 0, exposed: 1, unknown: 2, reused: 3, weak: 4, clear: 5 };

/* A small offline list so the page is useful (and honest) when the API is
   unreachable. HIBP remains the authority for breach counts. */
const COMMON_PASSWORDS = new Set(
  `
123456
password
12345678
qwerty
123456789
12345
1234
111111
1234567
dragon
123123
baseball
abc123
football
monkey
letmein
696969
shadow
master
666666
qwertyuiop
123321
mustang
1234567890
michael
654321
superman
1qaz2wsx
7777777
121212
000000
qazwsx
123qwe
killer
trustno1
jordan
jennifer
zxcvbnm
asdfgh
hunter
buster
soccer
harley
batman
andrew
tigger
sunshine
iloveyou
2000
charlie
robert
thomas
hockey
ranger
daniel
starwars
112233
george
computer
michelle
jessica
pepper
1111
zxcvbn
555555
11111111
131313
freedom
777777
pass
maggie
159753
aaaaaa
ginger
princess
joshua
cheese
amanda
summer
love
ashley
6969
nicole
chelsea
biteme
matthew
access
yankees
987654321
dallas
austin
thunder
taylor
matrix
william
corvette
hello
martin
heather
secret
merlin
diamond
1234qwer
gfhjkm
hammer
silver
222222
88888888
anthony
justin
test
bailey
q1w2e3r4t5
patrick
internet
scooter
orange
11111
golfer
cookie
richard
samantha
bigdog
guitar
jackson
whatever
mickey
chicken
sparky
snoopy
maverick
phoenix
camaro
peanut
morgan
welcome
falcon
cowboy
ferrari
samsung
andrea
smokey
steelers
joseph
mercedes
dakota
arsenal
eagles
melissa
boomer
booboo
spider
nascar
monster
tigers
yellow
xxxxxx
123123123
gateway
marina
diablo
bulldog
qwer1234
compaq
purple
hardcore
banana
junior
hannah
123654
porsche
lakers
iceman
money
cowboys
987654
london
tennis
999999
ncc1701
coffee
scooby
0000
miller
boston
q1w2e3r4
brandon
yamaha
chester
mother
forever
johnny
edward
333333
oliver
redsox
player
nikita
knight
fender
barney
midnight
please
brandy
chicago
badboy
iwantu
slayer
rangers
charles
angel
flower
bigdaddy
rabbit
wizard
jasper
enter
rachel
chris
steven
winner
adidas
victoria
natasha
1q2w3e4r
jasmine
winter
prince
marine
ghbdtn
fishing
cocacola
casper
james
232323
raiders
888888
marlboro
gandalf
asdfasdf
crystal
87654321
12344321
golden
8675309
panther
lauren
angela
spanky
thx1138
angels
madison
winston
shannon
mike
toyota
jordan23
canada
sophie
apples
tiger
razz
123abc
pokemon
qazxsw
55555
qwaszx
muffin
johnson
murphy
cooper
jonathan
liverpoo
david
danielle
159357
jackie
1990
123456a
789456
turtle
abcd1234
scorpion
qazwsxedc
101010
butter
carlos
password1
dennis
slipknot
qwerty123
booger
asdf
1991
black
startrek
12341234
cameron
newyork
rainbow
nathan
john
1992
rocket
viking
redskins
asdfghjkl
1212
sierra
peaches
gemini
doctor
wilson
sandra
helpme
qwertyui
victor
florida
dolphin
pookie
captain
tucker
blue
liverpool
theman
bandit
dolphins
myname
admin
welcome1
password123
qwerty1
p@ssw0rd
passw0rd
zaq12wsx
kangaroo
whatever1
sunshine1
summer2019
summer2020
winter2020
iloveyou1
princess1
football1
baseball1
hunter2
test123
admin123
changeme
default
guest
user
login
letmein1
monkey123
dragon123
shadow1
master1
michael1
superman1
batman1
starwars1
computer1
internet1
q1w2e3
1qazxsw2
qazwsx123
abc12345
1234abcd
a1b2c3d4
qwerty1234
p@ssword
pass1234
`.trim().split('\n')
);

const SAMPLE = `gmail — personal,you@gmail.com,hunter2
netflix — family plan,family@proton.me,GreenFalcon!Nimbus42
amazon.co.uk,k.marsh,summer2019
GitHub,kirsten-m,Tr0ub4dor&3
work VPN,kmarsh,correcthorsebatterystaple
Steam,kraken42,qwerty123
Spotify,kraken42,ILoveMyCat2018
old forum (2009),kirsten,password123
bank — main,kirsten.marsh,n7$Kq2!vLp9#Wm
router admin,admin,letmein`;

const EYE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l16 16"/><path d="M9.9 5.9A9.6 9.6 0 0 1 12 5.7c6 0 9.5 6.3 9.5 6.3a17 17 0 0 1-3 3.6"/><path d="M6.3 8.1A17.5 17.5 0 0 0 2.5 12s3.5 6.3 9.5 6.3a9.7 9.7 0 0 0 3.9-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

/* ==========================================================================
   State
   ========================================================================== */
const state = {
  phase: 'input', // input | scanning | results
  entries: [],
  results: [],
  filter: 'all',
  query: '',
  revealed: new Set(),
  progress: { stage: 'hash', done: 0, total: 0 },
  abort: null,
  duration: 0,
  skipped: 0,
  truncated: false,
  note: '',
};

const el = {};
const encoder = new TextEncoder();
const rangeCache = new Map();

/* Open the Pwned Passwords connection when someone starts using the scanner,
   not on page load: a visitor who never scans never touches a third party. */
let preconnected = false;
function preconnectForScan() {
  if (preconnected) return;
  preconnected = true;
  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = 'https://api.pwnedpasswords.com';
  link.crossOrigin = 'anonymous';
  document.head.appendChild(link);
}

const FILTERS = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'breached', label: 'In breaches', test: (r) => r.count > 0 },
  { id: 'reused', label: 'Reused', test: (r) => r.reused },
  { id: 'weak', label: 'Weak', test: (r) => r.strength.level === 'weak' },
  { id: 'clear', label: 'Nothing found', test: (r) => r.risk === 'clear' },
];

/* ==========================================================================
   Small helpers
   ========================================================================== */
const fmt = (n) => Number(n).toLocaleString('en-US');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function plural(count, one, many) {
  return count === 1 ? one : many;
}

function stripQuotes(value) {
  const trimmed = value.trim();
  if (trimmed.length > 1) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

/* ==========================================================================
   Parsing — never leaves the tab
   ========================================================================== */
/** Quote-aware split, so `"smith, jane",hunter2` keeps its comma. */
function splitDelimited(line, delimiter) {
  const values = [];
  let value = '';
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      values.push(value);
      value = '';
    } else {
      value += char;
    }
  }
  values.push(value);
  // Values are returned exactly as written. Quotes are syntax and are consumed
  // above, but padding around a field is not: `, hunter2` may be a password
  // with a leading space, and trimming it here would hash a different string.
  return values;
}

/**
 * Decide once whether the input is a delimited export or a plain list.
 *
 * Counting lines that merely contain a comma was too generous: a list of
 * passphrases like `correct,horse,battery,staple` mostly contains commas, and
 * every one of them would be cut at a comma and the fragment checked instead
 * of the password. A delimiter now has to appear on *every* sampled line and
 * split every line into the same number of columns — the shape an export has
 * and a list of passphrases rarely does. Without a header row, two columns
 * need five agreeing lines and three or more need three, so a short list that
 * happens to have matching commas is still read as passwords.
 */
function detectDialect(lines) {
  const sample = lines.slice(0, 60);
  if (!sample.length) return null;

  let best = null;

  for (const delimiter of ['\t', ',', ';', '|']) {
    if (!sample.every((line) => line.includes(delimiter))) continue;

    const rows = sample.map((line) => splitDelimited(line, delimiter));
    const columns = rows[0].length;
    if (columns < 2) continue;

    const shaped = rows.every((row) => row.length === columns);
    if (!shaped) continue;

    // No password column at all: `site,user,` on every line is not something
    // this tool can check, and treating it as CSV would check empty strings.
    if (!rows.some((row) => row[row.length - 1] !== '')) continue;

    const header = isHeaderRow(rows[0]);
    const minimum = header ? 1 : columns >= 3 ? 3 : 5;
    if (sample.length < minimum) continue;

    const score = (header ? 100 : 0) + columns * 10 + sample.length;
    if (!best || score > best.score) best = { delimiter, score };
  }

  return best ? best.delimiter : null;
}

function isHeaderRow(parts) {
  if (parts.length < 2) return false;
  const last = parts[parts.length - 1].toLowerCase();
  return last === 'password' || last === 'passwd' || last === 'pass';
}

/**
 * Parse without ever rewriting a password.
 *
 * This used to trim every line and strip wrapping quotes before hashing, so
 * ` hunter2 ` was looked up as `hunter2`. When the trimmed form is clean and
 * the real one is breached, the visitor is told the wrong thing — the worst
 * failure this tool can have. Each password is now hashed exactly as written,
 * and the trimmed/unquoted reading is checked *as well* when it differs, so a
 * padded or quoted export cannot hide a breach either way.
 */
function parsePasswords(text) {
  const map = new Map();
  let skipped = 0;

  // Blank lines are skipped; a line of spaces is not, because `   ` may be the
  // whole password and trimming is exactly what hid it before. CR-only
  // exports are split too, or the entire file becomes one entry.
  const lines = text.split(/\r\n|\r|\n/).filter((line) => line && !line.trimStart().startsWith('#'));

  const delimiter = detectDialect(lines);

  // `counted` is false for a reading inferred from a line (the unquoted form),
  // so an inference never inflates the "reused" signal on a password that was
  // written down once.
  const add = (password, label, counted = true) => {
    if (!password || password.length > 256) return false;
    const existing = map.get(password);
    if (existing) {
      if (counted) existing.occurrences += 1;
      if (label && existing.labels.length < 4 && !existing.labels.includes(label)) {
        existing.labels.push(label);
      }
    } else {
      map.set(password, { password, labels: label ? [label] : [], occurrences: counted ? 1 : 0 });
    }
    return true;
  };

  for (const line of lines) {
    let password = line;
    let label = '';

    if (delimiter) {
      const parts = splitDelimited(line, delimiter);
      if (isHeaderRow(parts)) continue;
      if (parts.length >= 2 && parts[parts.length - 1]) {
        password = parts[parts.length - 1];
        label = parts
          .slice(0, -1)
          .map((part) => part.trim())
          .filter(Boolean)
          .join(' · ');
      }
    }

    if (!add(password, label)) {
      skipped += 1;
      continue;
    }

    const unwrapped = stripQuotes(password);
    if (unwrapped !== password) add(unwrapped, label ? `${label} · unquoted` : 'unquoted', false);
  }

  const all = Array.from(map.values());
  return {
    entries: all.slice(0, MAX_PASSWORDS),
    skipped,
    truncated: all.length > MAX_PASSWORDS,
    dropped: Math.max(0, all.length - MAX_PASSWORDS),
    unquoted: all.filter((entry) => entry.labels.some((label) => label.endsWith('unquoted'))).length,
  };
}

/* ==========================================================================
   SHA-1 in the browser
   ========================================================================== */
async function sha1Hex(text) {
  const digest = await crypto.subtle.digest('SHA-1', encoder.encode(text));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

/* ==========================================================================
   Pwned Passwords range lookup (k-anonymity)
   ========================================================================== */
async function getRange(prefix, signal) {
  if (rangeCache.has(prefix)) return rangeCache.get(prefix);

  let lastError = new Error('Request failed');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(`${RANGE_ENDPOINT}${prefix}`, {
        headers: { 'Add-Padding': 'true' },
        signal,
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });

      if (response.status === 429 || response.status >= 500) {
        throw new Error(`Pwned Passwords answered ${response.status}`);
      }
      if (!response.ok) {
        throw new Error(`Pwned Passwords answered ${response.status}`);
      }

      const body = await response.text();
      const suffixes = new Map();
      for (const line of body.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const separator = trimmed.indexOf(':');
        if (separator < 0) continue;
        const suffix = trimmed.slice(0, separator).toUpperCase();
        const count = Number.parseInt(trimmed.slice(separator + 1), 10);
        if (suffix) suffixes.set(suffix, Number.isFinite(count) ? count : 0);
      }

      rangeCache.set(prefix, suffixes);
      return suffixes;
    } catch (error) {
      if (signal && signal.aborted) throw error;
      lastError = error;
      if (attempt < 2) await sleep(500 * (attempt + 1));
    }
  }

  throw lastError;
}

/* ==========================================================================
   Scoring
   ========================================================================== */
function estimateStrength(password) {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (password.length >= 16) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  if (/[0-9]/.test(password) && /[A-Za-z]/.test(password)) score += 1;

  if (password.length < 8) score = Math.min(score, 1);
  if (COMMON_PASSWORDS.has(password.toLowerCase())) score = 0;
  if (/^(.)\1+$/.test(password)) score = 0;

  score = Math.max(0, Math.min(4, score));

  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/[0-9]/.test(password)) pool += 10;
  if (/[^A-Za-z0-9]/.test(password)) pool += 33;
  const entropy = password.length && pool ? Math.round(password.length * Math.log2(pool)) : 0;

  return {
    score,
    entropy,
    level: score <= 1 ? 'weak' : score <= 2 ? 'fair' : 'strong',
  };
}

function buildResult(entry, hash) {
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);
  const range = rangeCache.get(prefix);
  const count = range ? range.get(suffix) ?? 0 : null;
  const common = COMMON_PASSWORDS.has(entry.password.toLowerCase());
  const strength = estimateStrength(entry.password);
  const reused = entry.occurrences > 1;

  let risk = 'clear';
  if (count === null) risk = 'unknown';
  else if (count >= 50 || (common && count > 0)) risk = 'critical';
  else if (count > 0 || common) risk = 'exposed';
  else if (reused) risk = 'reused';
  else if (strength.level === 'weak') risk = 'weak';

  return {
    id: 0,
    password: entry.password,
    labels: entry.labels,
    labelText: entry.labels.join(' · '),
    occurrences: entry.occurrences,
    count,
    common,
    reused,
    strength,
    risk,
  };
}

function compareResults(a, b) {
  const riskDelta = (RISK_ORDER[a.risk] ?? 9) - (RISK_ORDER[b.risk] ?? 9);
  if (riskDelta !== 0) return riskDelta;
  const countDelta = (b.count ?? -1) - (a.count ?? -1);
  if (countDelta !== 0) return countDelta;
  return a.labelText.localeCompare(b.labelText);
}

/* ==========================================================================
   Rendering
   ========================================================================== */
function renderPhase() {
  el['input-state'].hidden = state.phase !== 'input';
  el['scanning-state'].hidden = state.phase !== 'scanning';
  el['results-state'].hidden = state.phase !== 'results';

  // The input panel's alert disappears with the panel, so repeat any cap or
  // skip notice beside the results — otherwise the list silently shrinks.
  const note = el['results-note'];
  if (note) {
    note.textContent = state.note || '';
    note.hidden = !state.note;
  }
}

function renderProgress() {
  const { stage, done, total } = state.progress;
  const percent = total ? Math.round((done / total) * 100) : 0;
  el['progress-fill'].style.width = `${percent}%`;
  el['progress-pct'].textContent = `${percent}%`;

  if (stage === 'hash') {
    el['progress-label'].textContent = `Hashing locally · ${fmt(done)} of ${fmt(total)}`;
    el['progress-note'].textContent =
      'Your passwords are hashed with SHA-1 inside this tab. Nothing has been sent yet.';
  } else {
    el['progress-label'].textContent = `Checking hash prefixes · ${fmt(done)} of ${fmt(total)}`;
    el['progress-note'].textContent =
      'Only the first 5 characters of each SHA-1 hash are requested from the Pwned Passwords API.';
  }
}

function scheduleProgress() {
  // Direct paint: the DOM work is tiny, and requestAnimationFrame is throttled
  // to nothing in background tabs, which used to freeze the bar mid-scan.
  renderProgress();
}

function renderGauge(breached, total) {
  const percent = total ? Math.round((breached / total) * 100) : 0;
  const circumference = 2 * Math.PI * 52;
  const arc = el['gauge-arc'];
  arc.style.strokeDasharray = String(circumference);
  arc.style.strokeDashoffset = String(circumference * (1 - percent / 100));
  el['gauge-value'].textContent = `${percent}%`;
  const wrap = el['gauge-wrap'];
  wrap.classList.toggle('is-danger', percent >= 25);
  wrap.classList.toggle('is-warn', percent > 0 && percent < 25);
  wrap.setAttribute('role', 'img');
  wrap.setAttribute(
    'aria-label',
    `${percent}% of the passwords in this list appear in known breaches`
  );
}

function paintStat(node, value, tone) {
  const cell = node.closest('.stat');
  if (!cell) return;
  cell.classList.toggle(`stat--${tone}`, value > 0);
  cell.classList.toggle('stat--ok', value === 0);
}

function maskPassword(password, revealed) {
  if (revealed) return password;
  return '•'.repeat(Math.min(Math.max(password.length, 6), 28));
}

function makeBadge(text, variant) {
  const span = document.createElement('span');
  span.className = `badge badge--${variant}`;
  span.textContent = text;
  return span;
}

function renderRow(result) {
  const tr = document.createElement('tr');
  tr.className = `row row--${result.risk}`;
  tr.dataset.row = String(result.id);

  /* --- password --- */
  const tdPassword = document.createElement('td');
  tdPassword.dataset.label = 'Password';

  const pw = document.createElement('div');
  pw.className = 'pw';

  const revealed = state.revealed.has(result.id);

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'icon-btn';
  toggle.dataset.reveal = String(result.id);
  toggle.setAttribute('aria-pressed', revealed ? 'true' : 'false');
  toggle.setAttribute('aria-label', revealed ? 'Hide password' : 'Reveal password');
  toggle.title = revealed ? 'Hide password' : 'Reveal password';
  toggle.innerHTML = revealed ? EYE_OFF : EYE;

  const value = document.createElement('span');
  value.className = revealed ? 'pw__value is-revealed' : 'pw__value';
  value.textContent = maskPassword(result.password, revealed);

  const length = document.createElement('span');
  length.className = 'pw__len';
  length.textContent = String(result.password.length);

  pw.append(toggle, value, length);
  tdPassword.appendChild(pw);

  if (result.labelText) {
    const labels = document.createElement('div');
    labels.className = 'labels';
    labels.textContent = result.labelText;
    labels.title = result.labelText;
    tdPassword.appendChild(labels);
  }

  /* --- signals --- */
  const tdSignals = document.createElement('td');
  tdSignals.dataset.label = 'Signals';
  const badges = document.createElement('div');
  badges.className = 'badges';

  if (result.count === null) {
    badges.appendChild(makeBadge('not checked', 'warn'));
  } else if (result.count > 0) {
    badges.appendChild(makeBadge(result.count >= 50 ? 'widely leaked' : 'leaked', 'danger'));
  } else {
    badges.appendChild(makeBadge('not in breaches', 'ok'));
  }
  if (result.common) badges.appendChild(makeBadge('common', 'warn'));
  if (result.reused) badges.appendChild(makeBadge(`reused ×${result.occurrences}`, 'warn'));
  if (result.strength.level === 'weak') badges.appendChild(makeBadge('weak', 'muted'));
  if (
    result.count === 0 &&
    !result.common &&
    !result.reused &&
    result.strength.level !== 'weak'
  ) {
    badges.appendChild(makeBadge('no flags', 'muted'));
  }

  tdSignals.appendChild(badges);

  /* --- breach count --- */
  const tdCount = document.createElement('td');
  tdCount.dataset.label = 'Breaches';
  const count = document.createElement('span');
  if (result.count === null) {
    count.className = 'count count--warn';
    count.textContent = '—';
    count.title = 'This prefix could not be checked';
  } else {
    count.className =
      result.count > 0
        ? `count ${result.count >= 50 ? 'count--danger' : 'count--warn'}`
        : 'count count--zero';
    count.textContent = result.count > 0 ? fmt(result.count) : '0';
  }
  tdCount.appendChild(count);

  /* --- strength --- */
  const tdStrength = document.createElement('td');
  tdStrength.dataset.label = 'Strength';
  const strength = document.createElement('div');
  strength.className = `strength strength--${result.strength.level}`;

  const bars = document.createElement('div');
  bars.className = 'bars';
  for (let i = 0; i < 4; i += 1) {
    const bar = document.createElement('i');
    if (i < Math.max(1, result.strength.score)) bar.className = 'on';
    bars.appendChild(bar);
  }

  const strengthLabel = document.createElement('span');
  strengthLabel.className = 'strength__label';
  strengthLabel.textContent = result.strength.level;

  strength.append(bars, strengthLabel);
  tdStrength.appendChild(strength);

  tr.append(tdPassword, tdSignals, tdCount, tdStrength);
  return tr;
}

function visibleResults() {
  const query = state.query.trim().toLowerCase();
  const filter = FILTERS.find((entry) => entry.id === state.filter) ?? FILTERS[0];

  return state.results
    .filter((result) => filter.test(result))
    .filter((result) => {
      if (!query) return true;
      if (result.labelText.toLowerCase().includes(query)) return true;
      if (result.common && 'common'.includes(query)) return true;
      if (result.reused && 'reused'.includes(query)) return true;
      return false;
    })
    .sort(compareResults);
}

function renderChips() {
  const container = el['filter-chips'];
  container.replaceChildren();

  for (const filter of FILTERS) {
    const count = state.results.filter((result) => filter.test(result)).length;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = filter.id === state.filter ? 'chip is-active' : 'chip';
    button.dataset.filter = filter.id;
    button.setAttribute('aria-pressed', filter.id === state.filter ? 'true' : 'false');

    const label = document.createElement('span');
    label.textContent = filter.label;

    const badge = document.createElement('span');
    badge.className = 'chip__count';
    badge.textContent = String(count);

    button.append(label, badge);
    container.appendChild(button);
  }
}

function renderTable() {
  const list = visibleResults();
  const fragment = document.createDocumentFragment();
  for (const result of list) fragment.appendChild(renderRow(result));
  el['results-body'].replaceChildren(fragment);

  el['results-empty'].hidden = list.length > 0;
  el['table-count'].textContent = `Showing ${fmt(list.length)} of ${fmt(state.results.length)} ${plural(
    state.results.length,
    'password',
    'passwords'
  )}`;
}

function renderResults() {
  const total = state.results.length;
  const breached = state.results.filter((result) => result.count > 0).length;
  const commonOnly = state.results.filter(
    (result) => result.count === 0 && result.common
  ).length;
  const reused = state.results.filter((result) => result.reused).length;
  const weak = state.results.filter((result) => result.strength.level === 'weak').length;
  const failed = state.results.filter((result) => result.count === null).length;
  const flagged = state.results.filter(
    (result) => result.count > 0 || result.common || result.count === null
  ).length;

  renderGauge(breached, total);

  el['stat-scanned'].textContent = fmt(total);
  el['stat-breached'].textContent = fmt(breached);
  el['stat-reused'].textContent = fmt(reused);
  el['stat-weak'].textContent = fmt(weak);

  paintStat(el['stat-breached'], breached, 'danger');
  paintStat(el['stat-reused'], reused, 'warn');
  paintStat(el['stat-weak'], weak, 'warn');

  let headline;
  if (flagged === 0) {
    headline = 'None of these passwords appear in known breaches.';
  } else if (failed === total) {
    headline = `None of the ${fmt(total)} passwords could be checked.`;
  } else {
    headline = `${fmt(flagged)} of ${fmt(total)} ${plural(
      total,
      'password appears',
      'passwords appear'
    )} in known breaches.`;
  }

  const notes = [];
  notes.push(`${fmt(total)} checked in ${(state.duration / 1000).toFixed(1)}s`);
  if (reused > 0) notes.push(`${fmt(reused)} reused across entries`);
  if (weak > 0) notes.push(`${fmt(weak)} too weak`);
  if (commonOnly > 0) notes.push(`${fmt(commonOnly)} on the common-password list`);
  if (failed > 0) notes.push(`${fmt(failed)} could not be checked`);
  if (failed === 0) notes.push('only 5-character hash prefixes were requested');

  el['verdict'].textContent = headline;
  el['verdict-sub'].textContent = notes.join(' · ');

  if (failed > 0) {
    el['api-banner-text'].textContent =
      'The Pwned Passwords API did not answer for every prefix. Those rows are marked “not checked” — they are not cleared. Retry when the connection recovers.';
    el['api-banner'].hidden = false;
  } else {
    el['api-banner'].hidden = true;
  }

  renderChips();
  renderTable();
}

/* ==========================================================================
   Scan
   ========================================================================== */
async function runScan() {
  if (!state.entries.length) return;
  preconnectForScan();

  if (!window.crypto || !window.crypto.subtle) {
    showError(
      'This page needs the Web Crypto API to hash passwords locally. Open it over https:// or on localhost.'
    );
    return;
  }

  showError('');
  state.phase = 'scanning';
  state.revealed.clear();
  state.progress = { stage: 'hash', done: 0, total: state.entries.length };
  renderPhase();
  renderProgress();

  const controller = new AbortController();
  state.abort = controller;
  const started = performance.now();

  try {
    const hashed = [];
    for (let index = 0; index < state.entries.length; index += 1) {
      if (controller.signal.aborted) return;
      const entry = state.entries[index];
      hashed.push({ entry, hash: await sha1Hex(entry.password) });
      if (index % 25 === 0) {
        state.progress.done = index + 1;
        scheduleProgress();
        await tick();
      }
    }

    if (controller.signal.aborted) return;

    state.progress = { stage: 'hash', done: hashed.length, total: hashed.length };
    renderProgress();

    const prefixes = Array.from(new Set(hashed.map((item) => item.hash.slice(0, 5))));
    state.progress = { stage: 'check', done: 0, total: prefixes.length };
    renderProgress();

    let cursor = 0;
    const workers = Array.from({ length: Math.min(CONCURRENCY, prefixes.length) }, () =>
      (async () => {
        while (true) {
          if (controller.signal.aborted) return;
          const index = cursor;
          cursor += 1;
          if (index >= prefixes.length) return;
          try {
            await getRange(prefixes[index], controller.signal);
          } catch {
            /* recorded as a null count below */
          }
          state.progress.done += 1;
          scheduleProgress();
        }
      })()
    );

    await Promise.all(workers);

    if (controller.signal.aborted) return;

    state.results = hashed.map(({ entry, hash }) => buildResult(entry, hash));
    state.results.forEach((result, index) => {
      result.id = index;
    });
    state.duration = performance.now() - started;
    state.phase = 'results';
    renderPhase();
    renderResults();

    // The scan button lives in the panel that just disappeared, so without this
    // focus falls back to <body> and a keyboard user loses their place entirely.
    el['verdict'].focus();
  } catch (error) {
    if (error && error.name === 'AbortError') return;
    state.phase = 'input';
    renderPhase();
    showError('Something went wrong while checking. Nothing was uploaded — try again.');
  } finally {
    state.abort = null;
  }
}

/* ==========================================================================
   UI state transitions
   ========================================================================== */
/** Notices that must stay visible after the input panel goes away. */
function showResultsNote(message) {
  const note = el['results-note'];
  if (!note) return;
  note.textContent = message;
  note.hidden = !message;
}

function showError(message, tone) {
  const node = el['input-error'];
  node.textContent = message || '';
  node.classList.toggle('alert--info', tone === 'info');
  node.hidden = !message;
}

function resetAll() {
  state.phase = 'input';
  state.entries = [];
  state.results = [];
  state.revealed.clear();
  state.filter = 'all';
  state.query = '';
  state.skipped = 0;
  state.truncated = false;
  state.note = '';

  el['paste-area'].value = '';
  el['paste-count'].textContent = '0 lines';
  el['file-input'].value = '';
  el['search-input'].value = '';

  showError('');
  renderPhase();
}

async function startFromText(text) {
  const parsed = parsePasswords(text);

  if (!parsed.entries.length) {
    showError(
      'No passwords found. Put one password per line, or use a CSV where the last column is the password.'
    );
    return;
  }

  // Both notes can apply at once — an export with a few bad lines and more
  // than MAX_PASSWORDS rows used to hide the cap behind the skip message.
  const notes = [];
  if (parsed.skipped > 0) {
    notes.push(
      `${fmt(parsed.skipped)} ${plural(parsed.skipped, 'line was', 'lines were')} skipped (blank, a comment, or longer than 256 characters).`
    );
  }
  if (parsed.truncated) {
    notes.push(
      `This list was capped at ${fmt(MAX_PASSWORDS)} passwords, so ${fmt(parsed.dropped)} ${plural(parsed.dropped, 'entry was', 'entries were')} not checked. Split larger lists into a few scans.`
    );
  }
  if (parsed.unquoted > 0) {
    notes.push(
      `${fmt(parsed.unquoted)} ${plural(parsed.unquoted, 'row is', 'rows are')} the unquoted reading of a padded or quoted line, checked as well so a wrapped export cannot hide a breach. These rows count toward the ${fmt(MAX_PASSWORDS)}-password cap.`
    );
  }
  state.note = notes.join(' ');
  showError(state.note, 'info');

  state.entries = parsed.entries;
  state.skipped = parsed.skipped;
  state.truncated = parsed.truncated;
  await runScan();
}

async function handleFile(file) {
  if (!file) return;

  if (file.size > MAX_FILE_BYTES) {
    showError(
      `That file is ${(file.size / 1024 / 1024).toFixed(1)} MB. Keep password lists under 2 MB.`
    );
    return;
  }

  try {
    const text = await file.text();
    await startFromText(text);
  } catch {
    showError('Could not read that file. Try a plain .txt or .csv export.');
  }
}

/* ==========================================================================
   Export — redacted by design
   ========================================================================== */
function csvCell(value) {
  let text = String(value);
  // Labels come from a file the visitor chose: never let one start a formula
  // when the report is opened in Excel, Sheets or Numbers.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/* ==========================================================================
   Share card — an image of the aggregate result, never of a password
   ========================================================================== */
function shareCard() {
  const total = state.results.length;
  const breached = state.results.filter((result) => (result.count ?? 0) > 0).length;
  const percent = total ? Math.round((breached / total) * 100) : 0;
  const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#08090b';
  ctx.fillRect(0, 0, 1200, 630);

  // Blueprint grid, fading from the top-left like the site.
  for (let x = 0; x <= 1200; x += 60) {
    const alpha = Math.max(0.04, 0.4 * (1 - Math.hypot(x - 140, 0) / 1100));
    ctx.strokeStyle = `rgba(27,32,40,${alpha.toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, 630);
    ctx.stroke();
  }
  for (let y = 0; y <= 630; y += 60) {
    const alpha = Math.max(0.04, 0.4 * (1 - Math.hypot(0, y - 60) / 900));
    ctx.strokeStyle = `rgba(27,32,40,${alpha.toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(1200, y + 0.5);
    ctx.stroke();
  }

  const bloom = ctx.createRadialGradient(160, 40, 0, 160, 40, 620);
  bloom.addColorStop(0, 'rgba(182,242,74,0.13)');
  bloom.addColorStop(1, 'rgba(182,242,74,0)');
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, 1200, 630);

  // Frame and corner ticks.
  ctx.strokeStyle = '#22262e';
  ctx.lineWidth = 1;
  ctx.strokeRect(40.5, 40.5, 1119, 549);
  ctx.strokeStyle = '#b6f24a';
  const corner = (x, y, dx, dy) => {
    ctx.beginPath();
    ctx.moveTo(x, y + dy);
    ctx.lineTo(x, y);
    ctx.lineTo(x + dx, y);
    ctx.stroke();
  };
  corner(40.5, 40.5, 12, 12);
  corner(1159.5, 40.5, -12, 12);
  corner(40.5, 589.5, 12, -12);
  corner(1159.5, 589.5, -12, -12);

  // Brand mark.
  ctx.save();
  ctx.translate(96, 92);
  ctx.scale(0.78, 0.78);
  ctx.strokeStyle = '#b6f24a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(24, 4.5);
  ctx.lineTo(39.5, 10.6);
  ctx.lineTo(39.5, 23.3);
  ctx.bezierCurveTo(39.5, 33.6, 33.1, 40.9, 24, 43.5);
  ctx.bezierCurveTo(14.9, 40.9, 8.5, 33.6, 8.5, 23.3);
  ctx.lineTo(8.5, 10.6);
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#b6f24a';
  ctx.beginPath();
  ctx.arc(24, 19, 4.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#e7eaee';
  ctx.font = '600 20px ' + MONO;
  ctx.letterSpacing = '4px';
  ctx.textBaseline = 'middle';
  ctx.fillText('BREACHBEAM', 150, 118);
  ctx.letterSpacing = '0px';

  // Left column: the number is the whole point of the card.
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#b6f24a';
  ctx.font = '700 176px ' + SANS;
  ctx.letterSpacing = '-8px';
  ctx.fillText(`${percent}%`, 90, 318);
  ctx.letterSpacing = '0px';

  ctx.fillStyle = '#e7eaee';
  ctx.font = '600 28px ' + SANS;
  ctx.fillText('of this password list', 94, 372);
  ctx.fillText('appears in known breaches', 94, 408);

  ctx.fillStyle = '#8b94a2';
  ctx.font = '20px ' + SANS;
  ctx.fillText(`${fmt(breached)} of ${fmt(total)} ${plural(total, 'password', 'passwords')}`, 94, 452);

  // Right column: the same operation-summary panel the site uses.
  const px = 712;
  const py = 232;
  const pw = 392;
  const ph = 250;
  ctx.fillStyle = '#0d0f13';
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = '#22262e';
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, pw, ph);

  ctx.fillStyle = '#737c88';
  ctx.font = '12px ' + MONO;
  ctx.letterSpacing = '2.4px';
  ctx.fillText('// THIS LIST', px + 26, py + 38);
  ctx.letterSpacing = '0px';

  const seconds = state.duration ? state.duration / 1000 : null;
  const rows = [
    ['PASSWORDS', fmt(total), false],
    ['IN BREACH DATA', fmt(breached), true],
    ['CLEAN', fmt(total - breached), false],
    ['FIXED', 'ROTATE NOW', false],
  ];
  if (seconds !== null) {
    rows[3] = ['CHECKED IN', seconds < 0.1 ? '<0.1s' : `${seconds.toFixed(1)}s`, false];
  }

  rows.forEach(([label, value, accent], index) => {
    const y = py + 80 + index * 42;
    ctx.font = '14px ' + MONO;
    ctx.letterSpacing = '1px';
    ctx.fillStyle = '#737c88';
    ctx.fillText(label, px + 26, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = accent ? '#b6f24a' : '#e7eaee';
    ctx.fillText(value, px + pw - 26, y);
    ctx.textAlign = 'left';
    ctx.strokeStyle = '#191d23';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + 26, y + 13.5);
    ctx.lineTo(px + pw - 26, y + 13.5);
    ctx.stroke();
  });
  ctx.letterSpacing = '0px';

  // Chips.
  let chipX = 94;
  ctx.font = '600 14px ' + MONO;
  ctx.letterSpacing = '1.6px';
  for (const [label, accent] of [['HASHED LOCALLY', true], ['NOTHING UPLOADED', false]]) {
    const width = ctx.measureText(label).width + 30;
    ctx.strokeStyle = accent ? 'rgba(182,242,74,0.4)' : '#333a45';
    ctx.lineWidth = 1;
    ctx.strokeRect(chipX + 0.5, 528.5, width, 34);
    ctx.fillStyle = accent ? '#b6f24a' : '#c3c9d2';
    ctx.fillText(label, chipX + 15, 551);
    chipX += width + 12;
  }
  ctx.letterSpacing = '0px';

  ctx.font = '15px ' + MONO;
  ctx.fillStyle = '#737c88';
  ctx.textAlign = 'right';
  ctx.letterSpacing = '2px';
  ctx.fillText('BREACHBEAM.COM', 1104, 552);
  ctx.textAlign = 'left';
  ctx.letterSpacing = '0px';

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

async function shareResult() {
  const total = state.results.length;
  if (!total) return;
  const breached = state.results.filter((result) => (result.count ?? 0) > 0).length;

  let blob = null;
  try {
    blob = await shareCard();
  } catch {
    blob = null;
  }
  if (!blob) {
    showResultsNote('Could not build the image — this browser blocked canvas export.');
    return;
  }

  const file = new File([blob], 'breachbeam-result.png', { type: 'image/png' });
  const text = `${breached} of ${total} passwords in my list appear in known breach data.`;

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      // Some environments expose share() without ever settling it (headless
      // browsers, unsupported platforms), which used to swallow the click and
      // show nothing at all. Give it a window, then fall back to a download.
      const outcome = await Promise.race([
        navigator.share({ files: [file], title: 'Breachbeam result', text }).then(() => 'shared'),
        sleep(4000).then(() => 'timeout'),
      ]);
      if (outcome === 'shared') return;
    } catch (error) {
      // A cancelled share sheet is not a failure worth reporting.
      if (error && error.name === 'AbortError') return;
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'breachbeam-result.png';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  showResultsNote('Result card saved. It contains the counts only — never a password.');
}

function downloadReport() {
  const header = [
    'label',
    'length',
    'in_breach',
    'breach_count',
    'common_password',
    'times_used',
    'strength',
    'status',
  ];

  const rows = [...state.results].sort(compareResults).map((result) => [
    result.labelText || '(unlabelled)',
    result.password.length,
    result.count === null ? 'unknown' : result.count > 0 ? 'yes' : 'no',
    result.count === null ? '' : result.count,
    result.common ? 'yes' : 'no',
    result.occurrences,
    result.strength.level,
    result.count === null ? 'not checked' : result.risk,
  ]);

  const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);

  link.href = url;
  link.download = `breachbeam-report-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ==========================================================================
   Wiring
   ========================================================================== */
function cacheElements() {
  const ids = [
    'input-state',
    'scanning-state',
    'results-state',
    'dropzone',
    'file-input',
    'paste-area',
    'paste-count',
    'paste-scan',
    'sample-btn',
    'input-error',
    'progress-label',
    'progress-pct',
    'progress-fill',
    'progress-note',
    'cancel-scan',
    'gauge-wrap',
    'gauge-arc',
    'gauge-value',
    'verdict',
    'verdict-sub',
    'stat-scanned',
    'stat-breached',
    'stat-reused',
    'stat-weak',
    'api-banner',
    'api-banner-text',
    'retry-scan',
    'filter-chips',
    'search-input',
    'results-body',
    'results-empty',
    'table-count',
    'results-note',
    'export-btn',
    'share-btn',
    'reset-btn',
  ];
  for (const id of ids) el[id] = document.getElementById(id);
}

function activateTab(name) {
  document.querySelectorAll('[data-tab]').forEach((button) => {
    const active = button.dataset.tab === name;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    button.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('[data-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.panel !== name;
  });
}

function wireTabs() {
  const tabs = Array.from(document.querySelectorAll('[data-tab]'));

  tabs.forEach((button, index) => {
    button.addEventListener('click', () => activateTab(button.dataset.tab));
    button.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      next.focus();
      activateTab(next.dataset.tab);
    });
  });
}

function wireDropzone() {
  const dropzone = el['dropzone'];
  const input = el['file-input'];

  dropzone.addEventListener('click', () => input.click());
  dropzone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      input.click();
    }
  });

  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (file) handleFile(file);
  });

  ['dragenter', 'dragover'].forEach((type) => {
    dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      dropzone.classList.add('is-dragging');
    });
  });

  ['dragleave', 'dragend'].forEach((type) => {
    dropzone.addEventListener(type, () => dropzone.classList.remove('is-dragging'));
  });

  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    dropzone.classList.remove('is-dragging');
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  window.addEventListener('dragover', (event) => {
    if (event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files')) {
      event.preventDefault();
    }
  });

  window.addEventListener('drop', (event) => {
    if (event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files')) {
      event.preventDefault();
    }
  });
}

function wirePaste() {
  const area = el['paste-area'];

  area.addEventListener('input', () => {
    const lines = area.value.split(/\r?\n/).filter((line) => line.trim()).length;
    el['paste-count'].textContent = `${fmt(lines)} ${plural(lines, 'line', 'lines')}`;
  });

  area.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      startFromText(area.value);
    }
  });

  el['paste-scan'].addEventListener('click', () => startFromText(area.value));
}

function wireResults() {
  el['results-body'].addEventListener('click', (event) => {
    const button = event.target.closest('[data-reveal]');
    if (!button) return;

    const id = Number(button.dataset.reveal);
    if (state.revealed.has(id)) state.revealed.delete(id);
    else state.revealed.add(id);

    const row = button.closest('tr');
    const result = state.results[id];
    if (!row || !result) return;

    const revealed = state.revealed.has(id);
    const value = row.querySelector('.pw__value');
    if (value) {
      value.textContent = maskPassword(result.password, revealed);
      value.classList.toggle('is-revealed', revealed);
    }
    button.setAttribute('aria-pressed', revealed ? 'true' : 'false');
    button.setAttribute('aria-label', revealed ? 'Hide password' : 'Reveal password');
    button.title = revealed ? 'Hide password' : 'Reveal password';
    button.innerHTML = revealed ? EYE_OFF : EYE;
  });

  el['filter-chips'].addEventListener('click', (event) => {
    const chip = event.target.closest('[data-filter]');
    if (!chip) return;
    state.filter = chip.dataset.filter;
    renderChips();
    renderTable();
  });

  el['search-input'].addEventListener('input', () => {
    state.query = el['search-input'].value;
    renderTable();
  });

  el['export-btn'].addEventListener('click', downloadReport);
  el['share-btn'].addEventListener('click', shareResult);

  el['reset-btn'].addEventListener('click', () => {
    resetAll();
    document.getElementById('scan').scrollIntoView({ behavior: 'smooth', block: 'start' });
    // The button that was pressed is now inside a hidden panel. Focus the
    // section heading rather than the paste box: the box may still be inside an
    // inactive tab, where focus() silently does nothing and the user is left on
    // <body> with no idea where they are.
    const title = document.getElementById('scanner-title');
    if (title) title.focus({ preventScroll: true });
  });

  el['retry-scan'].addEventListener('click', () => {
    if (state.phase === 'scanning' || !state.entries.length) return;
    rangeCache.clear();
    runScan();
  });

  el['cancel-scan'].addEventListener('click', () => {
    if (state.abort) state.abort.abort();
    state.abort = null;
    state.phase = 'input';
    renderPhase();
    showError('Scan cancelled. Nothing was kept.', 'info');
  });

  el['sample-btn'].addEventListener('click', () => startFromText(SAMPLE));
}

function init() {
  cacheElements();
  wireTabs();
  wireDropzone();
  wirePaste();
  wireResults();

  const scanner = document.getElementById('scan');
  if (scanner) {
    scanner.addEventListener('pointerdown', preconnectForScan, { once: true, passive: true });
    scanner.addEventListener('focusin', preconnectForScan, { once: true });
  }

  if (!window.crypto || !window.crypto.subtle) {
    showError(
      'This browser cannot hash passwords locally on this connection. Open Breachbeam over https:// or from localhost.'
    );
    el['paste-scan'].disabled = true;
    el['sample-btn'].disabled = true;
    el['dropzone'].setAttribute('aria-disabled', 'true');
  }

  renderPhase();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
