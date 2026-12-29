import test from 'node:test';
import assert from 'node:assert/strict';
import { STARTER_DECKS } from '../hanzi-cards-pwa/flashcards-data.js';
import { syllables } from '../hanzi-cards-pwa/pitch.js';

test('Survival phrases: no repeats, and one pinyin syllable per character so Say it works', () => {
  const { words } = STARTER_DECKS.find(d => d.deck === 'Survival phrases');
  assert.equal(new Set(words.map(w => w.hanzi)).size, words.length);
  for(const w of words){
    const s = syllables(w.hanzi, w.pinyin);
    assert.ok(s && s.length === [...w.hanzi].length, `${w.hanzi} ${w.pinyin}`);
    assert.ok(w.meaning && w.literal, w.hanzi);
  }
});
