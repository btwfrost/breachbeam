#!/usr/bin/env node
/**
 * Announce newly added breaches on Bluesky and Mastodon.
 *
 * Opt-in: with no credentials this prints what it would post and exits 0. The
 * workflow calls it after a refresh, so a freshly added breach reaches people
 * who follow the accounts rather than waiting for a search engine.
 *
 *   node scripts/social.mjs --dry-run
 *   node scripts/social.mjs --since 2026-11-01 --dry-run
 *
 * Credentials (any subset; each network is skipped when unset):
 *   BLUESKY_HANDLE, BLUESKY_APP_PASSWORD   (an app password, never the main one)
 *   MASTODON_INSTANCE (e.g. https://mastodon.social), MASTODON_TOKEN
 *
 * Posted slugs are recorded in data/social.json so a re-run, a retried job or a
 * second network cannot double-post.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DRY_RUN = process.argv.includes('--dry-run');
const SINCE_ARG = process.argv.indexOf('--since');
const SITE = 'https://breachbeam.com';

const since = SINCE_ARG > 0 && process.argv[SINCE_ARG + 1]
  ? new Date(`${process.argv[SINCE_ARG + 1]}T00:00:00Z`)
  : new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

const breachData = JSON.parse(await readFile(join(ROOT, 'data/breaches.json'), 'utf8'));
const breaches = breachData.breaches || breachData;

let posted = {};
try {
  posted = JSON.parse(await readFile(join(ROOT, 'data/social.json'), 'utf8'));
} catch {
  posted = {};
}

const humanCount = (n) => {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')} billion`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')} million`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
};

const text = (breach) => {
  const binary = /passwords/i.test((breach.dataClasses || []).join(' '));
  const what = binary ? 'passwords and other account data' : 'account data';
  return `${breach.name} is now in the Breachbeam directory: ${humanCount(breach.accounts)} accounts, ${what}. What was taken and what to do: ${SITE}/breaches/${breach.slug}`;
};

const candidates = breaches
  .filter((breach) => breach.slug && !posted[breach.slug])
  .filter((breach) => new Date(`${breach.added || breach.date}T00:00:00Z`) >= since)
  .sort((a, b) => ((a.added || a.date) < (b.added || b.date) ? 1 : -1));

if (!candidates.length) {
  console.log('social: nothing new to announce');
  process.exit(0);
}

const bluesky = {
  handle: process.env.BLUESKY_HANDLE || '',
  password: process.env.BLUESKY_APP_PASSWORD || '',
};
const mastodon = {
  instance: (process.env.MASTODON_INSTANCE || '').replace(/\/$/, ''),
  token: process.env.MASTODON_TOKEN || '',
};

const canPost = (bluesky.handle && bluesky.password) || (mastodon.instance && mastodon.token);
if (!canPost || DRY_RUN) {
  for (const breach of candidates) {
    console.log(`social: would post (${text(breach).length} chars) — ${text(breach)}`);
  }
  if (!canPost) console.log('social: no credentials configured, nothing sent');
  process.exit(0);
}

async function postToBluesky(message) {
  const session = await fetch('https://bsky.social/xrpc/com.atproto.server.createSession', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier: bluesky.handle, password: bluesky.password }),
  });
  if (!session.ok) throw new Error(`bluesky session ${session.status}`);
  const { did, accessJwt } = await session.json();

  const record = await fetch('https://bsky.social/xrpc/com.atproto.repo.createRecord', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessJwt}` },
    body: JSON.stringify({
      repo: did,
      collection: 'app.bsky.feed.post',
      record: { text: message, createdAt: new Date().toISOString(), langs: ['en'] },
    }),
  });
  if (!record.ok) throw new Error(`bluesky post ${record.status}`);
}

async function postToMastodon(message) {
  const response = await fetch(`${mastodon.instance}/api/v1/statuses`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${mastodon.token}` },
    body: JSON.stringify({ status: message, visibility: 'public' }),
  });
  if (!response.ok) throw new Error(`mastodon post ${response.status}`);
}

for (const breach of candidates) {
  const message = text(breach);
  try {
    if (bluesky.handle && bluesky.password) await postToBluesky(message);
    if (mastodon.instance && mastodon.token) await postToMastodon(message);
    posted[breach.slug] = new Date().toISOString();
    console.log(`social: posted ${breach.slug}`);
  } catch (error) {
    console.error(`social: ${breach.slug} failed — ${error.message}`);
    process.exitCode = 1;
  }
}

await writeFile(join(ROOT, 'data/social.json'), `${JSON.stringify(posted, null, 2)}\n`);
