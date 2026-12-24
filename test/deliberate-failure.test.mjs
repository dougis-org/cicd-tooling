import { test } from 'node:test';

test('T1 deliberate failure', () => { throw new Error('remove me'); });
