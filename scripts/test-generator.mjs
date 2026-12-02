import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const gen = require('../extension/core.js');
require('../extension/wordlist.js');

const words = globalThis.BREACHBEAM_WORDS;
const ALL_SETS = { lower: true, upper: true, digits: true, symbols: true };
const FULL_POOL = gen.SETS.lower + gen.SETS.upper + gen.SETS.digits + gen.SETS.symbols;

test('the pool is the four published character classes', () => {
  assert.equal(gen.SETS.lower.length, 26);
  assert.equal(gen.SETS.upper.length, 26);
  assert.equal(gen.SETS.digits.length, 10);
  assert.ok(gen.SETS.symbols.length > 20);
});

test('a default password is 24 characters from the whole pool', () => {
  const { password, bits } = gen.generatePassword();
  assert.equal(password.length, 24);
  const pool = new Set(FULL_POOL);
  for (const char of password) assert.ok(pool.has(char), `unexpected character: ${char}`);
  assert.equal(bits, Math.round(24 * Math.log2(FULL_POOL.length)));
});

test('every requested class appears in every password', () => {
  for (let i = 0; i < 120; i += 1) {
    const { password } = gen.generatePassword({ length: 8, sets: ALL_SETS });
    assert.match(password, /[a-z]/, password);
    assert.match(password, /[A-Z]/, password);
    assert.match(password, /[0-9]/, password);
    assert.match(password, /[!@#$%^&*()\-_=+[\]{};:,.?/]/, password);
  }
});

test('length is clamped to the slider range', () => {
  assert.equal(gen.generatePassword({ length: 2, sets: ALL_SETS }).password.length, 8);
  assert.equal(gen.generatePassword({ length: 999, sets: ALL_SETS }).password.length, 64);
  assert.equal(gen.generatePassword({ length: 'abc', sets: ALL_SETS }).password.length, 8);
});

test('avoid look-alikes removes every ambiguous character', () => {
  for (let i = 0; i < 80; i += 1) {
    const { password } = gen.generatePassword({ length: 64, sets: ALL_SETS, avoidAmbiguous: true });
    assert.doesNotMatch(password, /[Il1O0o|`'"]/);
  }
});

test('no character class selected yields nothing, not a crash', () => {
  const result = gen.generatePassword({ sets: {} });
  assert.deepEqual(result, { password: '', bits: 0 });
});

test('500 generated passwords are all distinct', () => {
  const seen = new Set();
  for (let i = 0; i < 500; i += 1) seen.add(gen.generatePassword({ length: 16, sets: ALL_SETS }).password);
  assert.equal(seen.size, 500);
});

test('the wordlist is EFF’s 7,776 words, all lowercase', () => {
  assert.equal(words.length, 7776);
  assert.equal(new Set(words).size, 7776);
  for (const word of words) assert.match(word, /^[a-z]+(-[a-z]+)?$/);
});

test('a default passphrase is six random words joined by a hyphen', () => {
  const { bits } = gen.generatePassphrase({ wordList: words });
  // Counted with a dot separator: four EFF words contain a hyphen themselves.
  const { password } = gen.generatePassphrase({ separator: '.', wordList: words });
  assert.equal(password.split('.').length, 6);
  assert.equal(bits, Math.round(6 * Math.log2(words.length)));
});

test('passphrase words, separator and length follow the controls', () => {
  const { password } = gen.generatePassphrase({ words: 4, separator: ' ', wordList: words });
  assert.equal(password.split(' ').length, 4);
  const clampedHigh = gen.generatePassphrase({ words: 99, wordList: words }).password;
  assert.equal(clampedHigh.split('-').length, 10);
  const clampedLow = gen.generatePassphrase({ words: 1, separator: '.', wordList: words }).password;
  assert.equal(clampedLow.split('.').length, 4);
});

test('every passphrase word comes from the list', () => {
  const { password } = gen.generatePassphrase({ words: 8, separator: ' ', wordList: words });
  for (const word of password.split(' ')) assert.ok(words.includes(word), word);
});

test('a missing wordlist yields nothing, not a crash', () => {
  assert.deepEqual(gen.generatePassphrase({ wordList: [] }), { password: '', bits: 0 });
  assert.deepEqual(gen.generatePassphrase(), { password: '', bits: 0 });
});

test('randomIndex stays in range and covers it', () => {
  const seen = new Set();
  for (let i = 0; i < 3000; i += 1) {
    const value = gen.randomIndex(10);
    assert.ok(Number.isInteger(value) && value >= 0 && value < 10);
    seen.add(value);
  }
  assert.equal(seen.size, 10);
  assert.equal(gen.randomIndex(1), 0);
});

test('strength labels match the site’s thresholds', () => {
  assert.equal(gen.strengthLabel(100, 6).label, 'too short');
  assert.equal(gen.strengthLabel(40, 12).label, 'weak');
  assert.equal(gen.strengthLabel(60, 12).label, 'fair');
  assert.equal(gen.strengthLabel(80, 16).label, 'strong');
  assert.equal(gen.strengthLabel(157, 24).label, 'excellent');
});

test('the core never falls back to Math.random', () => {
  const source = readFileSync(new URL('../extension/core.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /Math\.random/);
  assert.match(source, /getRandomValues/);
});
