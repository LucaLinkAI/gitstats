# CLAUDE.md

Guidance for Claude Code when working in this repo. See `README.md` for the general project
description; this file is about conventions and gotchas specific to working on it.

## What this is

A single-file HTML report (`github-activity-analysis.html`) of real GitHub commit activity for
`LucaLinkAI`, built with a companion Node script (`fetch-all-commits.mjs`) that pulls the data.
No build tooling, no framework, no package.json — vanilla HTML/CSS/JS and a `.mjs` script run
directly with `node`.

## Data pipeline — do not shortcut this

1. `fetch-all-commits.mjs` calls `gh api`/GraphQL to enumerate every repo the authenticated
   account can reach (owned + org + outside-collaborator repos) and pulls real commit history
   per repo, filtered by author, aggregated to `all-commits-by-day.json`.
2. The `count` values from that file are **manually copied** into the `REAL_COUNTS` JS array
   embedded in `github-activity-analysis.html`. There is no fetch/build step at view time —
   the HTML is fully self-contained so it works when opened directly as a file.

**Never fabricate or reconstruct data with a seeded RNG.** An earlier version of this report
used a `mulberry32` seeded random generator to "reconstruct" a plausible-looking heatmap
anchored to a couple of known totals. That was replaced with real data after the user asked
for it explicitly — don't reintroduce synthetic data, even as a placeholder, without saying
so clearly in both the UI copy and commit history.

**GitHub's own contribution-calendar API (GraphQL `contributionsCollection`) is not
trustworthy for this account** — it undercounts private-repo commits significantly (71 vs. the
profile's real 865) without any signal that it's doing so (`restrictedContributionsCount`
reports 0). Always source commit data via `fetch-all-commits.mjs`'s direct REST commit-history
walk, not the calendar API.

**Repo discovery must include the collaborator pass.** Don't enumerate repos via `gh repo list`
over orgs alone — outside-collaborator repos (e.g. the `cx8cool/*` repos, where the account has
push access but isn't an org member) won't show up that way. Use GraphQL
`viewer.repositoriesContributedTo` as the second discovery pass, as the script already does.

## Editing the HTML

- It's one file, vanilla JS in an IIFE, no dependencies. Keep it that way — don't introduce a
  bundler or external script/CSS tags without discussing it first.
- Copy is in Chinese (zh-CN), matching the target audience. Keep new copy consistent in tone —
  short, data-forward, no filler.
- Headline stats (`.readouts .num[data-count]`), the four pattern cards, the phase timeline,
  and the footer's reconciliation numbers are all manually kept in sync with `REAL_COUNTS`.
  If you regenerate the data, recompute these by hand (daily/weekly/monthly averages, peak
  day/week/month, month-by-month totals) and update every place a number appears — there's no
  single source of truth beyond the `REAL_COUNTS` array itself, so a partial update leaves the
  page self-contradictory.
- Before treating an edit as done, run a syntax check by extracting the `<script>` block and
  passing it through `new Function(...)`, then open the file in a browser to eyeball the
  result — there's no test suite.

## Known unresolved gap

Real commits (703) + repos created (29) + PRs opened (13) + issues opened (5) + one PR-branch
commit ≈ 751, still short of GitHub's reported 865 "contributions" by ~114. PR reviews,
co-authored-by trailers, gists, and discussions were all checked and ruled out (each near
zero). The leading hypothesis is contributions from a since-deleted repo, which GitHub retains
in the profile total but which is no longer reachable via any API. This is documented in the
HTML footer — don't try to force the numbers to reconcile exactly; report gaps honestly instead.
