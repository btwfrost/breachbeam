#!/usr/bin/env node
/**
 * Parser tests. `parse.js` is a classic script that also exports for Node, so
 * this runs the exact code the browser runs — no copy, no shim, no DOM.
 *
 *   node scripts/test-parser.mjs
 */
import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { MAX_PASSWORDS, parsePasswords, splitDelimited } = require('../parse.js');

const passwords = (result) => result.entries.map((entry) => entry.password);
const byPassword = (result, password) => result.entries.find((entry) => entry.password === password);

test('a plain list keeps every byte it was given', () => {
  const result = parsePasswords('hunter2\n hunter2 \n"quoted"');
  assert.deepEqual(passwords(result), ['hunter2', ' hunter2 ', '"quoted"', 'quoted']);
  assert.equal(byPassword(result, 'quoted').labels[0], 'unquoted');
  assert.equal(result.unquoted, 2);
});

test('an unquoted reading never inflates the reused count', () => {
  const result = parsePasswords(' padded ');
  const unquoted = byPassword(result, 'padded');
  assert.equal(unquoted.occurrences, 0);
  assert.equal(byPassword(result, ' padded ').occurrences, 1);
});

test('the same password twice is one row with two occurrences', () => {
  const result = parsePasswords('hunter2\nhunter2');
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].occurrences, 2);
});

test('empty lines and comments are skipped, whitespace-only lines are not', () => {
  const result = parsePasswords('# a comment\n\n   \nhunter2\n  # indented comment');
  assert.deepEqual(passwords(result), ['   ', 'hunter2']);
  assert.equal(result.skipped, 0);
});

test('CR-only and CRLF line endings both split', () => {
  assert.deepEqual(passwords(parsePasswords('one\r\ntwo\r\n')), ['one', 'two']);
  assert.deepEqual(passwords(parsePasswords('one\rtwo\r')), ['one', 'two']);
});

test('a line longer than 256 characters is skipped and counted', () => {
  const result = parsePasswords(`${'a'.repeat(257)}\nshort`);
  assert.deepEqual(passwords(result), ['short']);
  assert.equal(result.skipped, 1);
});

test('a comma-heavy passphrase list is not mistaken for CSV', () => {
  const text = 'correct,horse,battery,staple\nTr0ub4dor&3,again\nNuMb3r,Two\nlast,one';
  const result = parsePasswords(text);
  assert.deepEqual(passwords(result), [
    'correct,horse,battery,staple',
    'Tr0ub4dor&3,again',
    'NuMb3r,Two',
    'last,one',
  ]);
  assert.equal(result.entries[0].labels.length, 0);
});

test('two columns with no header need five agreeing lines', () => {
  const threeLines = parsePasswords('site,user\none,two\nthree,four');
  assert.deepEqual(passwords(threeLines), ['site,user', 'one,two', 'three,four']);

  const fiveLines = parsePasswords('a.com,bob\nb.com,amy\nc.com,dan\nd.com,eve\ne.com,fay');
  assert.deepEqual(passwords(fiveLines), ['bob', 'amy', 'dan', 'eve', 'fay']);
  assert.equal(fiveLines.entries[0].labels[0], 'a.com');
});

test('a header row is proof, even for a short export', () => {
  const result = parsePasswords('site,user,password\na.com,bob, hunter2 \nc.com,amy,"Smith, Jane"');
  // The unquoted reading is inserted directly after the row it came from.
  assert.deepEqual(passwords(result), [' hunter2 ', 'hunter2', 'Smith, Jane']);
  assert.equal(byPassword(result, ' hunter2 ').labels[0], 'a.com · bob');
  assert.equal(byPassword(result, 'hunter2').labels[0], 'a.com · bob · unquoted');
});

test('rows that disagree on column count are not CSV', () => {
  const result = parsePasswords('site,user\nonly-one-column\nsite,user,extra');
  assert.deepEqual(passwords(result), ['site,user', 'only-one-column', 'site,user,extra']);
});

test('tab, semicolon and pipe exports are detected', () => {
  for (const delimiter of ['\t', ';', '|']) {
    const text = ['site', 'user', 'password'].join(delimiter) + `\na.com${delimiter}bob${delimiter}hunter2`;
    const result = parsePasswords(text);
    assert.deepEqual(passwords(result), ['hunter2'], `delimiter ${JSON.stringify(delimiter)}`);
  }
});

test('a delimiter on only some lines is not CSV', () => {
  const result = parsePasswords('a.com,bob\nplain password\nc.com,amy');
  assert.deepEqual(passwords(result), ['a.com,bob', 'plain password', 'c.com,amy']);
});

test('splitDelimited consumes quotes but not padding', () => {
  assert.deepEqual(splitDelimited('"smith, jane",hunter2', ','), ['smith, jane', 'hunter2']);
  assert.deepEqual(splitDelimited('a, hunter2 ', ','), ['a', ' hunter2 ']);
  assert.deepEqual(splitDelimited('"say ""hi""",x', ','), ['say "hi"', 'x']);
});

test('the 1,000-password cap reports what it dropped', () => {
  const text = Array.from({ length: MAX_PASSWORDS + 3 }, (_, index) => `pw${index}`).join('\n');
  const result = parsePasswords(text);
  assert.equal(result.entries.length, MAX_PASSWORDS);
  assert.equal(result.truncated, true);
  assert.equal(result.dropped, 3);
});

test('unquoted rows count toward the cap', () => {
  // Half the cap, each line producing two entries: the original and its
  // unquoted reading, so the total is just over the cap.
  const lines = Math.ceil(MAX_PASSWORDS / 2) + 10;
  const text = Array.from({ length: lines }, (_, index) => ` pw${index} `).join('\n');
  const result = parsePasswords(text);
  assert.equal(result.entries.length, MAX_PASSWORDS);
  assert.equal(result.truncated, true);
  assert.equal(result.dropped, lines * 2 - MAX_PASSWORDS);
  assert.equal(result.unquoted, lines);
});

test('an empty input parses to nothing', () => {
  const result = parsePasswords('');
  assert.equal(result.entries.length, 0);
  assert.equal(result.truncated, false);
  assert.equal(result.unquoted, 0);
});
