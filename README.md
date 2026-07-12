# gitstats

A single-file HTML report visualizing real GitHub commit activity for `LucaLinkAI` over the
past year — heatmap, day/week/month trend charts, and headline stats. No build step, no
server: open `github-activity-analysis.html` in a browser.

## Files

- **`github-activity-analysis.html`** — the report. All data is embedded inline as a JS array
  (`REAL_COUNTS`, 365 daily commit counts) baked into the `<script>` block — there's no fetch
  call and no external dependency at view time.
- **`fetch-all-commits.mjs`** — regenerates the source data. Run with `node fetch-all-commits.mjs`
  (requires `gh auth login` first). Pulls real commit history via `gh api`/GraphQL across every
  repo the authenticated account can reach — owned, org, and outside-collaborator repos — and
  aggregates commits per day, filtered by author.
- **`all-commits-by-day.json`** / **`all-commits-by-repo.json`** — output of the script above.

## Why a custom script instead of GitHub's contribution graph API

GitHub's own contribution calendar (GraphQL `contributionsCollection`) was found to
**undercount private-repo commits** for this account — repos like `Synovas-ai/fiw-monorepo`
and `LucaLinkAI/AltoraVault` were missing entirely, even though `restrictedContributionsCount`
reported 0 (i.e. GitHub wasn't even flagging them as hidden). The profile page showed 865
contributions in the last year; the calendar API returned 71.

`fetch-all-commits.mjs` instead walks every repo directly via REST commit history
(`repos/{owner}/{repo}/commits?author=...`), which is unambiguous ground truth. It discovers
repos two ways:

1. `gh repo list` over the account plus every org it belongs to.
2. GraphQL `viewer.repositoriesContributedTo`, which also surfaces repos where the account is
   an **outside collaborator** (not an org member) — this is how two `cx8cool/*` repos were
   found that don't show up under any org membership.

This produces **703 real commits** across 26 active repos (public + private). That's still
short of GitHub's 865 "contributions" figure, because contributions is a broader metric —
it also counts repo creation, opened PRs/issues, and PR reviews, none of which are commits.
The reconciliation of that gap (695→703 commits, +29 repos created, +13 PRs, +5 issues, ≈114
still unaccounted for — likely from deleted repos whose historical contributions GitHub
retains but which are no longer queryable via API) is documented in the footer of the HTML
report itself.

## Regenerating the data

```
gh auth login          # once, needs `repo` scope to read private repos
node fetch-all-commits.mjs
```

Then manually copy the `count` values from `all-commits-by-day.json` (365 entries, in date
order) into the `REAL_COUNTS` array in `github-activity-analysis.html`. This last step is
intentionally manual — the HTML has no build pipeline, so re-embedding is a deliberate,
reviewable edit rather than something that silently updates on page load.
