/* Breachbeam generator core.

   Pure functions over crypto.getRandomValues, shared by the extension popup and
   the Node tests. No DOM, no network, no storage: the caller decides what to do
   with the string. Rejection sampling keeps every index equally likely — the
   `random % pool.length` shortcut is biased toward the start of the pool. */
(function (root) {
  'use strict';

  const SETS = {
    lower: 'abcdefghijklmnopqrstuvwxyz',
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    digits: '0123456789',
    symbols: '!@#$%^&*()-_=+[]{};:,.?/',
  };

  const AMBIGUOUS = /[Il1O0o|`'"]/g;

  function cryptoSource() {
    const source = root.crypto || (typeof globalThis !== 'undefined' ? globalThis.crypto : null);
    if (!source || typeof source.getRandomValues !== 'function') {
      throw new Error('crypto.getRandomValues is unavailable');
    }
    return source;
  }

  /** Uniform integer in [0, max). Returns 0 for a non-positive max. */
  function randomIndex(max) {
    if (!Number.isFinite(max) || max <= 0) return 0;
    const limit = Math.floor(0x100000000 / max) * max;
    const buffer = new Uint32Array(1);
    let value;
    do {
      cryptoSource().getRandomValues(buffer);
      value = buffer[0];
    } while (value >= limit);
    return value % max;
  }

  function shuffle(list) {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = randomIndex(i + 1);
      const swap = list[i];
      list[i] = list[j];
      list[j] = swap;
    }
    return list;
  }

  function clamp(value, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return min;
    return Math.min(max, Math.max(min, Math.round(number)));
  }

  function strip(text) {
    return text.replace(AMBIGUOUS, '');
  }

  function poolFor(sets, avoidAmbiguous) {
    const chosen = Object.keys(SETS).filter((key) => sets && sets[key]);
    const pools = chosen.map((key) => (avoidAmbiguous ? strip(SETS[key]) : SETS[key]));
    return { chosen, pools, pool: pools.join('') };
  }

  /**
   * Random password.
   * @param {{length?: number, sets?: Record<string, boolean>, avoidAmbiguous?: boolean}} options
   * @returns {{password: string, bits: number}}
   */
  function generatePassword(options) {
    const settings = options || {};
    const size = clamp(settings.length === undefined ? 24 : settings.length, 8, 64);
    const sets =
      settings.sets === undefined
        ? { lower: true, upper: true, digits: true, symbols: true }
        : settings.sets;
    const { chosen, pools, pool } = poolFor(sets, Boolean(settings.avoidAmbiguous));
    if (!chosen.length || !pool.length) return { password: '', bits: 0 };

    const chars = [];
    // One from every chosen class, so a site that demands a digit gets one.
    for (const set of pools) {
      if (set && chars.length < size) chars.push(set[randomIndex(set.length)]);
    }
    while (chars.length < size) chars.push(pool[randomIndex(pool.length)]);

    return {
      password: shuffle(chars).join(''),
      bits: Math.round(size * Math.log2(pool.length)),
    };
  }

  /**
   * Random passphrase, one word per draw.
   * @param {{words?: number, separator?: string, wordList?: string[]}} options
   * @returns {{password: string, bits: number}}
   */
  function generatePassphrase(options) {
    const settings = options || {};
    const list = Array.isArray(settings.wordList) ? settings.wordList.filter(Boolean) : [];
    if (list.length < 2) return { password: '', bits: 0 };

    const count = clamp(settings.words === undefined ? 6 : settings.words, 4, 10);
    const separator = typeof settings.separator === 'string' ? settings.separator : '-';
    const chosen = [];
    for (let i = 0; i < count; i += 1) chosen.push(list[randomIndex(list.length)]);

    return {
      password: chosen.join(separator),
      bits: Math.round(count * Math.log2(list.length)),
    };
  }

  /** Same wording the site uses, so the two tools never disagree. */
  function strengthLabel(bits, size) {
    if (size < 8) return { label: 'too short', width: 12, tone: 'bad' };
    if (bits < 50) return { label: 'weak', width: 30, tone: 'bad' };
    if (bits < 70) return { label: 'fair', width: 55, tone: 'warn' };
    if (bits < 90) return { label: 'strong', width: 80, tone: 'ok' };
    return { label: 'excellent', width: 100, tone: 'ok' };
  }

  const api = {
    SETS,
    randomIndex,
    generatePassword,
    generatePassphrase,
    strengthLabel,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BreachbeamGenerator = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
