import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

export function githubClient({ token, baseUrl = 'https://api.github.com', fetch = globalThis.fetch }) {
  async function request(method, path, body) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) {
      const error = new Error(`${method} ${path} failed: HTTP ${response.status} ${await response.text()}`);
      throw Object.assign(error, { status: response.status });
    }
    return response.json();
  }

  async function paginate(path) {
    const separator = path.includes('?') ? '&' : '?';
    const items = [];
    for (let page = 1; ; page += 1) {
      const batch = await request('GET', `${path}${separator}per_page=100&page=${page}`);
      items.push(...batch);
      if (batch.length < 100) return items;
    }
  }

  return { request, paginate };
}

// File names and CLI output come from the PR, so keep them from being read as workflow commands.
export function printReport(text) {
  const token = crypto.randomUUID();
  console.log(`::stop-commands::${token}\n${text}\n::${token}::`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}
