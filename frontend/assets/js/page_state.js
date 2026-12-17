// Restores safe page scroll and form state without retaining sensitive fields.
(function installPageState(root) {
  const SCROLL_PREFIX = 'cgm:page-state:scroll:';
  const FORM_PREFIX = 'cgm:page-state:form:';
  const ENTRY_STATE_KEY = '__cgmPageEntryId';
  const MAX_AGE_MS = 24 * 60 * 60 * 1000;
  const BLOCKED_FIELD = /password|token|secret|identity|document|photo|file|verification|otp|auth|csrf|honeypot|website|birth|dob|phone|card|ssn/i;

  function hash(value) {
    let first = 2166136261;
    let second = 5381;
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      first = Math.imul(first ^ code, 16777619);
      second = Math.imul(second, 33) ^ code;
    }
    return `${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}`;
  }

  function isSafeFieldName(name) {
    return typeof name === 'string' && name.length > 0 && !BLOCKED_FIELD.test(name);
  }

  function isSafeControl(control) {
    if (!control || control.disabled || !isSafeFieldName(control.name)) return false;
    if (control.hasAttribute && control.hasAttribute('data-no-page-state')) return false;
    const tag = String(control.tagName || '').toLowerCase();
    if (tag === 'textarea' || tag === 'select') return true;
    if (tag !== 'input') return false;
    return ['text', 'email', 'search', 'url', 'number', 'checkbox', 'radio', 'tel']
      .includes(String(control.type || 'text').toLowerCase());
  }

  function controlIsUnchanged(control) {
    const type = String(control.type || '').toLowerCase();
    if (type === 'checkbox' || type === 'radio') return control.checked === control.defaultChecked;
    if (String(control.tagName || '').toLowerCase() === 'select') {
      const selected = [...control.options].find((option) => option.defaultSelected)
        || control.options[0];
      return control.value === (selected ? selected.value : '');
    }
    return control.value === control.defaultValue;
  }

  function formFieldNames(form) {
    return String(form.dataset.pageStateFields || '')
      .split(',')
      .map((name) => name.trim())
      .filter(isSafeFieldName);
  }

  function formValues(form) {
    const values = {};
    for (const name of formFieldNames(form)) {
      const controls = [...form.elements].filter((control) => control.name === name && isSafeControl(control));
      if (!controls.length) continue;

      const type = String(controls[0].type || '').toLowerCase();
      if (type === 'radio') {
        const selected = controls.find((control) => control.checked);
        values[name] = { type: 'radio', value: selected ? selected.value : '' };
      } else if (type === 'checkbox') {
        values[name] = controls.length === 1
          ? { type: 'checkbox', value: controls[0].checked }
          : { type: 'checkboxes', values: controls.filter((control) => control.checked).map((control) => control.value) };
      } else {
        values[name] = { type: 'value', value: controls[0].value };
      }
    }
    return values;
  }

  function restoreFormValues(form, values, touchedControls = new WeakSet()) {
    for (const name of formFieldNames(form)) {
      const saved = values[name];
      if (!saved) continue;
      const controls = [...form.elements].filter((control) => control.name === name && isSafeControl(control));
      if (!controls.length || controls.some((control) => (
        touchedControls.has(control) || !controlIsUnchanged(control)
      ))) continue;

      if (saved.type === 'radio') {
        controls.forEach((control) => { control.checked = control.value === saved.value; });
      } else if (saved.type === 'checkbox') {
        controls[0].checked = saved.value === true;
      } else if (saved.type === 'checkboxes' && Array.isArray(saved.values)) {
        controls.forEach((control) => { control.checked = saved.values.includes(control.value); });
      } else if (saved.type === 'value' && typeof saved.value === 'string') {
        controls[0].value = saved.value;
      }
    }
  }

  function createPageState(win, doc, now = () => Date.now()) {
    let storage;
    try {
      storage = win.sessionStorage;
    } catch (error) {
      win.console.warn('Page state is unavailable in this browser session.', error);
    }
    if (!storage) return null;

    function warn(message, error) {
      if (win.console && typeof win.console.warn === 'function') win.console.warn(message, error);
    }

    function readRecord(key) {
      try {
        const raw = storage.getItem(key);
        if (!raw) return null;
        const record = JSON.parse(raw);
        if (!record || record.version !== 1 || !Number.isFinite(record.savedAt)
          || now() - record.savedAt > MAX_AGE_MS) {
          storage.removeItem(key);
          return null;
        }
        return record;
      } catch (error) {
        warn('A saved page state could not be read.', error);
        try {
          storage.removeItem(key);
        } catch (removeError) {
          warn('An invalid page state could not be cleared.', removeError);
        }
        return null;
      }
    }

    function writeRecord(key, values) {
      try {
        storage.setItem(key, JSON.stringify({ version: 1, savedAt: now(), ...values }));
      } catch (error) {
        warn('Page state could not be saved in this browser session.', error);
      }
    }

    function removeRecord(key) {
      try {
        storage.removeItem(key);
      } catch (error) {
        warn('A temporary page state could not be cleared.', error);
      }
    }

    function formKey(form) {
      return `${FORM_PREFIX}${hash(`${win.location.pathname}:${form.dataset.pageStateForm}`)}`;
    }

    let entrySequence = 0;
    let rawReplaceState = null;
    function createEntryId() {
      entrySequence += 1;
      return `entry-${now().toString(36)}-${entrySequence.toString(36)}-${Math.random().toString(36).slice(2)}`;
    }

    function ensureEntryId() {
      const state = win.history && win.history.state;
      if (state && typeof state === 'object' && typeof state[ENTRY_STATE_KEY] === 'string') {
        return state[ENTRY_STATE_KEY];
      }
      const entryId = createEntryId();
      const nextState = state && typeof state === 'object' && !Array.isArray(state) ? { ...state } : {};
      nextState[ENTRY_STATE_KEY] = entryId;
      if (win.history && rawReplaceState) {
        rawReplaceState.call(win.history, nextState, '', win.location.href);
      }
      return entryId;
    }

    let clearedForExit = false;

    function saveForm(form) {
      if (clearedForExit || !form || !form.dataset.pageStateForm) return;
      writeRecord(formKey(form), { values: formValues(form) });
    }

    function clearForm(form) {
      if (!form || !form.dataset.pageStateForm) return;
      removeRecord(formKey(form));
    }

    function restoreForms() {
      const touched = new WeakSet();
      doc.querySelectorAll('[data-page-state-form]').forEach((form) => {
        const record = readRecord(formKey(form));
        if (record && record.values && typeof record.values === 'object') {
          restoreFormValues(form, record.values, touched);
        }
      });
    }

    function saveScroll() {
      if (clearedForExit) return;
      const containers = {};
      doc.querySelectorAll('[data-page-scroll]').forEach((element) => {
        const key = element.dataset.pageScroll;
        if (key) containers[key] = { x: element.scrollLeft, y: element.scrollTop };
      });
      writeRecord(`${SCROLL_PREFIX}${ensureEntryId()}`, {
        window: { x: win.scrollX || 0, y: win.scrollY || 0 },
        containers,
      });
    }

    let saveTimer;
    let restoringScroll = false;
    let cancelActiveRestore = null;
    function scheduleScrollSave() {
      if (restoringScroll) return;
      win.clearTimeout(saveTimer);
      saveTimer = win.setTimeout(saveScroll, 100);
    }

    function restoreScroll() {
      if (cancelActiveRestore) cancelActiveRestore();
      const record = readRecord(`${SCROLL_PREFIX}${ensureEntryId()}`);
      if (!record || !record.window) return;
      const startedAt = now();
      let cancelled = false;
      restoringScroll = true;

      function stopRestoring() {
        cancelled = true;
        restoringScroll = false;
        if (cancelActiveRestore === stopRestoring) cancelActiveRestore = null;
        ['wheel', 'touchstart', 'pointerdown'].forEach((type) => {
          win.removeEventListener(type, stopRestoring);
        });
        win.removeEventListener('keydown', onKeydown);
      }

      function onKeydown(event) {
        if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(event.key)) {
          stopRestoring();
        }
      }

      ['wheel', 'touchstart', 'pointerdown'].forEach((type) => {
        win.addEventListener(type, stopRestoring, { passive: true });
      });
      win.addEventListener('keydown', onKeydown);
      cancelActiveRestore = stopRestoring;

      function attemptRestore() {
        if (cancelled) return;
        const timedOut = now() - startedAt >= 4000;
        let waiting = false;
        const maxWindowX = Math.max(0, doc.documentElement.scrollWidth - win.innerWidth);
        const maxWindowY = Math.max(0, doc.documentElement.scrollHeight - win.innerHeight);
        if (record.window.x <= maxWindowX || timedOut) {
          win.scrollTo(Math.min(record.window.x, maxWindowX), Math.min(record.window.y, maxWindowY));
        } else {
          waiting = true;
        }
        if (record.window.y > maxWindowY && !timedOut) waiting = true;

        doc.querySelectorAll('[data-page-scroll]').forEach((element) => {
          const position = record.containers && record.containers[element.dataset.pageScroll];
          if (!position) return;
          const maxX = Math.max(0, element.scrollWidth - element.clientWidth);
          const maxY = Math.max(0, element.scrollHeight - element.clientHeight);
          if ((position.x > maxX || position.y > maxY) && !timedOut) {
            waiting = true;
            return;
          }
          element.scrollLeft = Math.min(position.x, maxX);
          element.scrollTop = Math.min(position.y, maxY);
        });

        if (waiting && !timedOut) {
          win.setTimeout(attemptRestore, 100);
        } else {
          stopRestoring();
        }
      }

      attemptRestore();
    }

    const dirtyForms = new Set();
    const formTimers = new WeakMap();
    function handleFormChange(event) {
      const form = event.target && event.target.form;
      if (clearedForExit || !form || !form.dataset.pageStateForm) return;
      dirtyForms.add(form);
      win.clearTimeout(formTimers.get(form));
      formTimers.set(form, win.setTimeout(() => {
        saveForm(form);
        dirtyForms.delete(form);
      }, 100));
    }

    function flushTemporaryState() {
      if (clearedForExit) return;
      win.clearTimeout(saveTimer);
      dirtyForms.forEach((form) => {
        win.clearTimeout(formTimers.get(form));
        saveForm(form);
      });
      dirtyForms.clear();
      saveScroll();
    }

    function clearTransientState() {
      clearedForExit = true;
      dirtyForms.clear();
      try {
        const keys = [];
        for (let index = 0; index < storage.length; index += 1) {
          const key = storage.key(index);
          if (key && key.startsWith('cgm:page-state:')) keys.push(key);
        }
        keys.push('signupDraft', 'signupProfileDraft');
        keys.forEach((key) => storage.removeItem(key));
      } catch (error) {
        warn('Temporary page state could not be fully cleared.', error);
      }
    }

    restoreForms();
    doc.addEventListener('input', handleFormChange, true);
    doc.addEventListener('change', handleFormChange, true);
    doc.addEventListener('reset', (event) => {
      if (event.target && event.target.matches('[data-page-state-form]')) clearForm(event.target);
    }, true);
    doc.addEventListener('scroll', scheduleScrollSave, { capture: true, passive: true });
    win.addEventListener('scroll', scheduleScrollSave, { passive: true });
    win.addEventListener('pagehide', flushTemporaryState);
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'hidden') flushTemporaryState();
    });
    win.addEventListener('pageshow', () => win.setTimeout(restoreScroll, 0));
    win.addEventListener('popstate', () => win.setTimeout(restoreScroll, 0));
    win.addEventListener('hashchange', () => win.setTimeout(restoreScroll, 0));

    if (win.history && 'scrollRestoration' in win.history) {
      win.history.scrollRestoration = 'manual';
    }
    if (win.history) {
      const pushState = win.history.pushState;
      rawReplaceState = win.history.replaceState;
      win.history.pushState = function pushStateWithScrollSave(state, ...args) {
        saveScroll();
        const nextState = state && typeof state === 'object' && !Array.isArray(state) ? { ...state } : {};
        nextState[ENTRY_STATE_KEY] = createEntryId();
        const result = pushState.call(this, nextState, ...args);
        restoreScroll();
        return result;
      };
      win.history.replaceState = function replaceStateWithScrollSave(state, ...args) {
        saveScroll();
        const nextState = state && typeof state === 'object' && !Array.isArray(state) ? { ...state } : {};
        nextState[ENTRY_STATE_KEY] = ensureEntryId();
        return rawReplaceState.call(this, nextState, ...args);
      };
      ensureEntryId();
    }

    return { clearForm, clearTransientState, saveScroll, restoreScroll, saveForm };
  }

  const api = { createPageState, formValues, isSafeFieldName, restoreFormValues };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root.window && root.document) {
    root.window.CGMPageState = createPageState(root.window, root.document);
    if (!root.document.querySelector('script[data-sound-effects]')) {
      const soundScript = root.document.createElement('script');
      soundScript.src = '/assets/js/sound_effects.js';
      soundScript.dataset.soundEffects = 'true';
      soundScript.async = false;
      root.document.head.append(soundScript);
    }
  }
})(globalThis);
