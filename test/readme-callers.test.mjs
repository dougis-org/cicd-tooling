import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

test('T42 the gate caller has no filters and re-runs on base changes', () => {
  const caller = [...readme.matchAll(/```yaml\n(.*?)```/gs)].map((match) => match[1]).find((text) => text.includes('openspec-gate.yml'));
  assert.doesNotMatch(caller, /paths|branches|pull_request_target/);
  assert.match(caller, /edited/);
});
