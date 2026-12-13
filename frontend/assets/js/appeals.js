// Shows only the signed-in member's moderation actions and single-appeal option.
const appealList = document.querySelector('[data-appeal-list]');
const appealStatus = document.querySelector('[data-appeal-status]');

function appendAppealText(parent, tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  parent.append(element);
  return element;
}

async function loadActions() {
  appealStatus.textContent = 'Loading decisions…';
  try {
    const response = await fetch('/api/safety/actions', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const result = await response.json();
    if (response.status === 401) {
      appealStatus.textContent = 'Sign in using the account that received the decision to view or appeal it.';
      return;
    }
    if (!response.ok) throw new Error(result.error || 'Your decisions could not be loaded.');
    renderActions(result.actions);
    appealStatus.textContent = `${result.actions.length} decision${result.actions.length === 1 ? '' : 's'} found.`;
  } catch (error) {
    appealStatus.textContent = error.message || 'Your decisions could not be loaded.';
  }
}

function renderActions(actions) {
  appealList.replaceChildren();
  if (!actions.length) {
    appendAppealText(appealList, 'p', 'admin-message-body', 'There are no moderation decisions on this account.');
    return;
  }
  actions.forEach((action) => {
    const card = document.createElement('article');
    card.className = 'admin-message-card';
    appendAppealText(card, 'h2', '', `${action.actionType.replace(/_/g, ' ')} · ${action.status}`);
    appendAppealText(card, 'p', 'admin-message-body', action.reason);
    appendAppealText(card, 'p', 'admin-message-meta',
      `Issued ${new Date(action.createdAt).toLocaleString()}${action.expiresAt ? ` · expires ${new Date(action.expiresAt).toLocaleString()}` : ''}`);
    if (action.appeal && action.appeal.status !== 'not_submitted') {
      appendAppealText(card, 'p', 'admin-message-body', `Your appeal: ${action.appeal.message}`);
      appendAppealText(card, 'p', 'admin-message-meta', `Appeal status: ${action.appeal.status}`);
      if (action.appeal.response) appendAppealText(card, 'p', 'admin-message-body', `Safety team response: ${action.appeal.response}`);
    } else if (action.status === 'active') {
      const form = document.createElement('form');
      form.className = 'admin-moderation-action';
      appendAppealText(form, 'label', '', 'Explain why you are appealing (20–2000 characters).');
      const textarea = document.createElement('textarea');
      textarea.name = 'message';
      textarea.minLength = 20;
      textarea.maxLength = 2000;
      textarea.required = true;
      textarea.rows = 4;
      form.append(textarea);
      const submit = appendAppealText(form, 'button', 'button button-outline', 'Submit appeal');
      submit.type = 'submit';
      const feedback = appendAppealText(form, 'p', 'admin-message-meta', '');
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        submit.disabled = true;
        try {
          const response = await fetch(`/api/safety/actions/${encodeURIComponent(action.id)}/appeal`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ message: textarea.value }),
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || 'Your appeal could not be submitted.');
          await loadActions();
        } catch (error) {
          feedback.textContent = error.message || 'Your appeal could not be submitted.';
          submit.disabled = false;
        }
      });
      card.append(form);
    }
    appealList.append(card);
  });
}

loadActions();
