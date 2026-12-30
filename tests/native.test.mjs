// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { findNative, clipName } from '../hanzi-cards-pwa/native.js';
import { syllables } from '../hanzi-cards-pwa/pitch.js';
import { STARTER_DECKS } from '../hanzi-cards-pwa/flashcards-data.js';

const dir = new URL('../hanzi-cards-pwa/', import.meta.url), j = JSON.parse(readFileSync(new URL('audio/index.json', dir)));
const index = { words: j.words, syllables: new Map(j.syllables.map(s => [s.replace('!', ''), !s.endsWith('!')])) };

test('a word finds its own recording, and one without a recording finds none', () => {
  assert.equal(clipName('nǚ'), 'nv3');
  assert.equal(findNative(index, '茶', 'chá').url, './audio/s-cha2.mp3');
  assert.equal(findNative(index, '外婆', 'wài pó').url, './audio/w-5916-5a46.mp3');
  assert.equal(findNative(index, '手机', 'shǒu jī').url, './audio/w-624b-673a.mp3');
  assert.equal(findNative(index, '了', 'le').url, './audio/s-le5.mp3');
  assert.equal(findNative(index, '高铁', 'gāo tiě'), null);
});
test('every recording a starter word points to exists', () => {
  let found = 0;
  for(const s of STARTER_DECKS) for(const w of s.words){ const n = findNative(index, w.hanzi, w.pinyin); if(n){ found++; assert.ok(existsSync(new URL(n.url, dir)), w.hanzi); } }
  assert.ok(found > 500);
});

test('every word in the index has its file', () => {
  for(const w of Object.keys(j.words)) assert.ok(existsSync(new URL(findNative(index, w, '').url, dir)), w);
});
test('without 儿, an r starts the next syllable', () => {
  assert.deepEqual(syllables('羊肉', 'yángròu').map(s => s.pinyin), ['yáng', 'ròu']);
  assert.deepEqual(syllables('女儿', 'nǚér').map(s => s.pinyin), ['nǚ', 'ér']);
});
