// GET /api/contributions?login=<username-or-profile-url>
//
// Proxies GitHub's public contribution calendar (GraphQL contributionsCollection)
// through a server-side token so the browser never needs its own GitHub auth and
// never hits GitHub's 60 req/hr unauthenticated rate limit.
//
// Only returns what's PUBLICLY visible on the user's profile — the same data
// anyone sees visiting github.com/<login>. If that account has "Include private
// contributions" enabled, private activity is folded into the daily counts as
// anonymized numbers (no repo names); otherwise it's excluded entirely. There is
// no way to get an exact private-repo commit breakdown for an arbitrary user
// without their own OAuth token.

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

function parseLogin(raw) {
  let s = (raw || '').trim();
  const m = s.match(/github\.com\/([A-Za-z0-9-]+)/i);
  if (m) s = m[1];
  s = s.replace(/^@/, '');
  return s;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const login = parseLogin(url.searchParams.get('login'));

  if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) {
    return new Response(JSON.stringify({ error: 'invalid_username' }), { status: 400, headers: JSON_HEADERS });
  }
  if (!env.GITHUB_TOKEN) {
    return new Response(JSON.stringify({ error: 'server_not_configured' }), { status: 500, headers: JSON_HEADERS });
  }

  const to = new Date();
  const from = new Date(to.getTime() - 364 * 86400000);

  const query = `query($login:String!, $from:DateTime!, $to:DateTime!) {
    user(login:$login) {
      login
      name
      avatarUrl
      contributionsCollection(from:$from, to:$to) {
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount } }
        }
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        totalPullRequestReviewContributions
        restrictedContributionsCount
      }
    }
  }`;

  let resp;
  try {
    resp = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `bearer ${env.GITHUB_TOKEN}`,
        'Content-Type': 'application/json',
        'User-Agent': 'github-activity-analysis-webapp',
      },
      body: JSON.stringify({ query, variables: { login, from: from.toISOString(), to: to.toISOString() } }),
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: 'upstream_unreachable' }), { status: 502, headers: JSON_HEADERS });
  }

  if (resp.status === 401 || resp.status === 403) {
    return new Response(JSON.stringify({ error: 'upstream_auth_or_rate_limit' }), { status: 502, headers: JSON_HEADERS });
  }

  const json = await resp.json();

  if (json.errors) {
    const notFound = json.errors.some((e) => /could not resolve to a user/i.test(e.message || ''));
    return new Response(
      JSON.stringify({ error: notFound ? 'user_not_found' : 'graphql_error', detail: json.errors }),
      { status: notFound ? 404 : 502, headers: JSON_HEADERS }
    );
  }

  const u = json.data && json.data.user;
  if (!u) {
    return new Response(JSON.stringify({ error: 'user_not_found' }), { status: 404, headers: JSON_HEADERS });
  }

  const cc = u.contributionsCollection;
  const days = cc.contributionCalendar.weeks
    .flatMap((w) => w.contributionDays)
    .map((d) => ({ date: d.date, count: d.contributionCount }));

  const out = {
    login: u.login,
    name: u.name,
    avatarUrl: u.avatarUrl,
    total: cc.contributionCalendar.totalContributions,
    totalCommits: cc.totalCommitContributions,
    totalPRs: cc.totalPullRequestContributions,
    totalIssues: cc.totalIssueContributions,
    totalReviews: cc.totalPullRequestReviewContributions,
    restricted: cc.restrictedContributionsCount,
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    days,
  };

  return new Response(JSON.stringify(out), {
    status: 200,
    headers: { ...JSON_HEADERS, 'cache-control': 'public, max-age=300' },
  });
}
