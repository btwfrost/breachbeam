/* ==========================================================================
   Breachbeam — email breach check.

   The password scanner never leaves the tab. An address cannot be checked that
   way, so this one lookup posts to our own function, which forwards it to Have
   I Been Pwned. Nothing is stored on either side.
   ========================================================================== */
'use strict';

(function () {
  const form = document.getElementById('email-form');
  if (!form) return;

  const input = document.getElementById('email-input');
  const submit = document.getElementById('email-submit');
  const status = document.getElementById('email-status');
  const list = document.getElementById('email-results');

  const fmt = (n) => Number(n).toLocaleString('en-US');

  /* Turnstile writes a hidden field, but it can be replaced when the widget
     refreshes, so fall back to asking the widget directly. */
  const challengeToken = () => {
    const field = form.querySelector('input[name="cf-turnstile-response"]');
    if (field && field.value) return field.value;
    if (window.turnstile && typeof window.turnstile.getResponse === 'function') {
      try {
        return window.turnstile.getResponse() || '';
      } catch {
        return '';
      }
    }
    return '';
  };

  const resetChallenge = () => {
    if (window.turnstile && typeof window.turnstile.reset === 'function') {
      try {
        window.turnstile.reset();
      } catch {
        /* widget not rendered yet */
      }
    }
  };

  function setStatus(message, tone) {
    status.textContent = message || '';
    status.classList.toggle('alert--info', tone === 'info');
    status.hidden = !message;
  }

  function clearResults() {
    list.replaceChildren();
    list.hidden = true;
  }

  function setBusy(busy) {
    submit.disabled = busy;
    submit.textContent = busy ? 'Checking…' : 'Check address';
    form.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function formatDate(value) {
    if (!value) return '';
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  function renderBreach(breach) {
    const item = document.createElement('li');
    item.className = 'breach';

    const top = document.createElement('div');
    top.className = 'breach__top';

    const title = document.createElement('span');
    title.className = 'breach__title';
    title.textContent = breach.title || breach.name || 'Breach';

    const meta = document.createElement('span');
    meta.className = 'breach__meta';
    const bits = [];
    if (breach.date) bits.push(formatDate(breach.date));
    if (breach.pwnCount) bits.push(`${fmt(breach.pwnCount)} accounts`);
    if (!breach.verified) bits.push('unverified');
    meta.textContent = bits.join(' · ');

    top.append(title, meta);
    item.appendChild(top);

    if (breach.domain) {
      const domain = document.createElement('span');
      domain.className = 'breach__meta';
      domain.textContent = breach.domain;
      item.appendChild(domain);
    }

    if (Array.isArray(breach.dataClasses) && breach.dataClasses.length) {
      const classes = document.createElement('div');
      classes.className = 'breach__classes';
      for (const entry of breach.dataClasses) {
        const chip = document.createElement('span');
        chip.className = 'breach__class';
        chip.textContent = entry;
        classes.appendChild(chip);
      }
      item.appendChild(classes);
    }

    return item;
  }

  function renderResult(data) {
    const breaches = data.breaches || [];
    clearResults();

    if (!breaches.length) {
      setStatus(
        'No breaches are recorded for that address. That is good news, not a guarantee — only publicly disclosed breaches are indexed.',
        'info'
      );
      return;
    }

    const total = breaches.length;
    setStatus(
      `${total} ${total === 1 ? 'breach is' : 'breaches are'} linked to that address. Change any password you still use on those sites, and turn on two-factor authentication.`,
      ''
    );

    const fragment = document.createDocumentFragment();
    for (const breach of breaches) fragment.appendChild(renderBreach(breach));
    list.replaceChildren(fragment);
    list.hidden = false;

    if (data.truncated) {
      const more = document.createElement('p');
      more.className = 'micro';
      more.textContent = 'Showing the most recent breaches only.';
      list.after(more);
    }
  }

  const MESSAGES = {
    email_check_not_configured:
      'Email checking is not switched on for this deployment yet. The password scanner works fully — for an address, write to hello@breachbeam.com.',
    email_check_unavailable:
      'Email checking is temporarily unavailable. Nothing was stored — please try again later.',
    rate_limited: 'That is a lot of checks in a short time. Wait a few minutes and try again.',
    upstream_rate_limited: 'The breach service is busy. Try again in a few minutes.',
    invalid_email: 'That does not look like an email address.',
    upstream_error: 'The breach service did not answer properly. Try again shortly.',
    upstream_unreachable: 'The breach service could not be reached. Try again shortly.',
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const email = input.value.trim();
    if (!email || !input.checkValidity()) {
      setStatus('Enter a full email address, like you@example.com.', '');
      input.focus();
      return;
    }

    clearResults();
    setStatus('Checking…', 'info');
    setBusy(true);

    try {
      const response = await fetch('/api/email', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'cf-turnstile-response': challengeToken(),
        },
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        body: JSON.stringify({ email }),
      });

      let data = {};
      try {
        data = await response.json();
      } catch {
        data = {};
      }

      if (response.ok) {
        renderResult(data);
        return;
      }

      if (response.status === 403) {
        resetChallenge();
        setStatus('Verification failed. Reload the page and try once more.', '');
        return;
      }

      setStatus(MESSAGES[data.error] || 'The check did not complete. Try again shortly.', '');
    } catch {
      setStatus(MESSAGES.upstream_unreachable, '');
    } finally {
      setBusy(false);
    }
  });
})();
