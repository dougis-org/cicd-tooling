import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { annotation, checkAttribution, summary } from '../.github/actions/agent-attribution/check.mjs';
import { tempRepo } from './helpers.mjs';

const SYNC_APP = 'cicd-submodule-sync[bot]';
const ACTION = fileURLToPath(new URL('../.github/actions/agent-attribution/check.mjs', import.meta.url));

function pr(messages, { branch = 'devin/tools-20-add-check', author = 'dougis', env = {} } = {}) {
  const repo = tempRepo();
  const commit = (message, extra) => repo.git(['commit', '-q', '--allow-empty', '-m', message], extra);
  const head = () => repo.git(['rev-parse', 'HEAD']).trim();
  commit('base');
  const base = head();
  repo.git(['switch', '-qc', 'pr']);
  for (const message of messages) commit(message, env);
  return { repo, commit, head, pullRequest: () => ({ head: { ref: branch, sha: head() }, base: { sha: base }, user: { login: author } }) };
}
const check = ({ repo, pullRequest }) => checkAttribution({ cwd: repo.dir, pullRequest: pullRequest(), syncAppLogin: SYNC_APP });
const attributed = (agent) => `feat: x\n\nbody\n\nAgent: ${agent}\nRefs: TOOLS-20`;

for (const branch of ['cc/proj-123-add-auth', 'oc/proj-1-x', 'ag/a2b-9-x-y', 'devin/no-ticket-fix-typo', 'codex/proj-1-x', 'copilot/no-ticket-x', 'hotfix/proj-1-x', 'hotfix/urgent']) {
  test(`branch ${branch} is accepted`, () => {
    assert.deepEqual(check(pr([attributed('devin')], { branch })).warnings, []);
  });
}

for (const branch of ['feature/proj-1-x', 'cc/PROJ-1-x', 'cc/proj-1', 'cc/no-ticket', 'cc/add-auth', 'TOOLS-20/add-auth', 'x/cc/proj-1-x', 'chore/sync-openspec-shared', 'hotfix-proj-1-x', 'devin/hotfix/x']) {
  test(`branch ${branch} is warned about`, () => {
    const { warnings } = check(pr([attributed('devin')], { branch }));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /^Branch /);
  });
}

for (const agent of ['claude-code', 'opencode', 'antigravity', 'devin', 'codex', 'copilot']) {
  test(`Agent: ${agent} is accepted`, () => {
    assert.deepEqual(check(pr([attributed(agent)])).warnings, []);
  });
}

for (const [name, message] of [
  ['no trailer', 'feat: x'],
  ['unknown agent', 'feat: x\n\nAgent: cursor'],
  ['empty value', 'feat: x\n\nAgent:'],
  ['a comma-separated value', 'feat: x\n\nAgent: devin, cursor'],
  ['not in the trailer block', 'feat: x\n\nAgent: devin\n\nmore body text'],
]) {
  test(`a commit with ${name} is warned about`, () => {
    const { warnings } = check(pr([message]));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Agent: trailer.*"feat: x"/);
  });
}

test('one valid value among several Agent: trailers is accepted', () => {
  assert.deepEqual(check(pr(['feat: x\n\nAgent: cursor\nAgent: devin'])).warnings, []);
});

test('only the commits without a trailer are listed', () => {
  const { warnings } = check(pr(['one', attributed('devin'), 'two']));
  assert.match(warnings[0], /"two", \w+ "one"$/);
});

test('merge commits and base branch commits are not checked', () => {
  const change = pr([attributed('devin')]);
  change.repo.git(['switch', '-q', 'main']);
  change.commit('unattributed on main');
  const base = change.head();
  change.repo.git(['switch', '-q', 'pr']);
  change.repo.git(['merge', '-q', '--no-ff', '-m', 'Merge branch main', 'main']);
  const pullRequest = { ...change.pullRequest(), base: { sha: base } };
  assert.deepEqual(checkAttribution({ cwd: change.repo.dir, pullRequest, syncAppLogin: SYNC_APP }).warnings, []);
});

test('a Dependabot PR is not warned about', () => {
  const change = pr(['chore: bump'], { branch: 'dependabot/npm/x-1', author: 'dependabot[bot]', env: { GIT_AUTHOR_NAME: 'dependabot[bot]' } });
  assert.deepEqual(check(change).warnings, []);
});

test("other people's commits on a Dependabot PR are still checked", () => {
  const change = pr(['fix: adapt'], { branch: 'dependabot/npm/x-1', author: 'dependabot[bot]' });
  assert.equal(check(change).warnings.length, 1);
});

test('the sync PR is skipped', () => {
  const result = check(pr(['chore: sync'], { branch: 'chore/sync-openspec-shared', author: SYNC_APP }));
  assert.deepEqual(result.warnings, []);
  assert.match(summary(result), /skipped/);
});

test('annotations cannot be split into further workflow commands', () => {
  assert.equal(annotation('100%\r\n::error::x'), '::warning title=Agent attribution::100%25%0D%0A::error::x');
});

function run(repo, event) {
  const eventPath = join(repo.dir, '.git', 'event.json');
  const summaryPath = join(repo.dir, '.git', 'summary.md');
  writeFileSync(eventPath, JSON.stringify(event));
  writeFileSync(summaryPath, '');
  const env = { ...process.env, GITHUB_EVENT_PATH: eventPath, GITHUB_STEP_SUMMARY: summaryPath, GITHUB_WORKSPACE: repo.dir, SYNC_APP_LOGIN: SYNC_APP };
  const { status, stdout } = spawnSync(process.execPath, [ACTION], { env, encoding: 'utf8' });
  return { status, stdout, summary: readFileSync(summaryPath, 'utf8') };
}

test('warnings are annotated and summarised without failing the job', () => {
  const change = pr(['feat: x'], { branch: 'feature/x' });
  const result = run(change.repo, { pull_request: change.pullRequest() });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.match(/^::warning /gm).length, 2);
  assert.match(result.summary, /Branch "feature\/x"[\s\S]*Agent: trailer/);
});

test('an attributed PR has no annotations', () => {
  const change = pr([attributed('devin')]);
  const result = run(change.repo, { pull_request: change.pullRequest() });
  assert.equal(result.status, 0);
  assert.doesNotMatch(result.stdout, /::warning/);
  assert.match(result.summary, /passed/);
});

test('a check that cannot run warns without failing the job', () => {
  const change = pr([]);
  for (const event of [{}, { pull_request: { ...change.pullRequest(), base: { sha: 'f'.repeat(40) } } }]) {
    const result = run(change.repo, event);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /^::warning .*could not run/m);
  }
});

test('the workflow is read-only and has no expressions in run blocks', () => {
  const read = (path) => readFileSync(new URL(`../.github/${path}`, import.meta.url), 'utf8');
  assert.doesNotMatch(read('workflows/agent-attribution-check.yml'), /:\s*write|secrets\.|pull_request_target/);
  for (const [line] of read('actions/agent-attribution/action.yml').matchAll(/run:.*/g)) assert.doesNotMatch(line, /\$\{\{/);
});
