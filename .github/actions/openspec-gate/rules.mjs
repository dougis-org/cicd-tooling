import { isDependencyUpdate } from './dependencies.mjs';

export const DEPENDABOT = 'dependabot[bot]';

const DEFAULT_PATTERNS = {
  test: ['**/test/**', '**/tests/**', '**/e2e/**', '**/__tests__/**', '**/__mocks__/**', '**/*.test.*', '**/*.spec.*'],
  ci: ['.github/workflows/**', '.github/actions/**'],
  docs: ['docs/**', '**/*.md'],
  dependency: [],
};
const ARCHIVE = 'openspec/changes/archive/';

// The first rule that matches decides.
export function decide(pr) {
  const { files, author } = pr;
  const paths = files.map((file) => file.path);

  if (author === pr.syncAppLogin && paths.length > 0 && paths.every((path) => path === pr.submodulePath)) {
    return { rule: 'sync' };
  }
  if (isArchive(files)) return { rule: 'archive' };
  if (author === DEPENDABOT && pr.dependabotCommitsOnly) return { rule: 'dependabot' };

  const categories = files.map((file) => categoryOf(file, pr));
  if (categories.every(Boolean)) return { rule: 'exempt-files', categories: [...new Set(categories)].sort() };

  const changes = activeChanges(files);
  if (changes.length > 0) return { rule: 'active-change', changes };

  return { rule: 'missing-change', needsChange: paths.filter((_, index) => !categories[index]) };
}

function isArchive(files) {
  return (
    files.every(({ path }) => /^openspec\/(changes|specs)\//.test(path)) &&
    files.some(({ status, path }) => status === 'A' && path.startsWith(ARCHIVE)) &&
    activeChanges(files).length === 0
  );
}

function categoryOf(file, { extraPatterns, read }) {
  if (file.path.startsWith('openspec/')) return null;
  const matches = (category) =>
    [...DEFAULT_PATTERNS[category], ...(extraPatterns[category] ?? [])].some((glob) => globToRegExp(glob).test(file.path));
  const category = Object.keys(DEFAULT_PATTERNS).find(matches);
  return category ?? (isDependencyUpdate(file, read) ? 'dependency' : null);
}

function activeChanges(files) {
  const names = files
    .filter(({ status, path }) => status !== 'D' && !path.startsWith(ARCHIVE))
    .flatMap(({ path }) => /^openspec\/changes\/([^/]+)\//.exec(path)?.[1] ?? []);
  return [...new Set(names)].sort();
}

const GLOB_TOKENS = { '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' };

function globToRegExp(glob) {
  const source = glob.replace(/\*\*\/|\*\*|[*?]|[\\^$+.()|[\]{}]/g, (token) => GLOB_TOKENS[token] ?? `\\${token}`);
  return new RegExp(`^${source}$`, 's');
}
