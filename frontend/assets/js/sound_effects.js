// Provides one administrator-controlled sound system for site interactions.
(() => {
  if (window.CGMSoundEffects) return;

  const minimumSoundGapMs = 35;
  const errorPattern = /\b(error|failed|unable|could not|couldn't|invalid|unavailable|timed out|denied|try again)\b/i;
  const successPattern = /\b(saved|success(?:fully)?|created|sent|updated|deleted|verified|published|uploaded|added|removed|completed|ready)\b/i;
  let globalEnabled = false;
  let audioContext = null;
  let activeOscillator = null;
  let lastSoundAt = 0;
  let deferredNavigationTimer = 0;
  let deferredNavigationFallbackTimer = 0;
  let deferredNavigationSequence = 0;
  function stopActiveSound() {
    if (!activeOscillator) return;
    try {
      activeOscillator.stop();
    } catch (error) {
      if (error.name !== 'InvalidStateError') {
        console.warn('The previous sound could not be stopped.', error);
      }
    }
    activeOscillator = null;
  }

  function play(kind = 'click') {
    if (!globalEnabled || !['click', 'success', 'error'].includes(kind)) return null;
    const now = Date.now();
    if (kind === 'click' && now - lastSoundAt < minimumSoundGapMs) return null;
    lastSoundAt = now;

    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) return null;

    try {
      if (!audioContext || audioContext.state === 'closed') {
        audioContext = new AudioContextConstructor();
      }
      const ready = audioContext.state === 'suspended'
        ? audioContext.resume().catch((error) => {
          console.warn('Sound playback could not be started.', error);
        })
        : Promise.resolve();

      stopActiveSound();
      const startAt = audioContext.currentTime;
      const duration = kind === 'success' ? 0.25 : kind === 'error' ? 0.16 : 0.075;
      const peakGain = kind === 'success' ? 0.18 : kind === 'error' ? 0.2 : 0.24;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = kind === 'success' ? 'sine' : 'triangle';
      if (kind === 'success') {
        oscillator.frequency.setValueAtTime(523.25, startAt);
        oscillator.frequency.setValueAtTime(659.25, startAt + 0.1);
        oscillator.frequency.setValueAtTime(783.99, startAt + 0.18);
      } else {
        oscillator.frequency.setValueAtTime(kind === 'error' ? 240 : 440, startAt);
        oscillator.frequency.exponentialRampToValueAtTime(kind === 'error' ? 165 : 160, startAt + duration);
      }
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(peakGain, startAt + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
        if (activeOscillator === oscillator) activeOscillator = null;
      };
      activeOscillator = oscillator;
      oscillator.start(startAt);
      oscillator.stop(startAt + duration + 0.01);
      return {
        durationMs: Math.ceil((duration + 0.025) * 1000),
        ready,
      };
    } catch (error) {
      console.warn('Sound playback is unavailable in this browser.', error);
      return null;
    }
  }

  function setGlobalEnabled(value) {
    globalEnabled = value === true;
    if (!globalEnabled) stopActiveSound();
  }

  function isDisabled(control) {
    return control.matches(':disabled')
      || control.getAttribute('aria-disabled') === 'true'
      || Boolean(control.closest('[inert]'));
  }

  function handleInteraction(event) {
    if (!event.isTrusted || !event.target || typeof event.target.closest !== 'function') return;
    const selector = [
      'button',
      'a[href]',
      'summary',
      '[role="button"]',
      '[role="switch"]',
      '[role="tab"]',
      '[role="link"]',
      '[role="menuitem"]',
      '[role="menuitemcheckbox"]',
      '[role="menuitemradio"]',
      '[role="option"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="slider"]',
      '[role="combobox"]',
      '[role="treeitem"]',
      '[onclick]',
      '[data-action]',
      '[tabindex]:not([tabindex="-1"])',
      'input[type="button"]',
      'input[type="submit"]',
      'input[type="reset"]',
      'input[type="checkbox"]',
      'input[type="radio"]',
      'input[type="range"]',
      'input[type="color"]',
      'input[type="file"]',
      'select',
    ].join(', ');
    let control = event.target.closest(selector);
    if (!control) {
      const label = event.target.closest('label');
      const labeledControl = label && label.control;
      if (labeledControl && /^(checkbox|radio)$/.test(labeledControl.type)) {
        control = labeledControl;
      }
    }
    if (!control) {
      for (let element = event.target; element && element !== document.body; element = element.parentElement) {
        if (window.getComputedStyle(element).cursor === 'pointer') {
          control = element;
          break;
        }
      }
    }
    if (!control || isDisabled(control)) return;
    const sound = play('click');
    if (!sound || control.tagName !== 'A' || event.defaultPrevented
      || !event.cancelable || event.button !== 0
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || control.hasAttribute('download')) return;

    const target = (control.getAttribute('target') || '').toLowerCase();
    if (target && target !== '_self') return;
    let destination;
    try {
      destination = new URL(control.href, window.location.href);
    } catch {
      return;
    }
    if (!['http:', 'https:'].includes(destination.protocol)
      || (destination.origin === window.location.origin
        && destination.pathname === window.location.pathname
        && destination.search === window.location.search
        && destination.hash)) return;

    event.preventDefault();
    window.clearTimeout(deferredNavigationTimer);
    window.clearTimeout(deferredNavigationFallbackTimer);
    const navigationSequence = ++deferredNavigationSequence;
    let navigationScheduled = false;
    const scheduleNavigation = () => {
      if (navigationScheduled || navigationSequence !== deferredNavigationSequence) return;
      navigationScheduled = true;
      deferredNavigationTimer = window.setTimeout(() => {
        deferredNavigationTimer = 0;
        window.location.assign(destination.href);
      }, sound.durationMs);
    };
    deferredNavigationFallbackTimer = window.setTimeout(scheduleNavigation, 300);
    sound.ready.then(() => {
      window.clearTimeout(deferredNavigationFallbackTimer);
      deferredNavigationFallbackTimer = 0;
      scheduleNavigation();
    }, () => {
      window.clearTimeout(deferredNavigationFallbackTimer);
      deferredNavigationFallbackTimer = 0;
      scheduleNavigation();
    });
  }

  function watchStatusMessages() {
    if (!document.body || typeof MutationObserver === 'undefined') return;
    const seenMessages = new WeakMap();
    const observer = new MutationObserver((mutations) => {
      const changed = new Set();
      mutations.forEach((mutation) => {
        const element = mutation.target.nodeType === Node.ELEMENT_NODE
          ? mutation.target
          : mutation.target.parentElement;
        if (element && element.matches('[role="status"], [role="alert"], [aria-live]')) {
          changed.add(element);
        }
        if (element) {
          const parent = element.closest('[role="status"], [role="alert"], [aria-live]');
          if (parent) changed.add(parent);
        }
      });
      changed.forEach((element) => {
        const message = (element.textContent || '').trim();
        if (!message || message === seenMessages.get(element)) return;
        seenMessages.set(element, message);
        if (element.getAttribute('role') === 'alert' || errorPattern.test(message)) play('error');
        else if (successPattern.test(message)) play('success');
      });
    });
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
  }

  async function loadGlobalSetting() {
    try {
      const response = await fetch('/api/platform/settings', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error(`Platform settings request failed (${response.status}).`);
      const result = await response.json();
      if (!result || !result.settings || typeof result.settings.soundEffectsEnabled !== 'boolean') {
        throw new Error('The platform sound setting was not available.');
      }
      setGlobalEnabled(result.settings.soundEffectsEnabled);
    } catch (error) {
      console.warn('The site-wide sound setting could not be loaded.', error);
    }
  }

  const api = { play, setGlobalEnabled };
  window.CGMSoundEffects = api;
  document.addEventListener('click', handleInteraction);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      watchStatusMessages();
    }, { once: true });
  } else {
    watchStatusMessages();
  }
  window.setInterval(() => {
    if (document.visibilityState === 'visible') loadGlobalSetting();
  }, 60000);
  loadGlobalSetting();
})();
