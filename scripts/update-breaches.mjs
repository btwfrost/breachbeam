#!/usr/bin/env node
/**
 * Refresh data/breaches.json from the Have I Been Pwned breach catalogue.
 *
 * Run by .github/workflows/breaches.yml every morning, and safe to run by hand.
 * It never invents an entry: everything it adds came from HIBP, and everything
 * it keeps is either a curated summary already in the file or HIBP's own
 * description of the breach.
 *
 * Two ways to reach the catalogue, in order:
 *
 *   1. HIBP_API_KEY in the environment (a repository secret, if one is set) —
 *      fetches from HIBP directly.
 *   2. GET https://breachbeam.com/api/breaches — the Pages Function that holds
 *      the key, so the repository needs no secret at all. This is the default.
 *
 * The published set is bounded on purpose: the 60 largest breaches plus
 * anything already in the file. Hundreds of thin, templated pages would be
 * worse for a reader than a directory that stays legible.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILE = join(ROOT, 'data', 'breaches.json');
const INDEX_FILE = join(ROOT, 'data', 'index.json');
const MAX_ENTRIES = 60;
const MIN_ACCOUNTS = 1_000_000;

const slugify = (value) =>
  String(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–' };

/** HIBP descriptions are HTML; the pages are plain prose. */
const stripHtml = (html) =>
  String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code) => {
      if (code[0] === '#') {
        const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(point) ? String.fromCodePoint(point) : match;
      }
      return ENTITIES[code.toLowerCase()] ?? match;
    })
    .replace(/\s+/g, ' ')
    .trim();

async function fromHibpDirect() {
  const key = process.env.HIBP_API_KEY;
  if (!key) return null;
  const response = await fetch('https://haveibeenpwned.com/api/v3/breaches', {
    headers: { 'hibp-api-key': key, 'user-agent': 'Breachbeam breach directory', accept: 'application/json' },
  });
  if (!response.ok) {
    console.log(`::warning::HIBP answered ${response.status} for the catalogue; falling back to the site endpoint.`);
    return null;
  }
  return response.json();
}

async function fromSite() {
  const base = (process.env.BREACHBEAM_URL || 'https://breachbeam.com').replace(/\/+$/, '');
  let response;
  try {
    response = await fetch(`${base}/api/breaches`, { headers: { accept: 'application/json' } });
  } catch (error) {
    console.log(`::warning::could not reach ${base}/api/breaches (${error.message}).`);
    return null;
  }
  if (response.status === 503) {
    console.log('::warning::the catalogue endpoint says it is not configured (no HIBP key on the deployment yet).');
    return null;
  }
  if (!response.ok) {
    console.log(`::warning::${base}/api/breaches answered ${response.status}.`);
    return null;
  }
  const payload = await response.json();
  return Array.isArray(payload) ? payload : payload.breaches;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const round = (count) => {
  if (count >= 1e9) return `${(count / 1e9).toFixed(1).replace(/\.0$/, '')} billion`;
  if (count >= 1e6) return `${(count / 1e6).toFixed(1).replace(/\.0$/, '')} million`;
  return `${Math.round(count / 1e3)} thousand`;
};

const sentenceList = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/**
 * What kind of incident this is.
 *
 * HIBP marks stealer logs explicitly. Combolists are not a breach of anything at
 * all — they are collections of credentials from earlier breaches — and saying
 * otherwise is simply wrong, so the name is used to catch the obvious ones.
 */
const kindOf = (record, name) => {
  if (record.IsStealerLog === true) return 'stealer';
  if (/combo|combolist|separate data breaches/i.test(name)) return 'combo';
  return 'breach';
};

/**
 * Our own summary, from the facts.
 *
 * HIBP ships a written description with every record, and republishing those
 * wholesale would be copying someone else's prose — so only the facts travel:
 * the date, the scale and what was exposed, in a sentence this site wrote.
 *
 * A stealer log is not a company being breached, and a combolist is not either.
 * Both used to get the same "suffered a data breach" sentence, which read fine
 * and was false; the wording below depends on what the record actually is.
 */
const summarise = (name, date, accounts, dataClasses, verified, kind) => {
  const [year, month] = date.split('-');
  const when = `${MONTHS[Number(month) - 1]} ${year}`;
  const exposed = dataClasses.length
    ? `, including ${sentenceList(dataClasses.slice(0, 4).map((item) => item.toLowerCase()))}`
    : '';
  const unverified =
    verified === false
      ? ' Have I Been Pwned lists it as unverified: the data is real, but its origin could not be established beyond reasonable doubt.'
      : '';

  if (kind === 'stealer') {
    // "June 2026 Stealer Logs" already carries the date; naming it twice reads badly.
    const lead = name.includes(String(year)) ? name : `${name}, published in ${when},`;
    return `${lead} is a collection of credentials lifted from infected devices by infostealer malware: about ${round(
      accounts
    )} account${accounts === 1 ? '' : 's'}${exposed}. It is not a breach of one company — a single log holds logins for hundreds of different sites.${unverified}`;
  }

  if (kind === 'combo') {
    return `${name} is not a breach of one company: it is a compilation of credentials assembled from earlier breaches, circulating since ${when}, with about ${round(
      accounts
    )} entries${exposed}. Every pair in it was already exposed somewhere else.${unverified}`;
  }

  return `In ${when}, ${name} suffered a data breach that exposed about ${round(accounts)} accounts${exposed}.${unverified}`;
};

/** HIBP record → the shape this site publishes. */
function toEntry(record) {
  const name = String(record.Title || record.Name || '').trim();
  if (!name) return null;
  const date = String(record.BreachDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}/.test(date)) return null;
  const accounts = Number(record.PwnCount) || 0;
  const verified = record.IsVerified !== false;
  const dataClasses = Array.isArray(record.DataClasses) ? record.DataClasses.filter(Boolean) : [];
  const added = String(record.AddedDate || '').slice(0, 10);
  const kind = kindOf(record, name);
  return {
    name,
    slug: slugify(record.Name || name),
    hibp: String(record.Name || name).replace(/[^A-Za-z0-9]/g, ''),
    domain: String(record.Domain || ''),
    date,
    // When the record appeared in the catalogue, which is not when the breach
    // happened: a 2013 breach can be added in 2026, and the feed has to say so.
    ...(/^\d{4}-\d{2}-\d{2}$/.test(added) ? { added } : {}),
    kind,
    accounts,
    verified,
    dataClasses,
    summary: summarise(name, date, accounts, dataClasses, verified, kind),
  };
}

