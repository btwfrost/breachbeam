/* ==========================================================================
   Breachbeam — password-list parsing.

   Pure functions, no DOM: `scripts/test-parser.mjs` imports this file directly
   under Node, and the page loads it as a classic script before `app.js`. It is
   the only part of the scanner that decides what a password is, so it is the
   part that has to be testable.
   ========================================================================== */
(function (root) {
  'use strict';

  // Per scan. Each password is a range request unless another one in the same
  // list shares its five-character prefix, so this is the real cost ceiling:
  // 5,000 keeps a large export checkable in a couple of minutes while the page
  // stays responsive and the API sees one request per unique prefix.
  const MAX_PASSWORDS = 5000;

  /** The trimmed, unquoted reading of a value, or the value itself. */
  function stripQuotes(value) {
    const trimmed = value.trim();
    if (trimmed.length > 1) {
      const first = trimmed[0];
      const last = trimmed[trimmed.length - 1];
      if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
        return trimmed.slice(1, -1);
      }
    }
    return trimmed;
  }

  /** Quote-aware split, so `"smith, jane",hunter2` keeps its comma. */
  function splitDelimited(line, delimiter) {
    const values = [];
    let value = '';
    let quoted = false;

    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      if (quoted) {
        if (char === '"' && line[index + 1] === '"') {
          value += '"';
          index += 1;
        } else if (char === '"') {
          quoted = false;
        } else {
          value += char;
        }
      } else if (char === '"') {
        quoted = true;
      } else if (char === delimiter) {
        values.push(value);
        value = '';
      } else {
        value += char;
      }
    }
    values.push(value);
    // Values are returned exactly as written. Quotes are syntax and are consumed
    // above, but padding around a field is not: `, hunter2` may be a password
    // with a leading space, and trimming it here would hash a different string.
    return values;
  }

  /**
   * Decide once whether the input is a delimited export or a plain list.
   *
   * Counting lines that merely contain a comma was too generous: a list of
   * passphrases like `correct,horse,battery,staple` mostly contains commas, and
   * every one of them would be cut at a comma and the fragment checked instead
   * of the password. A delimiter now has to appear on *every* sampled line and
   * split every line into the same number of columns — the shape an export has
   * and a list of passphrases rarely does. Without a header row, two columns
   * need five agreeing lines and three or more need three, so a short list that
   * happens to have matching commas is still read as passwords.
   */
  function detectDialect(lines) {
    const sample = lines.slice(0, 60);
    if (!sample.length) return null;

    let best = null;

    for (const delimiter of ['\t', ',', ';', '|']) {
      if (!sample.every((line) => line.includes(delimiter))) continue;

      const rows = sample.map((line) => splitDelimited(line, delimiter));
      const columns = rows[0].length;
      if (columns < 2) continue;

      const shaped = rows.every((row) => row.length === columns);
      if (!shaped) continue;

      // No password column at all: `site,user,` on every line is not something
      // this tool can check, and treating it as CSV would check empty strings.
      if (!rows.some((row) => row[row.length - 1] !== '')) continue;

      const header = isHeaderRow(rows[0]);
      const minimum = header ? 1 : columns >= 3 ? 3 : 5;
      if (sample.length < minimum) continue;

      const score = (header ? 100 : 0) + columns * 10 + sample.length;
      if (!best || score > best.score) best = { delimiter, score };
    }

    return best ? best.delimiter : null;
  }

  function isHeaderRow(parts) {
    if (parts.length < 2) return false;
    const last = parts[parts.length - 1].toLowerCase();
    return last === 'password' || last === 'passwd' || last === 'pass';
  }

  // Field names that hold a password in the JSON exports password managers
  // write. Only these keys are read as passwords: a JSON file is full of other
  // strings, and guessing which one is a secret would be worse than refusing.
  const PASSWORD_KEYS = new Set(['password', 'pass', 'passwd', 'pwd', 'passphrase']);

  // Keys whose value makes a usable label for a row.
  const LABEL_KEYS = ['name', 'title', 'username', 'url', 'domain', 'account', 'site'];

  /** Header cells that name the password column, in a delimited export. */
  function passwordHeaderIndex(parts) {
    return parts.findIndex((part) => {
      const cell = part.trim().toLowerCase();
      return cell === 'password' || cell === 'passwd' || cell === 'pass' || cell === 'pwd' || cell === 'password1';
    });
  }

  /**
   * A shared collector, so the text and JSON readers dedupe the same way.
   *
   * `counted` is false for a reading inferred from a line (the unquoted form),
   * so an inference never inflates the "reused" signal on a password that was
   * written down once.
   */
  function makeCollector() {
    const map = new Map();

    const add = (password, label, counted = true) => {
      if (!password || password.length > 256) return false;
      const existing = map.get(password);
      if (existing) {
        if (counted) existing.occurrences += 1;
        if (label && existing.labels.length < 4 && !existing.labels.includes(label)) {
          existing.labels.push(label);
        }
      } else {
        map.set(password, { password, labels: label ? [label] : [], occurrences: counted ? 1 : 0 });
      }
      return true;
    };

    const finish = (skipped, format, protectedCount = 0) => {
      const all = Array.from(map.values());
      return {
        entries: all.slice(0, MAX_PASSWORDS),
        skipped,
        truncated: all.length > MAX_PASSWORDS,
        dropped: Math.max(0, all.length - MAX_PASSWORDS),
        unquoted: all.filter((entry) => entry.labels.some((label) => label.endsWith('unquoted'))).length,
        format,
        protected: protectedCount,
      };
    };

    return { add, finish };
  }

  /**
   * Read the JSON a password manager exports.
   *
   * Bitwarden writes `{ items: [{ name, login: { username, password } }] }`,
   * 1Password's newer JSON is a tree of vaults and items, and plenty of people
   * keep a plain `[{"name": "GitHub", "password": "…"}]` of their own. Rather
   * than special-case each product, this walks the tree and takes the value of
   * any `password`/`pass`/`passwd`/`pwd`/`passphrase` key, using nearby name,
   * title, username or url keys as the label. A top-level array of strings is
   * read as passwords, which is what a hand-written list looks like.
   *
   * Returns null when the text is not JSON, so the caller falls back to text.
   */
  function jsonPasswords(text) {
    const source = text.trimStart();
    if (source[0] !== '{' && source[0] !== '[') return null;

    let data;
    try {
      data = JSON.parse(source);
    } catch {
      return null;
    }

    const { add, finish } = makeCollector();
    let skipped = 0;
    let visited = 0;

    const labelOf = (object) => {
      const parts = [];
      for (const key of LABEL_KEYS) {
        const value = object[key];
        if (typeof value !== 'string') continue;
        const clean = value.trim();
        if (!clean || parts.includes(clean)) continue;
        parts.push(clean);
        if (parts.length === 2) break;
      }
      return parts.join(' · ');
    };

    const take = (password, label) => {
      if (!add(password, label)) skipped += 1;
    };

    const walk = (node, label, depth) => {
      if (!node || depth > 24 || visited > 200000) return;
      visited += 1;

      if (Array.isArray(node)) {
        for (const item of node) {
          // A bare array of strings at the top is a password list.
          if (typeof item === 'string' && !label && depth === 0) take(item, '');
          else walk(item, label, depth + 1);
        }
        return;
      }
      if (typeof node !== 'object') return;

      // The outermost usable label wins: a login's username should not replace
      // the name of the item it belongs to.
      const own = label || labelOf(node);
      for (const [key, value] of Object.entries(node)) {
        if (typeof value === 'string') {
          if (PASSWORD_KEYS.has(key.toLowerCase())) take(value, own);
        } else if (Array.isArray(value) && /pass(word)?s?|secrets?/i.test(key)) {
          for (const item of value) {
            if (typeof item === 'string') take(item, own);
            else walk(item, own, depth + 1);
          }
        } else {
          walk(value, own, depth + 1);
        }
      }
    };

    walk(data, '', 0);
    return finish(skipped, 'json');
  }

  // XML entities that appear in a KeePass export. `&amp;` in a password has to
  // become `&`, or the hash is of a string nobody ever used.
  const XML_ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

  function decodeXml(value) {
    return value.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, entity) => {
      if (entity[0] === '#') {
        const code = entity[1] === 'x' || entity[1] === 'X'
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      return XML_ENTITIES[entity.toLowerCase()] || match;
    });
  }

  /**
   * Read a KeePass 2 XML export.
   *
   * KeePass writes every field as a `<String>` of `<Key>` and `<Value>` pairs
   * inside an `<Entry>`, with the password under the key `Password`. The file is
   * read with a regular expression rather than DOMParser because this file also
   * runs under Node for its tests, and because it must never treat the input as
   * anything it can execute. Entry names, usernames and URLs become the label.
   *
   * Only a complete export is treated as XML: a truncated or otherwise broken
   * file returns null, so the caller falls back to reading it as plain text.
   * Values marked `Protected="True"` are encrypted with the database key and are
   * counted instead of being hashed as base64 noise.
   */
  function xmlPasswords(text) {
    const source = text.trimStart();
    if (source[0] !== '<') return null;
    if (!/<KeePassFile[\s>]/.test(source) || !/<\/KeePassFile>/.test(source)) return null;

    const { add, finish } = makeCollector();
    let skipped = 0;
    let protectedCount = 0;
    let passwordsSeen = 0;

    // History keeps old versions of an entry; checking them would report
    // passwords the visitor replaced years ago.
    const body = source.replace(/<History>[\s\S]*?<\/History>/g, '');
    const entryPattern = /<Entry[\s>][\s\S]*?<\/Entry>/g;
    const pairPattern = /<Key>([^<]*)<\/Key>\s*<Value([^>]*)>([\s\S]*?)<\/Value>/g;

    for (const entry of body.match(entryPattern) || []) {
      const fields = {};
      for (const pair of entry.matchAll(pairPattern)) {
        const key = decodeXml(pair[1].trim()).toLowerCase();
        // The first value wins: KeePass can repeat a key inside one entry.
        if (!fields[key]) {
          fields[key] = { value: pair[3], isProtected: /protected\s*=\s*["']true["']/i.test(pair[2]) };
        }
      }
      if (!fields.password) continue;
      passwordsSeen += 1;

      if (fields.password.isProtected) {
        protectedCount += 1;
        continue;
      }

      const label = [fields.title, fields.username, fields.url]
        .filter(Boolean)
        .map((field) => decodeXml(field.value).trim())
        .filter(Boolean)
        .filter((value, index, list) => list.indexOf(value) === index)
        .slice(0, 2)
        .join(' · ');

      if (!add(decodeXml(fields.password.value), label)) skipped += 1;
    }

    if (!passwordsSeen) return null;
    return finish(skipped, 'xml', protectedCount);
  }

  /**
   * Parse without ever rewriting a password.
   *
   * This used to trim every line and strip wrapping quotes before hashing, so
   * ` hunter2 ` was looked up as `hunter2`. When the trimmed form is clean and
   * the real one is breached, the visitor is told the wrong thing — the worst
   * failure this tool can have. Each password is now hashed exactly as written,
   * and the trimmed/unquoted reading is checked *as well* when it differs, so a
   * padded or quoted export cannot hide a breach either way.
   */
  function parsePasswords(text) {
    const fromJson = jsonPasswords(text);
    if (fromJson) return fromJson;

    const fromXml = xmlPasswords(text);
    if (fromXml) return fromXml;

    const { add, finish } = makeCollector();
    let skipped = 0;

    // Blank lines are skipped; a line of spaces is not, because `   ` may be the
    // whole password and trimming is exactly what hid it before. CR-only
    // exports are split too, or the entire file becomes one entry.
    const lines = text.split(/\r\n|\r|\n/).filter((line) => line && !line.trimStart().startsWith('#'));

    const delimiter = detectDialect(lines);

    // Where the password sits in a delimited export. Taking the last column was
    // wrong for LastPass and Dashlane, whose password column is followed by
    // notes, grouping and a favourite flag — the tool was hashing `0`. A header
    // row decides the column whenever it names one; without a header the last
    // column is still the best guess.
    let passwordColumn = -1;
    let headerSeen = false;

    for (const line of lines) {
      let password = line;
      let label = '';

      if (delimiter) {
        const parts = splitDelimited(line, delimiter);
        if (!headerSeen) {
          headerSeen = true;
          const named = passwordHeaderIndex(parts);
          if (named >= 0) {
            passwordColumn = named;
            continue;
          }
        }
        const at = passwordColumn >= 0 ? passwordColumn : parts.length - 1;
        if (parts.length >= 2 && parts[at]) {
          password = parts[at];
          label = parts
            .filter((_, index) => index !== at)
            .map((part) => part.trim())
            .filter(Boolean)
            .join(' · ');
        }
      }

      if (!add(password, label)) {
        skipped += 1;
        continue;
      }

      const unwrapped = stripQuotes(password);
      if (unwrapped !== password) add(unwrapped, label ? `${label} · unquoted` : 'unquoted', false);
    }

    return finish(skipped, delimiter ? 'csv' : 'list');
  }

  const api = { MAX_PASSWORDS, parsePasswords, detectDialect, splitDelimited, stripQuotes };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BreachbeamParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
