import { isDependencyUpdate } from './dependencies.mjs';

export const DEPENDABOT = 'dependabot[bot]';
const HOTFIX_PREFIX = 'hotfix/';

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
  if (pr.headRef?.startsWith(HOTFIX_PREFIX)) {
    // Deleting a file can leave a change invalid, so validate whatever is left of it.
    const remaining = changeNames(files).filter((name) => pr.exists(`openspec/changes/${name}`));
    return remaining.length > 0 ? { rule: 'active-change', changes: remaining } : { rule: 'hotfix' };
  }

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
    [...DEFAULT_PATTERNS[category], ...(extraPatterns[category] ?? [])].some((glob) => matchesGlob(file.path, glob));
  const category = Object.keys(DEFAULT_PATTERNS).find(matches);
  return category ?? (isDependencyUpdate(file, read) ? 'dependency' : null);
}

function activeChanges(files) {
  return changeNames(files.filter(({ status }) => status !== 'D'));
}

function changeNames(files) {
  const names = files
    .filter(({ path }) => !path.startsWith(ARCHIVE))
    .flatMap(({ path }) => /^openspec\/changes\/([^/]+)\//.exec(path)?.[1] ?? []);
  return [...new Set(names)].sort();
}

// `**/` matches any folders, `**` anything, `*` anything within a folder and `?` one character.
function matchesGlob(path, glob) {
  if (glob === '') return path === '';
  if (glob.startsWith('**/')) return suffixes(path).some((rest, i) => (i === 0 || path[i - 1] === '/') && matchesGlob(rest, glob.slice(3)));
  if (glob.startsWith('**')) return suffixes(path).some((rest) => matchesGlob(rest, glob.slice(2)));
  if (glob[0] === '*') return suffixes(path, path.indexOf('/')).some((rest) => matchesGlob(rest, glob.slice(1)));
  const matchesFirst = glob[0] === '?' ? path !== '' && path[0] !== '/' : path[0] === glob[0];
  return matchesFirst && matchesGlob(path.slice(1), glob.slice(1));
}

function suffixes(path, last = -1) {
  return Array.from({ length: (last < 0 ? path.length : last) + 1 }, (_, i) => path.slice(i));
}