/** Records that are fit to be counted at all: real, public and dated. */
const countable = (record) =>
  record &&
  !record.IsSensitive &&
  !record.IsFabricated &&
  !record.IsRetired &&
  !record.IsSpamList &&
  !record.IsMalware &&
  /^\d{4}-\d{2}/.test(String(record.BreachDate || '')) &&
  Number(record.PwnCount) > 0;

/**
 * Aggregate statistics over the whole catalogue — numbers only, no records.
 *
 * The directory publishes 60-odd breaches because that is what a reader can
 * use; the Index answers "what does the whole catalogue add up to", which is a
 * question nobody else answers from this data. Only derived figures travel, so
 * this is not a redistribution of HIBP's records.
 */
function buildIndex(catalogue) {
  const records = catalogue.filter(countable);
  const has = (record, dataClass) =>
    Array.isArray(record.DataClasses) && record.DataClasses.includes(dataClass);

  const counts = records.map((record) => Number(record.PwnCount)).sort((a, b) => a - b);
  const total = counts.reduce((sum, count) => sum + count, 0);
  const median = counts.length ? counts[Math.floor(counts.length / 2)] : 0;
  const largest = records.reduce(
    (best, record) => (Number(record.PwnCount) > Number(best.PwnCount || 0) ? record : best),
    records[0] || {}
  );

  const years = new Map();
  for (const record of records) {
    const year = String(record.BreachDate).slice(0, 4);
    const row = years.get(year) || { year, breaches: 0, accounts: 0, passwords: 0, stealerLogs: 0 };
    row.breaches += 1;
    row.accounts += Number(record.PwnCount);
    if (has(record, 'Passwords')) row.passwords += 1;
    if (record.IsStealerLog === true) row.stealerLogs += 1;
    years.set(year, row);
  }

  const classes = new Map();
  for (const record of records) {
    const unique = new Set(Array.isArray(record.DataClasses) ? record.DataClasses : []);
    for (const name of unique) classes.set(name, (classes.get(name) || 0) + 1);
  }

  return {
    generated: new Date().toISOString().slice(0, 10),
    source: 'Have I Been Pwned',
    records: records.length,
    accounts: total,
    median,
    largest: {
      name: String(largest.Title || largest.Name || ''),
      date: String(largest.BreachDate || '').slice(0, 10),
      accounts: Number(largest.PwnCount) || 0,
    },
    withPasswords: records.filter((record) => has(record, 'Passwords')).length,
    withEmail: records.filter((record) => has(record, 'Email addresses')).length,
    withCard: records.filter((record) => has(record, 'Partial credit card data')).length,
    withGovernmentId: records.filter((record) => has(record, 'Government issued IDs')).length,
    stealerLogs: records.filter((record) => record.IsStealerLog === true).length,
    years: [...years.values()].sort((a, b) => (a.year < b.year ? -1 : 1)),
    dataClasses: [...classes.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12),
  };
}

