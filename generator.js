/* Password and passphrase generator. Everything happens in this page:
   crypto.getRandomValues is the only source of randomness, and nothing is sent
   anywhere. The EFF word list is fetched once, and only when passphrase mode is
   opened, so the page stays small for the common case.

   Picking `chars[random % length]` would bias the result toward the first
   characters of the pool, so the draw uses rejection sampling instead. */
'use strict';

(function () {
  const out = document.getElementById('gen-output');
  if (!out) return;

  const lengthInput = document.getElementById('gen-length');
  const lengthLabel = document.getElementById('gen-length-value');
  const wordsInput = document.getElementById('gen-words');
  const wordsLabel = document.getElementById('gen-words-value');
  const separator = document.getElementById('gen-separator');
  const copyButton = document.getElementById('gen-copy');
  const againButton = document.getElementById('gen-again');
  const bitsLabel = document.getElementById('gen-bits');
  const meterFill = document.getElementById('gen-meter-fill');
  const meterLabel = document.getElementById('gen-meter-label');

  const passwordControls = document.getElementById('gen-password-controls');
  const passphraseControls = document.getElementById('gen-passphrase-controls');
  const passwordNote = document.getElementById('gen-note-password');
  const passphraseNote = document.getElementById('gen-note-passphrase');
  const modePassword = document.getElementById('gen-mode-password');
  const modePassphrase = document.getElementById('gen-mode-passphrase');

  const WORDLIST_URL = '/assets/eff-wordlist.js';
  const WORDLIST_FAILED = 'The word list did not load. Reload the page to try again.';

  const AMBIGUOUS = /[Il1O0o|`'"]/g;
  const SETS = {
    lower: 'abcdefghijklmnopqrstuvwxyz',
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    digits: '0123456789',
    symbols: '!@#$%^&*()-_=+[]{};:,.?/',
  };

  let mode = 'password';
  let wordList = null;
  let loading = null;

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

  /** One draw per word, so every word is equally likely and order matters. */
  function generatePassphrase() {
    const count = Math.min(10, Math.max(4, Number(wordsInput.value) || 6));
    const chosen = [];
    for (let i = 0; i < count; i += 1) chosen.push(wordList[randomIndex(wordList.length)]);
    return {
      text: chosen.join(separator.value),
      bits: Math.round(count * Math.log2(wordList.length)),
    };
  }

  function strength(bits, size) {
    if (size < 8) return { label: 'too short', width: 12, tone: 'bad' };
    if (bits < 50) return { label: 'weak', width: 30, tone: 'bad' };
    if (bits < 70) return { label: 'fair', width: 55, tone: 'warn' };
    if (bits < 90) return { label: 'strong', width: 80, tone: 'ok' };
    return { label: 'excellent', width: 100, tone: 'ok' };
  }

  function paint(text, bits, size) {
    out.textContent = text;
    bitsLabel.textContent = `${bits} bits`;
    const verdict = strength(bits, size);
    meterFill.style.width = `${verdict.width}%`;
    meterFill.dataset.tone = verdict.tone;
    meterLabel.textContent = verdict.label;
  }

  function blank(text) {
    out.textContent = text;
    bitsLabel.textContent = '—';
    meterFill.style.width = '0%';
    meterFill.dataset.tone = 'bad';
    meterLabel.textContent = '—';
  }

  function loadWords() {
    if (wordList) return Promise.resolve(wordList);
    if (loading) return loading;
    loading = new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = WORDLIST_URL;
      script.async = true;
      script.onload = () => {
        wordList = Array.isArray(globalThis.BREACHBEAM_WORDS) ? globalThis.BREACHBEAM_WORDS : [];
        resolve(wordList);
      };
      script.onerror = () => {
        wordList = [];
        resolve(wordList);
      };
      document.head.append(script);
    });
    return loading;
  }

  function renderPassphrase() {
    wordsLabel.textContent = String(wordsInput.value);

    if (!wordList) {
      blank('Loading the word list…');
      loadWords().then(() => {
        if (mode === 'passphrase') render();
      });
      return;
    }

    if (!wordList.length) {
      blank(WORDLIST_FAILED);
      return;
    }

    const result = generatePassphrase();
    paint(result.text, result.bits, 64);
  }

  function render() {
    if (mode === 'passphrase') {
      renderPassphrase();
      return;
    }

    const size = length();
    lengthLabel.textContent = String(size);

    const allowed = pool();
    if (!allowed) {
      blank('Select at least one character type.');
      return;
    }

    const password = generate();
    paint(password, Math.round(size * Math.log2(allowed.length)), size);
  }

  function setMode(next) {
    mode = next;
    const passphrase = next === 'passphrase';

    modePassword.classList.toggle('is-active', !passphrase);
    modePassphrase.classList.toggle('is-active', passphrase);
    modePassword.setAttribute('aria-pressed', String(!passphrase));
    modePassphrase.setAttribute('aria-pressed', String(passphrase));

    passwordControls.hidden = passphrase;
    passphraseControls.hidden = !passphrase;
    passwordNote.hidden = passphrase;
    passphraseNote.hidden = !passphrase;
    out.setAttribute('aria-label', passphrase ? 'Generated passphrase' : 'Generated password');

    render();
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

  modePassword.addEventListener('click', () => setMode('password'));
  modePassphrase.addEventListener('click', () => setMode('passphrase'));

  lengthInput.addEventListener('input', render);
  wordsInput.addEventListener('input', render);
  separator.addEventListener('change', render);
  document.querySelectorAll('#gen-options input').forEach((box) => {
    box.addEventListener('change', render);
  });
  copyButton.addEventListener('click', copy);
  againButton.addEventListener('click', render);

  render();
})();
