// Submits contact and feedback forms to the same-origin, rate-limited message endpoint.
document.querySelectorAll('[data-contact-form]').forEach((form) => {
  const status = form.querySelector('[data-form-status]');
  const submitButton = form.querySelector('button[type="submit"]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    status.textContent = '';
    status.removeAttribute('data-state');
    submitButton.disabled = true;

    const formData = new FormData(form);
    const payload = {
      kind: form.dataset.contactKind,
      name: formData.get('name'),
      email: formData.get('email'),
      subject: formData.get('subject'),
      message: formData.get('message'),
      website: formData.get('website'),
    };

    try {
      const response = await fetch('/api/contact/messages', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Your message could not be submitted.');
      status.dataset.state = 'success';
      status.textContent = `${result.message} Reference: ${result.reference}`;
      form.reset();
    } catch (error) {
      status.dataset.state = 'error';
      status.textContent = error.message || 'We could not send your message. Please try again.';
    } finally {
      submitButton.disabled = false;
    }
  });
});
