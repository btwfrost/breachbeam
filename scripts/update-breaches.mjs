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
 * Our own summary, from the facts.
 *
 * HIBP ships a written description with every record, and republishing those
 * wholesale would be copying someone else's prose — so only the facts travel:
 * the date, the scale and what was exposed, in a sentence this site wrote.
 */
const summarise = (name, date, accounts, dataClasses, verified) => {
  const [year, month] = date.split('-');
  const when = `${MONTHS[Number(month) - 1]} ${year}`;
  const exposed = dataClasses.length
    ? `, including ${sentenceList(dataClasses.slice(0, 4).map((item) => item.toLowerCase()))}`
    : '';
  return `In ${when}, ${name} suffered a data breach that exposed about ${round(accounts)} accounts${exposed}.${
    verified === false ? ' Have I Been Pwned lists it as unverified: the data is real, but its origin could not be established beyond reasonable doubt.' : ''
  }`;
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
  return {
    name,
    slug: slugify(record.Name || name),
    hibp: String(record.Name || name).replace(/[^A-Za-z0-9]/g, ''),
    domain: String(record.Domain || ''),
    date,
    accounts,
    verified,
    dataClasses,
    summary: summarise(name, date, accounts, dataClasses, verified),
  };
}

async function main() {
  const current = JSON.parse(await readFile(FILE, 'utf8'));
  const identity = (entry) => (entry.hibp || entry.slug).toLowerCase();

  // Identity is the HIBP name, and it survives slug changes. Entries marked
  // `curated` are the ones a human wrote: they keep their own slug and prose
  // even if an imported record collides with them.
  const curated = new Map();
  for (const breach of current.breaches || []) {
    const id = identity(breach);
    const existing = curated.get(id);
    if (!existing || (breach.curated && !existing.curated)) curated.set(id, breach);
  }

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
  for (const [id, entry] of curated) if (!keep.has(id)) keep.set(id, entry);

  let added = 0;
  let updated = 0;
  for (const [id, entry] of keep) {
    const previous = curated.get(id);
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
    if (JSON.stringify(merged) !== JSON.stringify(previous)) updated += 1;
    keep.set(id, merged);
  }
  const removed = [...curated.keys()].filter((id) => !keep.has(id)).length;

  const breaches = [...keep.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
  const next = {
    updated: new Date().toISOString().slice(0, 10),
    source: current.source || 'Have I Been Pwned',
    note: current.note,
    breaches,
  };

  await writeFile(FILE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  console.log(
    `catalogue from ${source}: ${catalogue.length} records, ${breaches.length} published ` +
      `(+${added} new, ${updated} changed, ${removed} dropped)`
  );
}

await main();
