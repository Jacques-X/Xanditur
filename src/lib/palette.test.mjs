import test from 'node:test';
import assert from 'node:assert/strict';
import { fold, score, search } from './palette.js';

const items = [
  { title: 'Home', hint: 'Screen', rank: 0 },
  { title: 'Preżentazzjoni', hint: 'Screen', rank: 0 },
  { title: 'Settings: Aġġornamenti', hint: 'Settings', keywords: 'updates', rank: 2 },
  { title: 'Festa San Ġużepp', hint: 'Sekwenza · 12 slides', rank: 3 },
  { title: 'Kunċert', hint: 'Sekwenza · 3 slides', rank: 3 },
];

test('Maltese letters fold to plain ones', () => {
  assert.equal(fold('Ġużepp ċens żejt Ħamrun'), 'guzepp cens zejt hamrun');
});

test('plain typing finds Maltese titles', () => {
  assert.equal(search(items, 'guzepp')[0].title, 'Festa San Ġużepp');
  assert.equal(search(items, 'prezentazzjoni')[0].title, 'Preżentazzjoni');
  assert.equal(search(items, 'aggornamenti')[0].title, 'Settings: Aġġornamenti');
  assert.equal(search(items, 'kuncert')[0].title, 'Kunċert');
});

test('every typed word has to match; no match is null', () => {
  assert.equal(score(items[0], 'home xyz'), null);
  assert.equal(search(items, 'sekwenza 12').length, 1);
  assert.equal(search(items, 'zzz').length, 0);
});

test('an empty query lists everything by rank, then order', () => {
  assert.deepEqual(search(items, '').map((i) => i.title), items.map((i) => i.title));
  assert.equal(search(items, '', 2).length, 2);
});
