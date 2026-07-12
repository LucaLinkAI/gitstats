#!/usr/bin/env node
/**
 * Real per-day commit counts across EVERY repo the token can see (public + private,
 * owned or as an outside collaborator), for the given author. Feeds the REAL_COUNTS
 * array embedded in github-activity-analysis.html.
 *
 * Deliberately bypasses GraphQL contributionsCollection (GitHub's own "contribution
 * calendar" API): it was found to undercount private-repo commits for this account
 * (e.g. Synovas-ai/fiw-monorepo, LucaLinkAI/AltoraVault were missing even though
 * restrictedContributionsCount reported 0). Repo commit history via REST, filtered
 * by author, is the ground truth instead.
 *
 * Repo discovery has two passes:
 *   1. `gh repo list` over the account + every org it belongs to.
 *   2. GraphQL `viewer.repositoriesContributedTo` to also catch repos where the
 *      account is an outside collaborator (not an org member) — this is how
 *      cx8cool/lightuptax-vault and cx8cool/AstraHomes-Project were found; they
 *      don't show up under any org the account belongs to.
 *
 * Usage:
 *   node fetch-all-commits.mjs [--author=LucaLinkAI] [--from=2025-07-13] [--to=2026-07-12]
 */
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

function arg(name, def) {
  const m = process.argv.find((a) => a.startsWith(`--${name}=`));
  return m ? m.slice(name.length + 3) : def;
}
function todayISO() { return new Date().toISOString().slice(0, 10); }
function addDays(iso, delta) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
function sh(cmd) {
  return execSync(cmd, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 64 });
}

const TO = arg('to', todayISO());
const FROM = arg('from', addDays(TO, -365));
const AUTHOR = arg('author', sh('gh api user -q .login').trim());
const token = sh('gh auth token').trim();

async function gql(query) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

console.error(`Author: ${AUTHOR}`);
console.error(`Range: ${FROM} .. ${TO}\n`);

// --- discover repos: owned/org repos + anything contributed to as a collaborator ---
const orgs = sh('gh api user/orgs -q .[].login').trim().split('\n').filter(Boolean);
const owners = [AUTHOR, ...orgs];

let repos = [];
for (const owner of owners) {
  try {
    repos.push(...JSON.parse(sh(`gh repo list ${owner} --limit 500 --json nameWithOwner,isPrivate`)));
  } catch (e) {
    console.error(`  failed to list repos for ${owner}: ${e.message.split('\n')[0]}`);
  }
}

const contributed = await gql(`query {
  viewer { repositoriesContributedTo(first:100, includeUserRepositories:true,
    contributionTypes:[COMMIT,ISSUE,PULL_REQUEST,PULL_REQUEST_REVIEW,REPOSITORY]) {
    nodes { nameWithOwner isPrivate }
  } }
}`);
repos.push(...contributed.viewer.repositoriesContributedTo.nodes);

const seen = new Set();
repos = repos.filter((r) => (seen.has(r.nameWithOwner) ? false : (seen.add(r.nameWithOwner), true)));
console.error(`Found ${repos.length} repos total (owned + org + collaborator).\n`);

// --- pull default-branch commit history per repo, filtered by author ---
const dailyCommits = {};
const perRepo = [];

for (const repo of repos) {
  const url = `repos/${repo.nameWithOwner}/commits?author=${encodeURIComponent(AUTHOR)}&since=${FROM}T00:00:00Z&until=${TO}T23:59:59Z&per_page=100`;
  let out;
  try {
    out = sh(`gh api --paginate "${url}" --jq '.[].commit.author.date'`);
  } catch (e) {
    console.error(`  ${repo.nameWithOwner}: skipped (${e.message.split('\n')[0]})`);
    continue;
  }
  const dates = out.trim().split('\n').filter(Boolean);
  if (dates.length === 0) continue;
  for (const iso of dates) {
    const date = iso.slice(0, 10);
    dailyCommits[date] = (dailyCommits[date] || 0) + 1;
  }
  perRepo.push({ repo: repo.nameWithOwner, private: repo.isPrivate, count: dates.length });
  console.error(`  ${repo.nameWithOwner}${repo.isPrivate ? ' [private]' : ''}: ${dates.length} commits`);
}

perRepo.sort((a, b) => b.count - a.count);
const commitDays = Object.entries(dailyCommits)
  .sort(([a], [b]) => (a < b ? -1 : 1))
  .map(([date, count]) => ({ date, count }));
const totalCommits = commitDays.reduce((s, d) => s + d.count, 0);

writeFileSync(join(__dirname, 'all-commits-by-day.json'), JSON.stringify(commitDays, null, 2));
writeFileSync(join(__dirname, 'all-commits-by-repo.json'), JSON.stringify(perRepo, null, 2));

console.error(`\nTotal: ${totalCommits} commits across ${commitDays.length} active days, ${perRepo.length} repos with activity.`);
console.error('Written: all-commits-by-day.json, all-commits-by-repo.json');