async function main() {
  const current = JSON.parse(await readFile(FILE, 'utf8'));
  const identity = (entry) => (entry.hibp || entry.slug).toLowerCase();

  // Identity is the HIBP name, and it survives slug changes. Entries marked
  // `curated` are the ones a human wrote: they keep their own slug and prose
  // even if an imported record collides with them.
  // Only entries a human actually wrote are kept outside the size cap. Reading
  // every existing entry into this map made the published set grow forever and
  // froze generated summaries as though someone had curated them.
  const curated = new Map();
  for (const breach of current.breaches || []) {
    if (breach.curated) curated.set(identity(breach), breach);
  }
  const previousById = new Map((current.breaches || []).map((breach) => [identity(breach), breach]));

  let catalogue = await fromHibpDirect();
  let source = 'HIBP API';
  if (!catalogue) {
    catalogue = await fromSite();
    source = 'breachbeam.com/api/breaches';
  }
  if (!Array.isArray(catalogue)) {
    console.log('No catalogue available. Leaving data/breaches.json untouched.');
    return;
  }

  const seen = new Set();
  const usable = catalogue
    .filter((record) => record && !record.IsSensitive && !record.IsFabricated && !record.IsRetired)
    .filter((record) => !record.IsSpamList && !record.IsMalware)
    .filter((record) => Number(record.PwnCount) >= MIN_ACCOUNTS)
    .map(toEntry)
    .filter(Boolean)
    .sort((a, b) => b.accounts - a.accounts)
    // HIBP names and our slugs do not always agree — "Collection1" slugs to
    // collection1 while the curated entry is collection-1 — so identity is the
    // HIBP name, not the URL.
    .filter((entry) => {
      const id = (entry.hibp || entry.slug).toLowerCase();
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });

  const keep = new Map();
  for (const entry of usable.slice(0, MAX_ENTRIES)) keep.set(identity(entry), entry);
  // Never drop an entry a human has written about, even if it fell out of the cap.
  // It still takes its facts from the catalogue, so a curated page keeps its
  // prose without silently losing the date it was added or what kind it is.
  const facts = new Map(usable.map((entry) => [identity(entry), entry]));
  for (const [id, entry] of curated) {
    if (keep.has(id)) continue;
    const fresh = facts.get(id);
    keep.set(
      id,
      fresh
        ? {
            ...fresh,
            slug: entry.slug || fresh.slug,
            summary: entry.summary || fresh.summary,
            verified: entry.verified === false ? false : fresh.verified,
            curated: true,
          }
        : entry
    );
  }

  let added = 0;
  let updated = 0;
  for (const [id, entry] of keep) {
    // Every previous entry, not just the curated ones: otherwise each run
    // reports the entire imported set as "new".
    const previous = previousById.get(id);
    if (!previous) {
      added += 1;
      continue;
    }
    // Curated prose and curated URLs win; the facts do not.
    const merged = { ...entry };
    if (previous.curated) {
      merged.slug = previous.slug || entry.slug;
      merged.summary = previous.summary || entry.summary;
      merged.verified = previous.verified === false ? false : entry.verified;
      merged.curated = true;
    }
    // Human-set fields the catalogue cannot supply. `kindOverride` exists
    // because a combolist's name often does not say so — Exploit.In is a
    // compilation, and HIBP has no flag for that.
    for (const field of ['related', 'kindOverride']) {
      if (previous[field] !== undefined) merged[field] = previous[field];
    }
    if (previous.kindOverride) merged.kind = previous.kindOverride;
    if (JSON.stringify(merged) !== JSON.stringify(previous)) updated += 1;
    keep.set(id, merged);
  }
  const removed = [...previousById.keys()].filter((id) => !keep.has(id)).length;

  const breaches = [...keep.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
  // If the facts did not move, keep the previous date. Stamping the clock made
  // every quiet day produce a commit, a deploy and a fresh sitemap lastmod.
  const equalityKey = (list) =>
    JSON.stringify([...(list || [])].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)));
  const unchanged = equalityKey(breaches) === equalityKey(current.breaches);
  const today = new Date().toISOString().slice(0, 10);
  const next = {
    updated: unchanged ? current.updated || today : today,
    source: current.source || 'Have I Been Pwned',
    note: current.note,
    breaches,
  };

  await writeFile(FILE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');

  const stats = buildIndex(catalogue);
  try {
    const previousStats = JSON.parse(await readFile(INDEX_FILE, 'utf8'));
    const withoutStamp = (value) => JSON.stringify({ ...value, generated: '' });
    if (withoutStamp(previousStats) === withoutStamp(stats)) stats.generated = previousStats.generated;
  } catch {
    /* first run: keep the new date */
  }
  await writeFile(INDEX_FILE, `${JSON.stringify(stats, null, 2)}\n`, 'utf8');
  console.log(
    `catalogue from ${source}: ${catalogue.length} records, ${breaches.length} published ` +
      `(+${added} new, ${updated} changed, ${removed} dropped)`
  );
}

await main();
