'use strict';

/* Contact form. Posts to the site's own Pages Function; no third-party calls. */
(() => {
  const form = document.getElementById('contact-form');
  if (!form) return;

  const status = document.getElementById('form-status');
  const submit = document.getElementById('form-submit');
  const fields = {
    name: document.getElementById('field-name'),
    email: document.getElementById('field-email'),
    topic: document.getElementById('field-topic'),
    message: document.getElementById('field-message'),
  };

  const setStatus = (message, tone) => {
    status.textContent = message;
    status.hidden = !message;
    status.className = tone ? `form-status form-status--${tone}` : 'form-status';
  };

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

  const clearInvalid = () => {
    form.querySelectorAll('[aria-invalid="true"]').forEach((node) => {
      node.removeAttribute('aria-invalid');
    });
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearInvalid();

    if (!form.reportValidity()) return;

    const payload = {
      name: fields.name.value.trim(),
      email: fields.email.value.trim(),
      topic: fields.topic.value,
      message: fields.message.value.trim(),
      consent: document.getElementById('field-consent').checked,
      website: document.getElementById('field-website').value,
    };

    if (payload.message.length < 10) {
      fields.message.setAttribute('aria-invalid', 'true');
      fields.message.focus();
      setStatus('Please add a little more detail (10 characters or more).', 'error');
      return;
    }

    submit.disabled = true;
    submit.textContent = 'Sending…';
    setStatus('');

    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'cf-turnstile-response': challengeToken(),
        },
        body: JSON.stringify(payload),
      });

      if (response.status === 403) {
        resetChallenge();
        setStatus('Verification failed. Reload the page and try once more.', 'error');
        return;
      }

      if (response.ok) {
        resetChallenge();
        form.reset();
        setStatus(
          'Message sent. You will get a reply at the address you gave, usually within two working days.',
          'ok'
        );
        return;
      }

      if (response.status === 503 || response.status === 404 || response.status === 405) {
        setStatus(
          'Email delivery is not available right now. Please write to hello@breachbeam.com instead.',
          'error'
        );
        return;
      }

      if (response.status === 429) {
        setStatus('Too many messages from this connection. Try again in ten minutes.', 'error');
        return;
      }

      let detail = '';
      try {
        const body = await response.json();
        detail = body && body.field ? body.field : '';
      } catch {
        detail = '';
      }
      if (detail && fields[detail]) {
        fields[detail].setAttribute('aria-invalid', 'true');
        fields[detail].focus();
      }
      setStatus('Could not send that. Check the fields and try once more.', 'error');
    } catch {
      setStatus(
        'Network trouble — the message did not send. Check your connection and try again.',
        'error'
      );
    } finally {
      submit.disabled = false;
      submit.textContent = 'Send message';
    }
  });
})();
