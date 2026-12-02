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
    const map = new Map();
    let skipped = 0;

    // Blank lines are skipped; a line of spaces is not, because `   ` may be the
    // whole password and trimming is exactly what hid it before. CR-only
    // exports are split too, or the entire file becomes one entry.
    const lines = text.split(/\r\n|\r|\n/).filter((line) => line && !line.trimStart().startsWith('#'));

    const delimiter = detectDialect(lines);

    // `counted` is false for a reading inferred from a line (the unquoted form),
    // so an inference never inflates the "reused" signal on a password that was
    // written down once.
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

    for (const line of lines) {
      let password = line;
      let label = '';

      if (delimiter) {
        const parts = splitDelimited(line, delimiter);
        if (isHeaderRow(parts)) continue;
        if (parts.length >= 2 && parts[parts.length - 1]) {
          password = parts[parts.length - 1];
          label = parts
            .slice(0, -1)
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

    const all = Array.from(map.values());
    return {
      entries: all.slice(0, MAX_PASSWORDS),
      skipped,
      truncated: all.length > MAX_PASSWORDS,
      dropped: Math.max(0, all.length - MAX_PASSWORDS),
      unquoted: all.filter((entry) => entry.labels.some((label) => label.endsWith('unquoted'))).length,
    };
  }

  const api = { MAX_PASSWORDS, parsePasswords, detectDialect, splitDelimited, stripQuotes };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BreachbeamParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
