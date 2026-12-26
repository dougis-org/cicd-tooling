import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const caller = (workflow) => [...readme.matchAll(/```yaml\n(.*?)```/gs)].map((match) => match[1]).find((text) => text.includes(workflow));

test('T42 the gate caller has no filters and re-runs on base changes', () => {
  assert.doesNotMatch(caller('openspec-gate.yml'), /paths|branches|pull_request_target/);
  assert.match(caller('openspec-gate.yml'), /edited/);
});

test('T42 the report caller runs on a schedule and may write issues', () => {
  assert.match(caller('openspec-unarchived.yml'), /schedule:/);
  assert.match(caller('openspec-unarchived.yml'), /issues: write/);
});

test('the attribution caller runs on pull requests with read access only', () => {
  assert.match(caller('agent-attribution-check.yml'), /pull_request:/);
  assert.doesNotMatch(caller('agent-attribution-check.yml'), /write|pull_request_target/);
});
