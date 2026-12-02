/* Popup wiring. Generation lives in core.js; this file only reads controls,
   paints the result and copies it. Nothing is stored and nothing is sent. */
(function () {
  'use strict';

  const gen = globalThis.BreachbeamGenerator;
  const words = globalThis.BREACHBEAM_WORDS || [];
  const el = (id) => document.getElementById(id);

  const out = el('out');
  const bits = el('bits');
  const verdict = el('verdict');
  const fill = el('meter-fill');
  const status = el('status');
  const copyButton = el('copy');

  if (!gen) {
    out.textContent = 'The generator failed to load. Reload the popup.';
    return;
  }

  const state = { mode: 'password', last: '' };

  const lengthInput = el('length');
  const lengthLabel = el('length-value');
  const wordsInput = el('words');
  const wordsLabel = el('words-value');
  const separator = el('separator');
  const ambiguous = el('ambiguous');
  const setBoxes = Array.from(document.querySelectorAll('#sets input[data-set]'));

  function readSets() {
    const sets = {};
    for (const box of setBoxes) sets[box.dataset.set] = box.checked;
    return sets;
  }

  function paint(result, fallback) {
    state.last = result.password;
    out.textContent = result.password || fallback;
    bits.textContent = result.password ? `${result.bits} bits` : '—';

    const strength = gen.strengthLabel(result.bits, result.password.length);
    verdict.textContent = result.password ? strength.label : '—';
    fill.style.width = result.password ? `${strength.width}%` : '0%';
    fill.dataset.tone = result.password ? strength.tone : 'bad';
  }

  function render() {
    status.textContent = '';

    if (state.mode === 'passphrase') {
      wordsLabel.textContent = String(wordsInput.value);
      paint(
        gen.generatePassphrase({
          words: Number(wordsInput.value),
          separator: separator.value,
          wordList: words,
        }),
        'No wordlist loaded.'
      );
      return;
    }

    lengthLabel.textContent = String(lengthInput.value);
    paint(
      gen.generatePassword({
        length: Number(lengthInput.value),
        sets: readSets(),
        avoidAmbiguous: ambiguous.checked,
      }),
      'Select at least one character type.'
    );
  }

  function setMode(mode) {
    state.mode = mode;
    const password = mode === 'password';
    el('mode-password').classList.toggle('is-active', password);
    el('mode-passphrase').classList.toggle('is-active', !password);
    el('mode-password').setAttribute('aria-pressed', String(password));
    el('mode-passphrase').setAttribute('aria-pressed', String(!password));
    el('password-controls').hidden = !password;
    el('passphrase-controls').hidden = password;
    out.setAttribute('aria-label', password ? 'Generated password' : 'Generated passphrase');
    render();
  }

  async function copy() {
    if (!state.last) return;
    try {
      await navigator.clipboard.writeText(state.last);
      status.textContent = 'Copied to clipboard.';
      copyButton.textContent = 'Copied';
      setTimeout(() => {
        copyButton.textContent = 'Copy';
      }, 1200);
    } catch {
      // Clipboard permission can be refused; select the text so Ctrl+C works.
      const range = document.createRange();
      range.selectNodeContents(out);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = 'Press Ctrl+C to copy the selected text.';
    }
  }

  el('mode-password').addEventListener('click', () => setMode('password'));
  el('mode-passphrase').addEventListener('click', () => setMode('passphrase'));
  el('again').addEventListener('click', render);
  copyButton.addEventListener('click', copy);

  for (const input of [lengthInput, wordsInput, separator, ambiguous, ...setBoxes]) {
    input.addEventListener('input', render);
    input.addEventListener('change', render);
  }

  // `r` regenerates when focus is not on a control that needs the key.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'r' && event.key !== 'R') return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    render();
  });

  render();
  copyButton.focus();
})();
