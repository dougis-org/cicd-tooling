import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MARKER, findStaleChanges, issueBody, parseStaleDays, syncIssue } from '../.github/actions/openspec-unarchived/report.mjs';
import { githubClient } from '../.github/actions/lib/common.mjs';
import { tempRepo } from './helpers.mjs';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const BOT = 'github-actions[bot]';
const STALE = [{ name: 'add-x', lastChanged: '2026-12-01' }];
const daysAgo = (days) => new Date(NOW - days * 86_400_000).toISOString();

for (const [name, path, age, expected] of [
  ['T31 8 days old', 'openspec/changes/a/tasks.md', 8, ['a']],
  ['T31 exactly 7 days old', 'openspec/changes/a/tasks.md', 7, ['a']],
  ['T32 6 days old', 'openspec/changes/a/tasks.md', 6, []],
  ['T33 archived', 'openspec/changes/archive/2026-01-01-a/tasks.md', 90, []],
]) {
  test(name, () => {
    const repo = tempRepo();
    repo.commit({ 'openspec/config.yaml': '', [path]: 'x' }, daysAgo(age));
    repo.commit({ 'src/app.ts': 'x' }, daysAgo(0));
    const found = findStaleChanges({ cwd: repo.dir, staleDays: 7, now: NOW });
    assert.deepEqual(found.map((change) => change.name), expected);
  });
}

test('T31 the last commit that touched the change counts', () => {
  const repo = tempRepo();
  repo.commit({ 'openspec/changes/a/tasks.md': '1' }, daysAgo(30));
  repo.commit({ 'openspec/changes/a/tasks.md': '2' }, daysAgo(10));
  assert.deepEqual(findStaleChanges({ cwd: repo.dir, staleDays: 7, now: NOW }), [{ name: 'a', lastChanged: daysAgo(10).slice(0, 10) }]);
});

test('T32 a change counts from when it was merged, not when it was written', () => {
  const repo = tempRepo();
  repo.commit({ 'openspec/config.yaml': '' }, daysAgo(40));
  repo.git(['switch', '-qc', 'pr']);
  repo.commit({ 'openspec/changes/a/tasks.md': 'x' }, daysAgo(30));
  repo.git(['switch', '-q', 'main']);
  repo.git(['merge', '-q', '--no-ff', '-m', 'merge', 'pr'], { GIT_AUTHOR_DATE: daysAgo(1), GIT_COMMITTER_DATE: daysAgo(1) });
  assert.deepEqual(findStaleChanges({ cwd: repo.dir, staleDays: 7, now: NOW }), []);
});

test('a repo without openspec/ fails', () => {
  const repo = tempRepo();
  repo.commit({ 'a.txt': 'x' });
  assert.throws(() => findStaleChanges({ cwd: repo.dir, staleDays: 7, now: NOW }), /openspec/);
});

test('a shallow clone fails', () => {
  const repo = tempRepo();
  repo.commit({ 'openspec/config.yaml': '1' });
  repo.commit({ 'openspec/config.yaml': '2' });
  const clone = mkdtempSync(join(tmpdir(), 'openspec-shallow-'));
  execFileSync('git', ['clone', '-q', '--depth', '1', `file://${repo.dir}`, clone]);
  assert.throws(() => findStaleChanges({ cwd: clone, staleDays: 7, now: NOW }), /fetch-depth 0/);
});

test('stale-days must be a whole number', () => {
  assert.equal(parseStaleDays('7'), 7);
  for (const value of [undefined, '', ' ', '-1', '1.5', 'x']) assert.throws(() => parseStaleDays(value), /whole number/);
});

function fakeGithub(issues) {
  const writes = [];
  const github = {
    paginate: async () => issues,
    request: async (method, path, body) => { writes.push([method, path, body]); return { number: 9 }; },
  };
  return { github, writes };
}
const issue = (body, login = BOT) => ({ number: 5, body, user: { login } });
const sync = async (issues, stale) => {
  const { github, writes } = fakeGithub(issues);
  await syncIssue({ github, repo: 'o/r', stale, staleDays: 7, log: () => {} });
  return writes;
};

test('T34 creates one issue that says how to archive', async () => {
  const writes = await sync([], STALE);
  assert.equal(writes.length, 1);
  const [method, path, body] = writes[0];
  assert.deepEqual([method, path], ['POST', '/repos/o/r/issues']);
  assert.match(body.body, /add-x/);
  assert.match(body.body, /opsx:archive/);
});

test('T35 an unchanged list writes nothing', async () => {
  const body = issueBody(STALE, 7);
  assert.deepEqual(await sync([issue(body)], STALE), []);
  assert.deepEqual(await sync([issue(body.replaceAll('\n', '\r\n'))], STALE), []);
});

test('T36 a changed list updates the same issue', async () => {
  const writes = await sync([issue(issueBody(STALE, 7))], [...STALE, { name: 'b', lastChanged: '2026-12-02' }]);
  assert.deepEqual(writes.map(([method, path]) => [method, path]), [['PATCH', '/repos/o/r/issues/5']]);
});

test('T37 an empty list comments and closes', async () => {
  const writes = await sync([issue(issueBody(STALE, 7))], []);
  assert.deepEqual(writes.map(([method, path]) => [method, path]), [['POST', '/repos/o/r/issues/5/comments'], ['PATCH', '/repos/o/r/issues/5']]);
  assert.equal(writes[1][2].state, 'closed');
});

test('T38 nothing to report writes nothing', async () => {
  assert.deepEqual(await sync([], []), []);
});

test('T39 an issue by a person, or a PR, is untouched', async () => {
  assert.deepEqual(await sync([issue(MARKER, 'dougis'), { ...issue(MARKER), pull_request: {} }], []), []);
});

test('T40 a 403 names the missing permission', async () => {
  const { github } = fakeGithub([]);
  github.request = async () => { throw Object.assign(new Error('HTTP 403'), { status: 403 }); };
  await assert.rejects(syncIssue({ github, repo: 'o/r', stale: STALE, staleDays: 7, log: () => {} }), /issues: write/);
});

test('T41 the report workflow declares only its two permissions', () => {
  const workflow = readFileSync(new URL('../.github/workflows/openspec-unarchived.yml', import.meta.url), 'utf8');
  assert.match(workflow, /permissions:\n {2}contents: read\n {2}issues: write\n\n/);
  assert.equal(workflow.match(/permissions:/g).length, 1);
});

test('the client follows pages and reports the HTTP status', async () => {
  const pages = { 1: Array(100).fill(1), 2: [2] };
  const fetchPages = async (url) => ({ ok: true, status: 200, json: async () => pages[new URL(url).searchParams.get('page')] });
  assert.equal((await githubClient({ token: 't', fetch: fetchPages }).paginate('/x?state=open')).length, 101);
  const fetchError = async () => ({ ok: false, status: 403, text: async () => 'no' });
  await assert.rejects(githubClient({ token: 't', fetch: fetchError }).request('GET', '/x'), { status: 403 });
});

test('the client sends JSON bodies with a JSON content type', async () => {
  const sent = [];
  const fetch = async (_, options) => { sent.push(options); return { ok: true, status: 200, json: async () => ({}) }; };
  await githubClient({ token: 't', fetch }).request('POST', '/x', { a: 1 });
  assert.equal(sent[0].headers['content-type'], 'application/json');
});
