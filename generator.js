/* Password generator. Everything happens in this page: crypto.getRandomValues
   is the only source of randomness, and nothing is sent anywhere.

   Picking `chars[random % length]` would bias the result toward the first
   characters of the pool, so the draw uses rejection sampling instead. */
'use strict';

(function () {
  const out = document.getElementById('gen-output');
  if (!out) return;

  const lengthInput = document.getElementById('gen-length');
  const lengthLabel = document.getElementById('gen-length-value');
  const copyButton = document.getElementById('gen-copy');
  const againButton = document.getElementById('gen-again');
  const bitsLabel = document.getElementById('gen-bits');
  const meterFill = document.getElementById('gen-meter-fill');
  const meterLabel = document.getElementById('gen-meter-label');

  const AMBIGUOUS = /[Il1O0o|`'"]/g;
  const SETS = {
    lower: 'abcdefghijklmnopqrstuvwxyz',
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    digits: '0123456789',
    symbols: '!@#$%^&*()-_=+[]{};:,.?/',
  };

  const length = () => Number(lengthInput.value) || 24;

  function selectedSets() {
    return ['lower', 'upper', 'digits', 'symbols'].filter((key) => {
      const box = document.querySelector(`input[data-set="${key}"]`);
      return box && box.checked;
    });
  }

  /** Uniform integer in [0, max) with no modulo bias. */
  function randomIndex(max) {
    const limit = Math.floor(0x100000000 / max) * max;
    const buffer = new Uint32Array(1);
    let value;
    do {
      crypto.getRandomValues(buffer);
      value = buffer[0];
    } while (value >= limit);
    return value % max;
  }

  function characters(text) {
    return document.getElementById('gen-ambiguous') && document.getElementById('gen-ambiguous').checked
      ? text.replace(AMBIGUOUS, '')
      : text;
  }

  function pool() {
    const sets = selectedSets();
    if (!sets.length) return '';
    return characters(sets.map((key) => SETS[key]).join(''));
  }

  function shuffle(list) {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = randomIndex(i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  function generate() {
    const sets = selectedSets();
    if (!sets.length) return '';
    const size = length();
    const allowed = pool();
    const chars = [];

    // One from each chosen class, so every password passes sites that demand it.
    for (const key of sets) {
      const set = characters(SETS[key]);
      if (set && chars.length < size) chars.push(set[randomIndex(set.length)]);
    }
    while (chars.length < size) chars.push(allowed[randomIndex(allowed.length)]);

    return shuffle(chars.slice(0, size)).join('');
  }

  function strength(bits, size) {
    if (size < 8) return { label: 'too short', width: 12, tone: 'bad' };
    if (bits < 50) return { label: 'weak', width: 30, tone: 'bad' };
    if (bits < 70) return { label: 'fair', width: 55, tone: 'warn' };
    if (bits < 90) return { label: 'strong', width: 80, tone: 'ok' };
    return { label: 'excellent', width: 100, tone: 'ok' };
  }

  function render() {
    const size = length();
    lengthLabel.textContent = String(size);

    const allowed = pool();
    if (!allowed) {
      out.textContent = 'Select at least one character type.';
      bitsLabel.textContent = '—';
      meterFill.style.width = '0%';
      meterLabel.textContent = '—';
      meterFill.dataset.tone = 'bad';
      return;
    }

    const password = generate();
    out.textContent = password;

    const bits = Math.round(size * Math.log2(allowed.length));
    const verdict = strength(bits, size);
    bitsLabel.textContent = `${bits} bits`;
    meterFill.style.width = `${verdict.width}%`;
    meterFill.dataset.tone = verdict.tone;
    meterLabel.textContent = verdict.label;
  }

  async function copy() {
    const text = out.textContent;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copyButton.textContent = 'Copied';
      setTimeout(() => {
        copyButton.textContent = 'Copy';
      }, 1400);
    } catch {
      // Clipboard permission can be refused; select the text so Ctrl+C works.
      const range = document.createRange();
      range.selectNodeContents(out);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      copyButton.textContent = 'Press Ctrl+C';
    }
  }

  lengthInput.addEventListener('input', render);
  document.querySelectorAll('#gen-options input').forEach((box) => {
    box.addEventListener('change', render);
  });
  copyButton.addEventListener('click', copy);
  againButton.addEventListener('click', render);

  render();
})();
