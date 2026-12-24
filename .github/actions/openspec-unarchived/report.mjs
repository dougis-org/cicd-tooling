import { pathToFileURL } from 'node:url';
import { git, githubClient, printReport } from '../lib/common.mjs';

export const MARKER = '<!-- openspec-unarchived-report -->';
const TITLE = 'OpenSpec changes that were not archived';
const BOT = 'github-actions[bot]';
const DAY_MS = 86_400_000;

export function findStaleChanges({ cwd, staleDays, now = Date.now() }) {
  if (git(cwd, 'rev-parse', '--is-shallow-repository').trim() === 'true') throw new Error('The report needs full git history. Check out with fetch-depth 0.');
  if (!git(cwd, 'ls-tree', '-d', '--name-only', 'HEAD', 'openspec').trim()) throw new Error('This repo has no openspec/ folder on its default branch.');
  return git(cwd, 'ls-tree', '-d', '--name-only', '-z', 'HEAD', 'openspec/changes/')
    .split('\0')
    .filter((path) => path && path !== 'openspec/changes/archive')
    .map((path) => ({ path, changedAt: Number(git(cwd, 'log', '-1', '--first-parent', '--format=%ct', 'HEAD', '--', `:(literal)${path}`)) * 1000 }))
    .filter(({ changedAt }) => now - changedAt >= staleDays * DAY_MS)
    .map(({ path, changedAt }) => ({ name: path.slice('openspec/changes/'.length), lastChanged: new Date(changedAt).toISOString().slice(0, 10) }));
}

export function issueBody(stale, staleDays) {
  const rows = stale.map(({ name, lastChanged }) => `- \`${name}\`, last changed ${lastChanged}`);
  return `${MARKER}
These OpenSpec changes are on the default branch and have not been touched for at least ${staleDays} days:

${rows.join('\n')}

- **If the work is merged:** run \`/opsx:archive <name>\` (the \`openspec-archive-change\` skill), so that \`openspec/specs/\` is updated.
- **If it is still in progress:** no action is needed. It leaves this list when the change is next edited or archived.

This issue is updated automatically and closes when the list is empty.`;
}

export async function syncIssue({ github, repo, stale, staleDays, log }) {
  const issues = `/repos/${repo}/issues`;
  try {
    const open = await github.paginate(`${issues}?state=open&creator=${encodeURIComponent(BOT)}`);
    const existing = open.find((issue) => !issue.pull_request && issue.user.login === BOT && issue.body?.includes(MARKER));
    if (stale.length === 0) {
      if (!existing) return log('No unarchived changes to report.');
      await github.request('POST', `${issues}/${existing.number}/comments`, { body: 'Every listed change is archived or was edited recently. Closing.' });
      await github.request('PATCH', `${issues}/${existing.number}`, { state: 'closed', state_reason: 'completed' });
      return log(`Closed issue #${existing.number}.`);
    }
    const body = issueBody(stale, staleDays);
    if (!existing) {
      const created = await github.request('POST', issues, { title: TITLE, body });
      return log(`Opened issue #${created.number}.`);
    }
    if (existing.body.replaceAll('\r\n', '\n').trim() === body) return log(`Issue #${existing.number} is already up to date.`);
    await github.request('PATCH', `${issues}/${existing.number}`, { body });
    return log(`Updated issue #${existing.number}.`);
  } catch (error) {
    if (error.status !== 403) throw error;
    throw new Error(`GitHub refused access to issues. The caller workflow must grant "issues: write". ${error.message}`);
  }
}

export function parseStaleDays(value = '') {
  if (!/^\d+$/.test(value)) throw new Error('stale-days must be a whole number, 0 or more.');
  return Number(value);
}

async function main(env) {
  const staleDays = parseStaleDays(env.STALE_DAYS);
  const lines = [];
  try {
    const stale = findStaleChanges({ cwd: env.GITHUB_WORKSPACE, staleDays });
    lines.push(...stale.map(({ name, lastChanged }) => `- ${JSON.stringify(name)}, last changed ${lastChanged}`));
    const github = githubClient({ token: env.GITHUB_TOKEN, baseUrl: env.GITHUB_API_URL });
    await syncIssue({ github, repo: env.GITHUB_REPOSITORY, stale, staleDays, log: (line) => lines.push('', line) });
  } catch (error) {
    lines.push('', `**Report failed:** ${error.message}`);
    process.exitCode = 1;
  }
  printReport(lines.join('\n'));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.env);
