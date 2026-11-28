// safe-branch-cleanup — deletes GitHub branches whose work is already safely merged.
//
// A branch is deleted ONLY when all of these are true:
//   1. it is not the repository's default branch, not the base branch, not protected,
//      and not on the keep list;
//   2. it has no open pull request;
//   3. it had at least one MERGED pull request from this repository (forks are ignored);
//   4. its latest commit is already inside the base branch, or is exactly the commit that
//      pull request merged (this covers squash and rebase merges).
// Everything else (work in progress, a PR closed without merging, new commits after a merge)
// stays. A deleted branch can be restored from its pull request page ("Restore branch").
//
// Configuration (environment variables; the GitHub Action sets them from its inputs):
//   GITHUB_TOKEN       required — needs contents: write and pull-requests: read
//   GITHUB_REPOSITORY  required — "owner/repo" (set automatically inside GitHub Actions)
//   BASE_BRANCH        optional — branch merged work must be inside (default: repo default)
//   KEEP_BRANCHES      optional — comma/space/newline separated names that are never deleted
//   DRY_RUN            optional — "true" only lists what would be deleted
//   GITHUB_API_URL     optional — for GitHub Enterprise Server (default: https://api.github.com)

// Turns "a, b\nc" into a Set of names.
export function parseList(text) {
  return new Set(
    String(text || '')
      .split(/[\s,]+/)
      .map(s => s.trim())
      .filter(Boolean)
  );
}

// Pure decision, unit-tested in test/cleanup.test.js.
// branches: [{ name, sha, protected }]; pulls: [{ ref, sha, state, merged }] (same-repo PRs only);
// keep: Set of names never deleted; inBase(name): true when the branch has no commits the base lacks.
export function pickBranchesToDelete({ branches, pulls, keep, inBase }) {
  const out = [];
  for (const { name, sha, protected: isProtected } of branches) {
    if (keep.has(name) || isProtected) continue;
    const mine = pulls.filter(p => p.ref === name);
    if (mine.some(p => p.state === 'open')) continue;
    const merged = mine.filter(p => p.merged);
    if (!merged.length) continue;
    if (merged.some(p => p.sha === sha) || inBase(name)) out.push(name);
  }
  return out;
}

// GitHub sometimes answers 5xx for a moment. Try up to 3 times, waiting longer each time.
export async function withRetry(call, waitMs = 2000) {
  let res;
  for (let attempt = 1; attempt <= 3; attempt++) {
    res = await call();
    if (res.status < 500) return res;
    if (attempt < 3) await new Promise(r => setTimeout(r, waitMs * attempt));
  }
  return res;
}

export async function run(env = process.env, log = console.log) {
  const repo = env.GITHUB_REPOSITORY;
  const token = env.GITHUB_TOKEN;
  const apiUrl = (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
  const dryRun = String(env.DRY_RUN || '').toLowerCase() === 'true';
  if (!repo || !token) throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are required');

  const api = async (path, init = {}) => {
    const res = await withRetry(() =>
      fetch(`${apiUrl}/repos/${repo}${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28'
        }
      })
    );
    // 404, or 422 on a DELETE: already gone (e.g. a retried delete that had worked).
    const gone = res.status === 404 || (init.method === 'DELETE' && res.status === 422);
    if (!res.ok && !gone) throw new Error(`${init.method || 'GET'} ${path || '/'}: ${res.status}`);
    return res;
  };
  const ref = name => name.split('/').map(encodeURIComponent).join('/');
  const all = async path => {
    const items = [];
    for (let page = 1; ; page++) {
      const batch = await (
        await api(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`)
      ).json();
      items.push(...batch);
      if (batch.length < 100) return items;
    }
  };

  const defaultBranch = (await (await api('')).json()).default_branch;
  const base = (env.BASE_BRANCH || '').trim() || defaultBranch;
  const keep = parseList(env.KEEP_BRANCHES);
  keep.add(defaultBranch);
  keep.add(base);

  const branches = (await all('/branches')).map(x => ({
    name: x.name,
    sha: x.commit.sha,
    protected: Boolean(x.protected)
  }));
  const pulls = (await all('/pulls?state=all'))
    .filter(p => p.head.repo && p.head.repo.full_name === repo)
    .map(p => ({ ref: p.head.ref, sha: p.head.sha, state: p.state, merged: Boolean(p.merged_at) }));

  // Ask GitHub only about branches that could qualify (merged PR, tip moved since).
  const ahead = new Map();
  for (const { name, sha, protected: isProtected } of branches) {
    const mine = pulls.filter(p => p.ref === name);
    if (keep.has(name) || isProtected) continue;
    if (!mine.some(p => p.merged) || mine.some(p => p.sha === sha)) continue;
    const res = await api(`/compare/${ref(base)}...${ref(name)}`);
    ahead.set(name, res.status === 404 ? 1 : (await res.json()).ahead_by);
  }

  const doomed = pickBranchesToDelete({ branches, pulls, keep, inBase: n => ahead.get(n) === 0 });
  log(
    `${branches.length} branches, base "${base}", ${doomed.length} to delete${dryRun ? ' (dry run)' : ''}:`
  );
  let failed = 0;
  for (const name of doomed) {
    try {
      if (!dryRun) await api(`/git/refs/heads/${ref(name)}`, { method: 'DELETE' });
      log(`  ${dryRun ? 'would delete' : 'deleted'} ${name}`);
    } catch (err) {
      failed++;
      log(`  could not delete ${name} (${err.message}) — the next run tries again`);
    }
  }
  if (failed) throw new Error(`${failed} branch(es) could not be deleted`);
  return { base, deleted: dryRun ? [] : doomed, candidates: doomed };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run().catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}
