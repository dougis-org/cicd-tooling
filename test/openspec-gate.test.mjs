import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { changedFiles, installCli, isDependabotOnly, runGate } from '../.github/actions/openspec-gate/gate.mjs';
import { printReport } from '../.github/actions/lib/common.mjs';
import { mergedPr } from './helpers.mjs';

const CLI_VERSION = '2.3.0';
const SPEC = `## ADDED Requirements

### Requirement: Greeting

The app SHALL greet the user.

#### Scenario: Hello

- **WHEN** the app starts
- **THEN** it says hello
`;
const BASE = { 'src/app.ts': 'a', 'openspec/config.yaml': 'schema: spec-driven\n' };
const change = (name, extra = {}) => ({
  [`openspec/changes/${name}/proposal.md`]: '## Why\n\nA reason that is long enough to pass the length check in the CLI.\n\n## What Changes\n\n- Greeting\n',
  ...extra,
});
const valid = (name) => change(name, { [`openspec/changes/${name}/specs/greeting/spec.md`]: SPEC });

const HEAD_SHA = 'f'.repeat(40);
const commit = (author, committer = 'web-flow', verified = true, sha = HEAD_SHA) => ({
  sha,
  author: author && { login: author }, committer: { login: committer }, commit: { verification: { verified } },
});

async function gate(repo, options = {}) {
  const lines = [];
  const code = await runGate({
    cwd: repo.dir,
    pullRequest: { number: 1, user: { login: 'dougis' }, commits: 1 },
    listCommits: async () => [],
    installCli: () => { throw new Error('CLI must not be installed'); },
    settings: { syncAppLogin: 'sync[bot]', submodulePath: '.github/openspec-shared', extraPatterns: {}, cliVersion: CLI_VERSION },
    log: (line) => lines.push(line),
    ...options,
  });
  return { code, output: lines.join('\n') };
}

const fakeCli = (invalid = []) => () => (name) =>
  invalid.includes(name) ? { valid: false, output: `errors in ${name}` } : { valid: true, output: '' };

test('T23 real CLI passes a valid change and one with skip_specs', { timeout: 120_000 }, async () => {
  const repo = mergedPr(BASE, ({ write }) => write({
    'src/app.ts': 'b',
    ...valid('add-x'),
    ...change('tidy', { 'openspec/changes/tidy/.openspec.yaml': 'schema: spec-driven\ncreated: 2026-12-24\nskip_specs: true\n' }),
  }));
  const { code, output } = await gate(repo, { installCli });
  assert.equal(code, 0, output);
  assert.match(output, /add-x/);
  assert.match(output, /tidy/);
});

test('T24 real CLI errors are shown for an invalid change', { timeout: 120_000 }, async () => {
  const repo = mergedPr(BASE, ({ write }) => write({ 'src/app.ts': 'b', ...change('no-delta') }));
  const { code, output } = await gate(repo, { installCli });
  assert.equal(code, 1);
  assert.match(output, /^ {6}.*at least one delta/m);
});

test('T25 every change is validated and the invalid one is named', async () => {
  const repo = mergedPr(BASE, ({ write }) => write({ 'src/app.ts': 'b', ...valid('good'), ...valid('bad') }));
  const { code, output } = await gate(repo, { installCli: fakeCli(['bad']) });
  assert.equal(code, 1);
  assert.match(output, /`bad`: invalid/);
  assert.match(output, /errors in bad/);
  assert.match(output, /`good`: valid/);
});

test('T26 a missing change lists the files and how to add one', async () => {
  const repo = mergedPr(BASE, ({ write }) => write({ 'src/app.ts': 'b' }));
  const { code, output } = await gate(repo);
  assert.equal(code, 1);
  assert.match(output, /src\/app\.ts/);
  assert.match(output, /openspec-propose/);
  assert.match(output, /skip_specs: true/);
});

test('a hotfix branch passes without a change and installs nothing', async () => {
  const repo = mergedPr(BASE, ({ write }) => write({ 'src/app.ts': 'b' }));
  const { code, output } = await gate(repo, { pullRequest: { number: 1, user: { login: 'dougis' }, commits: 1, head: { ref: 'hotfix/proj-1-fix' } } });
  assert.equal(code, 0, output);
  assert.match(output, /`hotfix\/` branch/);
});

for (const [name, removed, code, expected] of [
  ['deleting part of a change still validates it', ['specs/greeting/spec.md'], 1, /errors in add-x/],
  ['removing a whole change passes', ['specs/greeting/spec.md', 'proposal.md'], 0, /`hotfix\/` branch/],
]) {
  test(`a hotfix branch ${name}`, async () => {
    const repo = mergedPr({ ...BASE, ...valid('add-x') }, ({ write, git }) => {
      write({ 'src/app.ts': 'b' });
      git(['rm', '-q', ...removed.map((path) => `openspec/changes/add-x/${path}`)]);
    });
    const result = await gate(repo, {
      pullRequest: { number: 1, user: { login: 'dougis' }, commits: 1, head: { ref: 'hotfix/x' } },
      installCli: fakeCli(['add-x']),
    });
    assert.equal(result.code, code, result.output);
    assert.match(result.output, expected);
  });
}

