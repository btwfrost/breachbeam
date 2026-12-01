/* Breach directory filters.
 *
 * Progressive enhancement: the cards are in the HTML, so with JavaScript off
 * every breach is still listed and readable. The form has no submit button —
 * Enter in the search box would otherwise reload the page — and the URL
 * parameters are honoured so a filtered view can be linked to.
 */
'use strict';

(function () {
  const form = document.getElementById('breach-filters');
  const list = document.getElementById('breach-list');
  if (!form || !list) return;

  const search = document.getElementById('breach-search');
  const year = document.getElementById('breach-year');
  const onlyPasswords = document.getElementById('breach-passwords');
  const count = document.getElementById('breach-count');
  const empty = document.getElementById('breach-empty');
  const cards = Array.from(list.querySelectorAll('[data-breach]'));
  const total = cards.length;

  function apply() {
    const term = search ? search.value.trim().toLowerCase() : '';
    const chosenYear = year ? year.value : '';
    const wantPasswords = Boolean(onlyPasswords && onlyPasswords.checked);
    let shown = 0;

    for (const card of cards) {
      const name = card.getAttribute('data-name') || '';
      const classes = card.getAttribute('data-classes') || '';
      const matches =
        (!term || name.includes(term) || classes.includes(term)) &&
        (!chosenYear || card.getAttribute('data-year') === chosenYear) &&
        (!wantPasswords || classes.includes('passwords'));

      card.classList.toggle('is-hidden', !matches);
      if (matches) shown += 1;
    }

    if (count) {
      count.textContent =
        shown === total ? `Showing all ${total} breaches.` : `Showing ${shown} of ${total} breaches.`;
    }
    if (empty) empty.hidden = shown !== 0;
  }

  form.addEventListener('input', apply);
  form.addEventListener('submit', (event) => event.preventDefault());

  const params = new URLSearchParams(window.location.search);
  if (search && params.get('q')) search.value = params.get('q');
  if (year && params.get('year')) year.value = params.get('year');
  if (onlyPasswords && params.get('passwords')) onlyPasswords.checked = true;

  apply();
})();
