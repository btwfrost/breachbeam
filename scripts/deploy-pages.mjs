#!/usr/bin/env node
/**
 * Publish the current commit to Cloudflare Pages.
 *
 * Pushes do not deploy this project (there is no build webhook), so the daily
 * catalogue refresh would otherwise commit and never reach production. The
 * workflow calls this only when CLOUDFLARE_API_TOKEN is configured.
 *
 *   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/deploy-pages.mjs
 *   node scripts/deploy-pages.mjs --dry-run          # print, send nothing
 *
 * Optional: CLOUDFLARE_PAGES_PROJECT (default breachbeam), DEPLOY_BRANCH
 * (default main), DEPLOY_COMMIT (default GITHUB_SHA). Exits 1 if the deployment
 * reports failure, if the API refuses, or if it never reaches a final state.
 */
const API = 'https://api.cloudflare.com/client/v4';
const DRY_RUN = process.argv.includes('--dry-run');
const POLL_MS = 5000;
const POLL_LIMIT = 60;

const token = process.env.CLOUDFLARE_API_TOKEN || '';
const account = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const project = process.env.CLOUDFLARE_PAGES_PROJECT || 'breachbeam';
const branch = process.env.DEPLOY_BRANCH || 'main';
const commit = process.env.DEPLOY_COMMIT || process.env.GITHUB_SHA || '';

function fail(message) {
  console.error(`deploy: ${message}`);
  process.exit(1);
}

const body = {
  branch,
  commit_hash: commit || '<unset>',
  commit_dirty: false,
  commit_message: commit ? `Deploy ${commit.slice(0, 7)} from CI` : 'Deploy from CI',
};

const endpoint = `${API}/accounts/${account}/pages/projects/${project}/deployments`;

if (DRY_RUN) {
  console.log(`POST ${endpoint}`);
  console.log(JSON.stringify(body, null, 2));
  console.log(`authorization: Bearer ${token ? '<set>' : '<missing>'}`);
  process.exit(0);
}

if (!commit) fail('no commit to deploy (set DEPLOY_COMMIT or GITHUB_SHA)');
if (!token) fail('CLOUDFLARE_API_TOKEN is not set');
if (!account) fail('CLOUDFLARE_ACCOUNT_ID is not set');

const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };

const created = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body) }).catch((error) =>
  fail(`could not reach the Pages API: ${error.message}`)
);

const result = await created.json().catch(() => ({}));
if (!created.ok || !result.success) {
  fail(`the Pages API refused the deployment (${created.status}): ${JSON.stringify(result.errors || result)}`);
}

const deployment = result.result;
console.log(`deploy: created ${deployment.id} for ${commit.slice(0, 7)} (${deployment.url})`);

// Poll the deployment's own view: latest_stage is the stage currently running.
for (let attempt = 0; attempt < POLL_LIMIT; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  const response = await fetch(`${endpoint}/${deployment.id}`, { headers }).catch(() => null);
  if (!response || !response.ok) continue;
  const detail = await response.json().catch(() => null);
  const stage = detail && detail.result && detail.result.latest_stage;
  if (!stage) continue;
  if (stage.status === 'success' && stage.name === 'deploy') {
    console.log(`deploy: ${deployment.id} is live at ${deployment.url}`);
    process.exit(0);
  }
  if (stage.status === 'failure') fail(`stage "${stage.name}" failed for ${deployment.id}`);
}

fail(`deployment ${deployment.id} did not finish within ${(POLL_MS * POLL_LIMIT) / 1000}s`);
