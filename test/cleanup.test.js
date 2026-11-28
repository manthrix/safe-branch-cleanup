import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickBranchesToDelete, withRetry, parseList, run } from '../src/cleanup.mjs';

const b = (name, sha, isProtected = false) => ({ name, sha, protected: isProtected });
const pr = (ref, sha, state, merged) => ({ ref, sha, state, merged });
const keep = new Set(['main']);

test('deletes a branch whose PR was merged and whose commits are all in the base', () => {
  const out = pickBranchesToDelete({
    branches: [b('fix/a', 'aaa')],
    pulls: [pr('fix/a', 'aaa', 'closed', true)],
    keep,
    inBase: () => true
  });
  assert.deepEqual(out, ['fix/a']);
});

test('deletes a squash-merged branch when its tip is exactly what the PR merged', () => {
  const out = pickBranchesToDelete({
    branches: [b('fix/old', 'old1')],
    pulls: [pr('fix/old', 'old1', 'closed', true)],
    keep,
    inBase: () => false
  });
  assert.deepEqual(out, ['fix/old']);
});

test('keeps kept and protected branches, always', () => {
  const out = pickBranchesToDelete({
    branches: [b('main', 's1'), b('release', 's2', true)],
    pulls: [pr('main', 's1', 'closed', true), pr('release', 's2', 'closed', true)],
    keep,
    inBase: () => true
  });
  assert.deepEqual(out, []);
});

test('keeps a merged branch that got NEW commits after the merge', () => {
  const out = pickBranchesToDelete({
    branches: [b('fix/more', 'new2')],
    pulls: [pr('fix/more', 'old1', 'closed', true)],
    keep,
    inBase: () => false
  });
  assert.deepEqual(out, []);
});

test('keeps a branch with an open pull request, even if an older PR was merged', () => {
  const out = pickBranchesToDelete({
    branches: [b('fix/b', 'bbb')],
    pulls: [pr('fix/b', 'bbb', 'closed', true), pr('fix/b', 'bbb', 'open', false)],
    keep,
    inBase: () => true
  });
  assert.deepEqual(out, []);
});

test('keeps a branch that never had a pull request (work in progress)', () => {
  const out = pickBranchesToDelete({
    branches: [b('fix/new', 'nnn')],
    pulls: [],
    keep,
    inBase: () => true
  });
  assert.deepEqual(out, []);
});

test('keeps a branch whose PR was closed without merging (unmerged work)', () => {
  const out = pickBranchesToDelete({
    branches: [b('fix/closed', 'ccc')],
    pulls: [pr('fix/closed', 'ccc', 'closed', false)],
    keep,
    inBase: () => false
  });
  assert.deepEqual(out, []);
});

test('parseList accepts commas, spaces and new lines', () => {
  assert.deepEqual([...parseList('a, b\nc  d,,')], ['a', 'b', 'c', 'd']);
  assert.deepEqual([...parseList('')], []);
  assert.deepEqual([...parseList(undefined)], []);
});

test('retries a GitHub server error (5xx) and then succeeds', async () => {
  const codes = [500, 502, 204];
  let calls = 0;
  const res = await withRetry(async () => ({ status: codes[calls++] }), 0);
  assert.equal(res.status, 204);
  assert.equal(calls, 3);
});

test('does not retry a normal answer (2xx/4xx), and gives up after 3 tries', async () => {
  let calls = 0;
  assert.equal((await withRetry(async () => ({ status: 422, n: ++calls }), 0)).status, 422);
  assert.equal(calls, 1);
  calls = 0;
  assert.equal((await withRetry(async () => ({ status: 500, n: ++calls }), 0)).status, 500);
  assert.equal(calls, 3);
});

// End-to-end with a fake GitHub API.
function fakeGitHub({ defaultBranch = 'main', branches, pulls, ahead = {} }) {
  const deleted = [];
  const json = (body, status = 200) => ({ status, ok: status < 400, json: async () => body });
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname.replace('/repos/o/r', '');
    if (init.method === 'DELETE') {
      deleted.push(decodeURIComponent(path.replace('/git/refs/heads/', '')));
      return json({}, 204);
    }
    if (path === '') return json({ default_branch: defaultBranch });
    if (path === '/branches') return json(branches);
    if (path === '/pulls') return json(pulls);
    if (path.startsWith('/compare/')) {
      const name = decodeURIComponent(path.split('...')[1]);
      return json({ ahead_by: ahead[name] ?? 1 });
    }
    return json({}, 404);
  };
  return deleted;
}
const gb = (name, sha, isProtected = false) => ({ name, commit: { sha }, protected: isProtected });
const gp = (ref, sha, state, merged) => ({
  head: { ref, sha, repo: { full_name: 'o/r' } },
  state,
  merged_at: merged ? '2026-01-01T00:00:00Z' : null
});

test('run(): deletes only the safely merged branch, keeps the rest', async () => {
  const deleted = fakeGitHub({
    branches: [
      gb('main', 'm'),
      gb('done', 'd2'),
      gb('wip', 'w'),
      gb('moved-on', 'x2'),
      gb('prot', 'p', true)
    ],
    pulls: [
      gp('done', 'd1', 'closed', true),
      gp('moved-on', 'x1', 'closed', true),
      gp('prot', 'p', 'closed', true)
    ],
    ahead: { done: 0, 'moved-on': 3 }
  });
  const res = await run({ GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't' }, () => {});
  assert.equal(res.base, 'main');
  assert.deepEqual(deleted, ['done']);
});

test('run(): dry run deletes nothing; base and keep list come from the settings', async () => {
  const deleted = fakeGitHub({
    branches: [gb('main', 'm'), gb('develop', 'dv'), gb('a', 'a1'), gb('b', 'b1')],
    pulls: [gp('a', 'a1', 'closed', true), gp('b', 'b1', 'closed', true)]
  });
  const res = await run(
    {
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_TOKEN: 't',
      BASE_BRANCH: 'develop',
      KEEP_BRANCHES: 'b',
      DRY_RUN: 'true'
    },
    () => {}
  );
  assert.equal(res.base, 'develop');
  assert.deepEqual(res.candidates, ['a']);
  assert.deepEqual(deleted, []);
});

test('run(): stops if the token or repository is missing', async () => {
  await assert.rejects(
    run({}, () => {}),
    /GITHUB_REPOSITORY and GITHUB_TOKEN are required/
  );
});

test('action.yml passes every input to the script', () => {
  const yml = readFileSync(new URL('../action.yml', import.meta.url), 'utf8');
  for (const v of ['GITHUB_TOKEN', 'BASE_BRANCH', 'KEEP_BRANCHES', 'DRY_RUN']) {
    assert.match(yml, new RegExp(`${v}: \\$\\{\\{ inputs\\.`));
  }
  assert.match(yml, /using: 'composite'/);
});
