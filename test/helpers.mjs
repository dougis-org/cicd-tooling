import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const IDENTITY = {
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

export function tempRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'openspec-test-'));
  const git = (args, env = {}) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...IDENTITY, ...env } });
  git(['init', '-q', '-b', 'main']);
  const write = (files) => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
  };
  const commit = (files, date) => {
    write(files);
    git(['add', '-A']);
    git(['commit', '-qm', 'commit'], date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {});
  };
  return { dir, git, write, commit };
}

// Builds base -> PR branch -> merge commit, as GitHub does for pull_request events.
export function mergedPr(baseFiles, change) {
  const repo = tempRepo();
  repo.commit(baseFiles);
  repo.git(['switch', '-qc', 'pr']);
  change(repo);
  repo.git(['add', '-A']);
  repo.git(['commit', '-qm', 'pr']);
  repo.git(['switch', '-q', 'main']);
  repo.git(['merge', '-q', '--no-ff', '-m', 'merge', 'pr']);
  return repo;
}
