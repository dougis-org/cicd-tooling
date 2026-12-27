import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const directory = new URL('../.github/workflows/', import.meta.url);
const reusable = readdirSync(directory)
  .map((name) => [name, readFileSync(new URL(name, directory), 'utf8')])
  .filter(([, text]) => /^ {2}workflow_call:/m.test(text));

for (const [name, text] of reusable) {
  test(`${name} runs every job on the runner input, defaulting to ubuntu-latest`, () => {
    assert.match(text, /^ {6}runner:\n(?: {8}.*\n)*? {8}default: ubuntu-latest$/m);
    const runners = [...text.matchAll(/^ {4}runs-on: (.*)$/gm)].map((match) => match[1]);
    assert.ok(runners.length > 0);
    assert.deepEqual([...new Set(runners)], ['${{ inputs.runner }}']);
  });
}
