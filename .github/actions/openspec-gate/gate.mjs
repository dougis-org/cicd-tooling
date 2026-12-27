import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { git, githubClient, printReport } from '../lib/common.mjs';
import { DEPENDABOT, decide } from './rules.mjs';

const SAFE_CHANGE_NAME = /^[A-Za-z0-9][\w.-]*$/;
const MAX_DEPENDABOT_COMMITS = 100;

const PASS_MESSAGES = new Map([
  ['sync', () => 'automated `openspec-shared` sync PR.'],
  ['archive', () => 'archive PR.'],
  ['dependabot', () => 'Dependabot PR with only Dependabot commits.'],
  ['hotfix', () => '`hotfix/` branch, so no OpenSpec change is required.'],
  ['exempt-files', ({ categories }) => `only exempt files (${categories.join(', ') || 'none changed'}).`],
]);

export async function runGate({ cwd, pullRequest, listCommits, installCli, settings, log }) {
  try {
    const result = decide({
      files: changedFiles(cwd),
      author: pullRequest.user.login,
      headRef: pullRequest.head?.ref,
      exists: (path) => git(cwd, 'ls-tree', 'HEAD', '--', path) !== '',
      dependabotCommitsOnly: await isDependabotOnly({ pullRequest, headSha: git(cwd, 'rev-parse', 'HEAD^2').trim(), listCommits, log }),
      read: (side, path) => git(cwd, 'show', `${side === 'before' ? 'HEAD^1' : 'HEAD'}:${path}`),
      ...settings,
    });
    if (result.rule === 'active-change') return validateChanges({ cwd, changes: result.changes, installCli, settings, log });
    if (result.rule === 'missing-change') return reportMissingChange(result.needsChange, log);
    log(`**OpenSpec gate passed:** ${PASS_MESSAGES.get(result.rule)(result)}`);
    return 0;
  } catch (error) {
    log(`**OpenSpec gate failed:** setup failure, not a problem with this PR's content. Re-run the job.\n\n${indent(error.message)}`);
    return 1;
  }
}

export function changedFiles(cwd) {
  const parents = git(cwd, 'rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ').length - 1;
  if (parents !== 2) throw new Error('The checkout is not the PR merge commit. Run this on pull_request events with fetch-depth 2 or more.');
  const fields = git(cwd, 'diff', '--name-status', '--no-renames', '--no-ext-diff', '-z', 'HEAD^1', 'HEAD').split('\0');
  const files = [];
  for (let i = 0; i + 1 < fields.length; i += 2) files.push({ status: fields[i], path: fields[i + 1] });
  return files;
}

// An author name can be forged, so the commit must also be signed by GitHub or Dependabot.
export async function isDependabotOnly({ pullRequest, headSha, listCommits, log }) {
  if (pullRequest.user.login !== DEPENDABOT || pullRequest.commits > MAX_DEPENDABOT_COMMITS) return false;
  try {
    const commits = await listCommits();
    return commits.at(-1)?.sha === headSha && commits.every(isDependabotCommit);
  } catch (error) {
    log(`Could not read the PR's commits, so the Dependabot exemption was not applied: ${JSON.stringify(error.message)}`);
    return false;
  }
}

function isDependabotCommit({ author, committer, commit }) {
  return author?.login === DEPENDABOT && ['web-flow', DEPENDABOT].includes(committer?.login) && commit.verification.verified;
}

function validateChanges({ cwd, changes, installCli, settings, log }) {
  const unsafe = changes.filter((name) => !SAFE_CHANGE_NAME.test(name));
  if (unsafe.length > 0) {
    log(`**OpenSpec gate failed:** change names may use only letters, digits, \`.\`, \`_\` and \`-\`:\n\n${bullets(unsafe)}`);
    return 1;
  }
  const validate = installCli(settings.cliVersion, cwd);
  const results = changes.map((name) => ({ name, ...validate(name) }));
  const passed = results.every((result) => result.valid);
  const details = results.map(({ name, valid, output }) => (valid ? `- \`${name}\`: valid` : `- \`${name}\`: invalid\n\n${indent(output, 6)}\n`));
  log(`**OpenSpec gate ${passed ? 'passed' : 'failed'}:** strict validation of the changes in this PR.\n\n${details.join('\n')}`);
  return passed ? 0 : 1;
}

function reportMissingChange(needsChange, log) {
  log(`**OpenSpec gate failed:** this PR needs an OpenSpec change, because of these files:

${bullets(needsChange)}

To fix it, add a change under \`openspec/changes/<name>/\` with the repo's \`openspec-propose\` skill. If the work changes no specified behavior, set \`skip_specs: true\` in the change's \`.openspec.yaml\`. Test, CI, docs and dependency-only PRs need no change.`);
  return 1;
}

// Installs outside the checkout, so npm never reads the PR's own configuration.
export function installCli(version, cwd) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`openspec-version must be an exact version, got ${JSON.stringify(version)}.`);
  const dir = mkdtempSync(join(tmpdir(), 'openspec-cli-'));
  const env = { PATH: process.env.PATH, HOME: dir, OPENSPEC_TELEMETRY: '0', NO_COLOR: '1' };
  execFileSync('npm', ['install', '--prefix', dir, '--ignore-scripts', '--no-audit', '--no-fund', `@fission-ai/openspec@${version}`], {
    cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  const cli = join(dir, 'node_modules', '.bin', 'openspec');
  return (name) => {
    const { status, stdout, stderr, error } = spawnSync(cli, ['validate', name, '--type', 'change', '--strict'], { cwd, env, encoding: 'utf8' });
    if (error) throw error;
    return { valid: status === 0, output: `${stdout}${stderr}`.trim() };
  };
}

const bullets = (paths) => paths.map((path) => `- ${JSON.stringify(path)}`).join('\n');
const indent = (text, width = 4) => text.replace(/^/gm, ' '.repeat(width));
const patterns = (text = '') => text.split('\n').map((line) => line.trim()).filter(Boolean);

async function main(env) {
  const pullRequest = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')).pull_request;
  if (!pullRequest) throw new Error('The OpenSpec gate runs only on pull_request events.');
  const github = githubClient({ token: env.GITHUB_TOKEN, baseUrl: env.GITHUB_API_URL });
  const lines = [];
  const code = await runGate({
    cwd: env.GITHUB_WORKSPACE,
    pullRequest,
    listCommits: () => github.paginate(`/repos/${env.GITHUB_REPOSITORY}/pulls/${pullRequest.number}/commits`),
    installCli,
    settings: {
      syncAppLogin: env.SYNC_APP_LOGIN,
      submodulePath: env.SUBMODULE_PATH,
      cliVersion: env.OPENSPEC_VERSION,
      extraPatterns: {
        test: patterns(env.EXTRA_TEST_PATTERNS),
        ci: patterns(env.EXTRA_CI_PATTERNS),
        docs: patterns(env.EXTRA_DOCS_PATTERNS),
        dependency: patterns(env.EXTRA_DEPENDENCY_PATTERNS),
      },
    },
    log: (line) => lines.push(line),
  });
  printReport(lines.join('\n\n'));
  if (code !== 0) console.log('::error title=OpenSpec gate failed::See the job summary for the files and how to fix it.');
  process.exitCode = code;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.env);
