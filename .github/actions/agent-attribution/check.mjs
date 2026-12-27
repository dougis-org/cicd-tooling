import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { git, printReport } from '../lib/common.mjs';

const PREFIXES = ['cc', 'oc', 'ag', 'devin', 'codex', 'copilot'];
const BRANCH = /^(cc|oc|ag|devin|codex|copilot)\/([a-z][a-z0-9]+-[0-9]+|no-ticket)-[a-z0-9-]+$/;
const AGENTS = ['claude-code', 'opencode', 'antigravity', 'devin', 'codex', 'copilot'];
const DEPENDABOT = 'dependabot[bot]';
const SYNC_BRANCH = 'chore/sync-openspec-shared';
const HOTFIX_PREFIX = 'hotfix/';

export function checkAttribution({ cwd, pullRequest, syncAppLogin }) {
  const { head, base, user } = pullRequest;
  if (head.ref === SYNC_BRANCH && user.login === syncAppLogin) return { skipped: 'automated `openspec-shared` sync PR', warnings: [] };

  const warnings = [];
  if (user.login !== DEPENDABOT && !head.ref.startsWith(HOTFIX_PREFIX) && !BRANCH.test(head.ref)) {
    const prefix = `<${PREFIXES.join('|')}>`;
    warnings.push(`Branch ${JSON.stringify(head.ref)} does not match ${prefix}/<lowercase-jira-key>-<slug> or ${prefix}/no-ticket-<slug>.`);
  }
  const missing = commitsWithoutAgent(cwd, base.sha, head.sha);
  if (missing.length > 0) {
    const list = missing.map(({ sha, subject }) => `${sha} ${JSON.stringify(subject)}`).join(', ');
    warnings.push(`Commits without a valid Agent: trailer (${AGENTS.join('|')}): ${list}`);
  }
  return { warnings };
}

function commitsWithoutAgent(cwd, baseSha, headSha) {
  const format = '--format=%h%x00%an%x00%s%x00%(trailers:key=Agent,valueonly,separator=%x0A)';
  const fields = git(cwd, 'log', '--no-merges', '-z', format, `${baseSha}..${headSha}`, '--').split('\0');
  const missing = [];
  for (let i = 0; i + 3 < fields.length; i += 4) {
    const [sha, author, subject, trailers] = fields.slice(i, i + 4);
    if (author === DEPENDABOT) continue;
    if (!trailers.split('\n').some((value) => AGENTS.includes(value.trim()))) missing.push({ sha, subject });
  }
  return missing;
}

export function summary({ skipped, warnings }) {
  if (skipped) return `**Agent attribution check skipped:** ${skipped}.`;
  if (warnings.length === 0) return '**Agent attribution check passed:** branch name and commit trailers are in order.';
  return `**Agent attribution check:** warnings only, this does not block the PR.\n\n${warnings.map((warning) => `- ${warning}`).join('\n')}`;
}

export const annotation = (message) =>
  `::warning title=Agent attribution::${message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`;

function main(env) {
  try {
    const { pull_request: pullRequest } = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
    if (!pullRequest) throw new Error('It runs only on pull_request events.');
    const result = checkAttribution({ cwd: env.GITHUB_WORKSPACE, pullRequest, syncAppLogin: env.SYNC_APP_LOGIN });
    printReport(summary(result));
    for (const warning of result.warnings) console.log(annotation(warning));
  } catch (error) {
    console.log(annotation(`The check could not run: ${error.message}`));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.env);