test('T27 an exempt PR passes, names the rule and installs nothing', async () => {
  const repo = mergedPr(BASE, ({ write }) => write({ 'README.md': 'b' }));
  const { code, output } = await gate(repo);
  assert.equal(code, 0);
  assert.match(output, /only exempt files \(docs\)/);
});

test('T28 a CLI install failure is reported as a setup failure', async () => {
  const repo = mergedPr(BASE, ({ write }) => write({ 'src/app.ts': 'b', ...valid('add-x') }));
  const { code, output } = await gate(repo, { installCli: () => { throw new Error('E503'); } });
  assert.equal(code, 1);
  assert.match(output, /setup failure/i);
  assert.match(output, /re-run/i);
  assert.match(output, /E503/);
});

test('T29 shell syntax, spaces and newlines in names are not executed', async () => {
  const marker = '$(touch pwned)';
  const repo = mergedPr(BASE, ({ write }) => write({
    [`src/${marker}\n::error::x.ts`]: 'b', 'src/a b;touch pwned.ts': 'b', [`openspec/changes/${marker}/tasks.md`]: 'x',
  }));
  const { code, output } = await gate(repo, { installCli: () => () => assert.fail('must not validate an unsafe name') });
  assert.equal(code, 1);
  assert.equal(existsSync(join(repo.dir, 'pwned')), false);
  assert.doesNotMatch(output, /^::error::x/m);
});

test('T29 a missing change lists unsafe file names on one line each', async () => {
  const repo = mergedPr(BASE, ({ write }) => write({ 'src/$(touch pwned)\n::error::x.ts': 'b' }));
  const { code, output } = await gate(repo);
  assert.equal(code, 1);
  assert.equal(existsSync(join(repo.dir, 'pwned')), false);
  assert.match(output, /^- "src\/\$\(touch pwned\)\\n::error::x\.ts"$/m);
});

test('T29 the report is printed with workflow commands turned off', (t) => {
  const printed = t.mock.method(console, 'log', () => {});
  const summary = process.env.GITHUB_STEP_SUMMARY;
  delete process.env.GITHUB_STEP_SUMMARY;
  printReport('::error::x');
  if (summary !== undefined) process.env.GITHUB_STEP_SUMMARY = summary;
  assert.match(printed.mock.calls[0].arguments[0], /^::stop-commands::([\w-]+)\n::error::x\n::\1::$/);
});

test('T29 a project .npmrc in the PR is not used', { timeout: 120_000 }, async () => {
  const repo = mergedPr(BASE, ({ write }) => write({ 'src/app.ts': 'b', '.npmrc': 'registry=http://127.0.0.1:9/\n', ...valid('add-x') }));
  assert.equal((await gate(repo, { installCli })).code, 0);
});

test('changed files come from the merge commit, with renames split', () => {
  const repo = mergedPr({ ...BASE, 'src/old.ts': 'same content\n' }, ({ git, write }) => {
    write({ 'docs/.keep': '' });
    git(['mv', 'src/old.ts', 'docs/old.ts']);
  });
  assert.deepEqual(changedFiles(repo.dir), [
    { status: 'A', path: 'docs/.keep' }, { status: 'A', path: 'docs/old.ts' }, { status: 'D', path: 'src/old.ts' },
  ]);
});

test('a checkout that is not a merge commit fails clearly', async () => {
  const repo = mergedPr(BASE, ({ write }) => write({ 'src/app.ts': 'b' }));
  repo.git(['switch', '-q', 'pr']);
  const { code, output } = await gate(repo);
  assert.equal(code, 1);
  assert.match(output, /merge commit/);
});

const BOT = 'dependabot[bot]';
for (const [name, commits, listCommits, expected] of [
  ['T19 all verified Dependabot commits', 2, async () => [commit(BOT), commit(BOT, BOT)], true],
  ['T20 another author', 2, async () => [commit(BOT), commit('dougis')], false],
  ['T20 unknown author', 1, async () => [commit(null)], false],
  ['T20 unverified commit', 1, async () => [commit(BOT, 'web-flow', false)], false],
  ['T20 Dependabot author signed by a person', 1, async () => [commit(BOT, 'dougis')], false],
  ['T20 over 100 commits', 101, async () => Array(100).fill(commit(BOT)), false],
  ['T20 pushed to after the checkout', 1, async () => [commit(BOT, 'web-flow', true, 'e'.repeat(40))], false],
  ['T20 API error', 1, async () => { throw new Error('502'); }, false],
]) {
  test(name, async () => {
    const pullRequest = { number: 1, user: { login: BOT }, commits };
    assert.equal(await isDependabotOnly({ pullRequest, headSha: HEAD_SHA, listCommits, log: () => {} }), expected);
  });
}

test('T30 the gate workflow is read-only and has no expressions in run blocks', () => {
  const read = (path) => readFileSync(new URL(`../.github/${path}`, import.meta.url), 'utf8');
  const workflow = read('workflows/openspec-gate.yml');
  assert.doesNotMatch(workflow, /:\s*write|secrets\.|pull_request_target/);
  assert.match(workflow, /^ {2}gate:$/m);
  const action = read('actions/openspec-gate/action.yml');
  for (const [line] of action.matchAll(/run:.*/g)) assert.doesNotMatch(line, /\$\{\{/);
});
