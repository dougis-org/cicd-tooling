import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide } from '../.github/actions/openspec-gate/rules.mjs';

const SYNC_APP = 'cicd-submodule-sync[bot]';
const DEPENDABOT = 'dependabot[bot]';

const M = (path, before = '', after = 'x') => ({ status: 'M', path, before, after });
const A = (path) => ({ status: 'A', path });
const D = (path) => ({ status: 'D', path });

const run = (files, { author = 'dougis', headRef = 'feature/x', extraPatterns = {}, dependabotCommitsOnly = false, removed = [] } = {}) =>
  decide({
    files,
    author,
    headRef,
    exists: (path) => !removed.includes(path),
    syncAppLogin: SYNC_APP,
    submodulePath: '.github/openspec-shared',
    extraPatterns,
    dependabotCommitsOnly,
    read: (side, path) => files.find((file) => file.path === path)[side],
  });

const pkg = (fields) => JSON.stringify({ name: 'app', scripts: { test: 'vitest' }, ...fields });
const dockerfile = (version, image = 'node', extra = '') =>
  `ARG NODE_VERSION=${version}\nFROM ${image}:\${NODE_VERSION}-slim AS base\nARG BUILD_VERSION=1.0.0\n${extra}`;

const CASES = [
  // Test, CI and docs files
  ['T2 mixed exempt files', [M('tests/a.test.ts'), M('.github/workflows/ci.yml'), M('README.md'), M('package-lock.json')], 'exempt-files'],
  ['T3 exempt and application files', [M('README.md'), M('src/app.ts')], 'missing-change', ['src/app.ts']],
  ['T4 code moved into docs', [D('src/app.ts'), A('docs/app.ts')], 'missing-change', ['src/app.ts']],
  ['T5 docs folder inside the app', [M('app/docs/page.tsx'), M('src/e2e/a.ts')], 'missing-change', ['app/docs/page.tsx']],
  ['T6 main spec edited directly', [M('openspec/specs/x/spec.md')], 'missing-change', ['openspec/specs/x/spec.md'], { extraPatterns: { docs: ['openspec/**', '**'] } }],
  ['T7 caller adds a pattern', [M('vitest.config.ts')], 'exempt-files', [], { extraPatterns: { test: ['vitest.config.ts'] } }],
  ['T7 * and ? stay in one folder', [M('cfg/a.ts'), M('cfg/x/b.ts'), M('v1'), M('v/')], 'missing-change', ['cfg/x/b.ts', 'v/'], { extraPatterns: { ci: ['cfg/*.ts', 'v?'] } }],
  ['T7 extra pattern leaves other files alone', [M('vitest.config.ts'), M('src/vitest.config.ts')], 'missing-change', ['src/vitest.config.ts'], { extraPatterns: { test: ['vitest.config.ts'] } }],

  // package.json
  ...['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'overrides'].map((field) => [
    `T8 ${field} only`, [M('package.json', pkg({ [field]: { a: '1' } }), pkg({ [field]: { a: '2' } })), M('package-lock.json')], 'exempt-files',
  ]),
  ['T9 script changed', [M('package.json', pkg({}), pkg({ scripts: { test: 'jest' } }))], 'missing-change', ['package.json']],
  ['T9 export conditions reordered', [M('package.json', '{"exports":{"import":"./a.js","default":"./b.js"}}', '{"exports":{"default":"./b.js","import":"./a.js"}}')], 'missing-change', ['package.json']],
  ['T9 package.json added', [A('package.json')], 'missing-change', ['package.json']],
  ['T9 package.json deleted', [D('package.json')], 'missing-change', ['package.json']],
  ['T9 invalid JSON', [M('package.json', pkg({}), '{')], 'missing-change', ['package.json']],
  ['T10 dependency update with adapted code', [M('package.json', pkg({}), pkg({ dependencies: { a: '2' } })), M('src/app.ts')], 'missing-change', ['src/app.ts']],

  // Container images
  ...[
    ['compose tag', 'docker-compose.yml', 'image: mongo:7\n', 'image: mongo:8\n'],
    ['quoted compose tag', 'compose.yaml', '  image: "mongo:7"\n', '  image: "mongo:8"\n'],
    ['FROM tag', 'Dockerfile', 'FROM node:24-alpine AS build\n', 'FROM node:26-alpine AS build\n'],
    ['FROM digest', 'api.Dockerfile', 'FROM node:24@sha256:aa\n', 'FROM node:24@sha256:bb\n'],
    ['registry with a port', 'Dockerfile.dev', 'FROM reg.example:5000/node:24\n', 'FROM reg.example:5000/node:26\n'],
    ['compose tag with CRLF', 'compose.yml', '  image: mongo:7\r\n', '  image: mongo:8\r\n'],
    ['FROM tag with CRLF', 'Dockerfile', 'FROM node:24\r\nRUN a\r\n', 'FROM node:26\r\nRUN a\r\n'],
    ['stage named after its image', 'Dockerfile', 'FROM node:24 AS node\nFROM node AS prod\n', 'FROM node:26 AS node\nFROM node AS prod\n'],
    ['tag after a variable with a default', 'Dockerfile', 'FROM ${IMAGE:-node}:24\n', 'FROM ${IMAGE:-node}:26\n'],
    ['FROM with platform', 'Dockerfile', 'FROM --platform=linux/amd64 node:24\n', 'FROM --platform=linux/amd64 node:26\n'],
  ].map(([name, path, before, after]) => [`T11 ${name}`, [M(path, before, after)], 'exempt-files']),
  ...[
    ['command changed', 'docker-compose.yml', 'image: mongo:7\ncommand: a\n', 'image: mongo:8\ncommand: b\n'],
    ['RUN changed', 'Dockerfile', 'FROM node:24\nRUN a\n', 'FROM node:26\nRUN b\n'],
  ].map(([name, path, before, after]) => [`T12 tag bump, ${name}`, [M(path, before, after)], 'missing-change', [path]]),
  ['T13 ARG used by FROM', [M('Dockerfile', dockerfile('24.1.0'), dockerfile('24.2.0'))], 'exempt-files'],
  ['T13 ARG not used by FROM', [M('Dockerfile', 'ARG A=1\nFROM node:24\n', 'ARG A=2\nFROM node:24\n')], 'missing-change', ['Dockerfile']],
  ['T13 same ARG redeclared in a stage', [M('Dockerfile', dockerfile('24', 'node', 'ARG NODE_VERSION=1\n'), dockerfile('24', 'node', 'ARG NODE_VERSION=2\n'))], 'missing-change', ['Dockerfile']],
  ['T13 ARG also inherited by a stage', [M('Dockerfile', dockerfile('24', 'node', 'ARG NODE_VERSION\n'), dockerfile('26', 'node', 'ARG NODE_VERSION\n'))], 'missing-change', ['Dockerfile']],
  ['T14 image path in a variable default after a port replaced', [M('Dockerfile', 'FROM reg:5000${P:-/team/app}:1\n', 'FROM reg:5000${P:-/team/other}:1\n')], 'missing-change', ['Dockerfile']],
  ['T14 compose image replaced', [M('docker-compose.yml', 'image: mongo:8\n', 'image: postgres:18\n')], 'missing-change', ['docker-compose.yml']],
  ['T14 build stage replaced by an image', [M('Dockerfile', 'FROM node:24 AS base\nFROM base AS prod\n', 'FROM node:24 AS base\nFROM base:latest AS prod\n')], 'missing-change', ['Dockerfile']],
  ['T14 registry replaced', [M('Dockerfile', 'FROM a.example:5000/node:24\n', 'FROM b.example:5000/node:24\n')], 'missing-change', ['Dockerfile']],
  ['T14 default image in a variable replaced', [M('Dockerfile', 'FROM ${IMAGE:-node:24}\n', 'FROM ${IMAGE:-evil:24}\n')], 'missing-change', ['Dockerfile']],
  ['T14 ARG holding the image name', [M('Dockerfile', 'ARG IMAGE=node\nFROM ${IMAGE}:24\n', 'ARG IMAGE=evil\nFROM ${IMAGE}:24\n')], 'missing-change', ['Dockerfile']],

  // Automated and archive PRs
  ['T15 sync PR', [M('.github/openspec-shared')], 'sync', [], { author: SYNC_APP }],
  ['T15 sync PR with an extra file', [M('.github/openspec-shared'), M('src/app.ts')], 'missing-change', ['.github/openspec-shared', 'src/app.ts'], { author: SYNC_APP }],
  ['T16 submodule changed by a person', [M('.github/openspec-shared')], 'missing-change', ['.github/openspec-shared']],
  ['T17 archive PR', [D('openspec/changes/x/tasks.md'), A('openspec/changes/archive/2026-01-01-x/tasks.md'), M('openspec/specs/x/spec.md')], 'archive'],
  ['T18 archive PR with code', [A('openspec/changes/archive/2026-01-01-x/tasks.md'), M('src/app.ts')], 'missing-change', ['openspec/changes/archive/2026-01-01-x/tasks.md', 'src/app.ts']],
  ['T47 archive PR that also edits an active change', [A('openspec/changes/archive/2026-01-01-x/tasks.md'), A('openspec/changes/y/proposal.md')], 'active-change'],
  ['T19 Dependabot PR', [M('src/app.ts')], 'dependabot', [], { author: DEPENDABOT, dependabotCommitsOnly: true }],
  ['T20 Dependabot PR with other commits', [M('src/app.ts')], 'missing-change', ['src/app.ts'], { author: DEPENDABOT }],
  ['T20 person with Dependabot commits', [M('src/app.ts')], 'missing-change', ['src/app.ts'], { dependabotCommitsOnly: true }],
  ['T22 change only deleted', [M('src/app.ts'), D('openspec/changes/x/tasks.md')], 'missing-change', ['src/app.ts', 'openspec/changes/x/tasks.md']],
  // Hotfix branches
  ['hotfix branch without a change', [M('src/app.ts')], 'hotfix', [], { headRef: 'hotfix/proj-1-fix' }],
  ['hotfix branch still validates a change it carries', [M('src/app.ts'), A('openspec/changes/y/proposal.md')], 'active-change', [], { headRef: 'hotfix/proj-1-fix' }],
  ['hotfix deleting part of a change validates what is left', [M('src/app.ts'), D('openspec/changes/y/specs/x/spec.md')], 'active-change', [], { headRef: 'hotfix/x' }],
  ['hotfix removing a whole change has nothing to validate', [M('src/app.ts'), D('openspec/changes/y/proposal.md')], 'hotfix', [], { headRef: 'hotfix/x', removed: ['openspec/changes/y'] }],
  ...['hotfix', 'hotfix-proj-1', 'Hotfix/x', 'devin/hotfix/x'].map((headRef) => [
    `branch ${headRef} is not a hotfix`, [M('src/app.ts')], 'missing-change', ['src/app.ts'], { headRef },
  ]),
  ['file directly in changes/', [M('src/app.ts'), M('openspec/changes/README.md')], 'missing-change', ['src/app.ts', 'openspec/changes/README.md']],
];

for (const [name, files, rule, needsChange = [], options] of CASES) {
  test(name, () => {
    const result = run(files, options);
    assert.equal(result.rule, rule);
    assert.deepEqual(result.needsChange ?? [], needsChange);
  });
}

test('T2 reports the file types', () => {
  assert.deepEqual(run([M('tests/a.test.ts'), M('README.md')]).categories, ['docs', 'test']);
});

test('T21 finds every active change by name', () => {
  const files = [M('src/app.ts'), M('openspec/changes/b/tasks.md'), A('openspec/changes/a/specs/x/spec.md'), A('openspec/changes/archive/2026-01-01-z/tasks.md')];
  const result = run(files);
  assert.equal(result.rule, 'active-change');
  assert.deepEqual(result.changes, ['a', 'b']);
});
