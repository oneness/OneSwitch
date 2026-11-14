import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuery } from '../oneswitch@birkey.co/lib/query.js';

test('plain text is search mode', () => {
  assert.deepEqual(parseQuery('firefox'), { mode: 'search', value: 'firefox' });
});

test('leading > is command mode, > stripped and left-trimmed', () => {
  assert.deepEqual(parseQuery('>  ls -la'), { mode: 'command', value: 'ls -la' });
});

test('bare > is command mode with empty value', () => {
  assert.deepEqual(parseQuery('>'), { mode: 'command', value: '' });
});

test('? is no longer a mode — it is ordinary search text', () => {
  assert.deepEqual(parseQuery('?  gnome shell docs'), { mode: 'search', value: '?  gnome shell docs' });
});

test('bare ? is search mode with an empty-ish query', () => {
  assert.deepEqual(parseQuery('?'), { mode: 'search', value: '?' });
});
