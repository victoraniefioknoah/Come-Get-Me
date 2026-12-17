// Applies editable website text and exposes shared copy-management helpers.
(function initializeWebsiteCopyCore(root) {
  const windowMessageAdapters = new WeakMap();
  const EDITABLE_ATTRIBUTES = ['placeholder', 'aria-label', 'alt', 'title', 'content', 'value'];
  const EDITABLE_META = [
    'meta[name="description"]',
    'meta[property="og:title"]',
    'meta[property="og:description"]',
    'meta[name="twitter:title"]',
    'meta[name="twitter:description"]',
  ].join(',');

  function isEditableAttribute(element, attribute) {
    if (attribute === 'content') return element.matches(EDITABLE_META);
    if (attribute === 'value') {
      return element.matches('input[type="button"],input[type="submit"],input[type="reset"]');
    }
    return EDITABLE_ATTRIBUTES.includes(attribute);
  }

  function normalizedText(value) {
    return String(value == null ? '' : value).trim();
  }

  function contextFor(element, rootElement, sourceName) {
    const step = element.closest('[data-onboarding-step]');
    if (step) {
      const steps = [...rootElement.querySelectorAll('[data-onboarding-step]')];
      const index = steps.indexOf(step);
      const legend = step.querySelector('legend');
      return `Step ${index + 1} · ${normalizedText(legend && legend.textContent) || 'Onboarding'}`;
    }
    if (element.closest('[data-onboarding-welcome]')) return 'Welcome screen';
    if (element.closest('[data-profile-complete]')) return 'Profile completion screen';
    if (element.closest('.dashboard-heading')) return 'Profile setup heading';
    const section = element.closest('section, article, form, main, header, nav, footer');
    const heading = section && section.querySelector('h1,h2,h3,h4');
    if (sourceName) {
      return `${sourceName}${heading ? ` · ${normalizedText(heading.textContent)}` : ''}`;
    }
    return 'Profile setup';
  }

  function addCatalogEntry(entries, value, context) {
    const source = normalizedText(value);
    if (!source || source.length > 1000) return;
    let entry = entries.get(source);
    if (!entry) {
      entry = { source, contexts: new Set() };
      entries.set(source, entry);
    }
    if (context) entry.contexts.add(context);
  }

  function collectDomCopy(rootElement, sourceName = '') {
    const entries = new Map();
    const walker = rootElement.ownerDocument.createTreeWalker(rootElement, 4);
    let node = walker.nextNode();
    while (node) {
      if (!node.parentElement.closest('script,style')) {
        addCatalogEntry(entries, node.nodeValue, contextFor(node.parentElement, rootElement, sourceName));
      }
      node = walker.nextNode();
    }

    [rootElement, ...rootElement.querySelectorAll('*')].forEach((element) => {
      EDITABLE_ATTRIBUTES.forEach((attribute) => {
        if (isEditableAttribute(element, attribute) && element.hasAttribute(attribute)) {
          addCatalogEntry(entries, element.getAttribute(attribute), contextFor(element, rootElement, sourceName));
        }
      });
    });
    return entries;
  }

  function decodeLiteral(value) {
    return value
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\(['"`\\])/g, '$1');
  }

  function looksLikeCopy(value, line) {
    const plain = value.replace(/\$\{[^}]*\}/g, ' ');
    const wordCount = plain.split(/\s+/).filter(Boolean).length;
    const targetedLine = /(?:textContent|innerText|placeholder|aria-label|profileMessage|setPhotoStatus|description|heading|caption|inputLabel|identityStatus)/i
      .test(line);
    return plain.length >= 2
      && (/\s/.test(plain) || targetedLine)
      && /[A-Za-z]{2}/.test(plain)
      && (wordCount >= 2 || targetedLine)
      && !/[<>[\]{}=]/.test(plain)
      && !/^(?:\.|\/|data:)/i.test(plain);
  }

  function collectScriptCopy(entries, source, sourceName, contextPrefix = 'Frontend message') {
    let index = 0;
    while (index < source.length) {
      if (source[index] === '/' && source[index + 1] === '/') {
        index += 2;
        while (index < source.length && source[index] !== '\n') index += 1;
        continue;
      }
      if (source[index] === '/' && source[index + 1] === '*') {
        index += 2;
        while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) index += 1;
        index = Math.min(source.length, index + 2);
        continue;
      }
      const quote = source[index];
      if (quote !== '\'' && quote !== '"' && quote !== '`') {
        index += 1;
        continue;
      }
      const literalStart = index;
      index += 1;
      let raw = '';
      while (index < source.length && source[index] !== quote) {
        if (source[index] === '\\' && index + 1 < source.length) {
          raw += source[index] + source[index + 1];
          index += 2;
        } else {
          raw += source[index];
          index += 1;
        }
      }
      index += 1;
      const value = decodeLiteral(raw);
      const lineStart = source.lastIndexOf('\n', literalStart) + 1;
      const lineEnd = source.indexOf('\n', literalStart);
      const line = source.slice(lineStart, lineEnd < 0 ? source.length : lineEnd);
      if (looksLikeCopy(value, line)) addCatalogEntry(entries, value, `${contextPrefix} · ${sourceName}`);
    }
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function resolveText(value, overrides) {
    const source = normalizedText(value);
    if (Object.prototype.hasOwnProperty.call(overrides, source)) return overrides[source];

    for (const [template, replacement] of Object.entries(overrides)) {
      const parts = template.split(/(\$\{[^}]+\})/g);
      if (parts.length === 1) continue;
      let expression = '^';
      let captureCount = 0;
      parts.forEach((part) => {
        if (/^\$\{[^}]+\}$/.test(part)) {
          expression += '([\\s\\S]*?)';
          captureCount += 1;
        } else {
          expression += escapeRegExp(part);
        }
      });
      expression += '$';
      const match = source.match(new RegExp(expression));
      if (!match || match.length !== captureCount + 1) continue;
      let captureIndex = 1;
      return String(replacement).replace(/\$\{[^}]+\}/g, () => match[captureIndex++] || '');
    }
    return undefined;
  }

  function catalogItems(entries) {
    return [...entries.values()]
      .map((entry) => ({ source: entry.source, contexts: [...entry.contexts] }))
      .sort((left, right) => left.contexts[0].localeCompare(right.contexts[0])
        || left.source.localeCompare(right.source));
  }

  function applyNativeMessageOverrides(overrides) {
    if (!root || !root.HTMLInputElement) return;
    let adapter = windowMessageAdapters.get(root);
    if (!adapter) {
      adapter = { overrides };
      windowMessageAdapters.set(root, adapter);
      [root.HTMLInputElement, root.HTMLSelectElement, root.HTMLTextAreaElement]
        .filter(Boolean)
        .forEach((ElementType) => {
          const prototype = ElementType.prototype;
          const original = prototype.setCustomValidity;
          if (typeof original !== 'function') return;
          prototype.setCustomValidity = function setWebsiteCopyValidity(message) {
            const replacement = resolveText(String(message), adapter.overrides);
            return original.call(this, replacement === undefined ? message : replacement);
          };
        });
      ['alert', 'confirm', 'prompt'].forEach((method) => {
        const original = root[method];
        if (typeof original !== 'function') return;
        root[method] = function showWebsiteCopyMessage(message, ...args) {
          const replacement = resolveText(String(message), adapter.overrides);
          return original.call(this, replacement === undefined ? message : replacement, ...args);
        };
      });
    } else {
      adapter.overrides = overrides;
    }
  }

  function applyOverrides(rootElement, overrideItems) {
    const overrides = Object.fromEntries((Array.isArray(overrideItems) ? overrideItems : [])
      .filter((item) => item && typeof item.source === 'string' && typeof item.value === 'string')
      .map((item) => [normalizedText(item.source), item.value]));
    applyNativeMessageOverrides(overrides);
    const lastAppliedText = new WeakMap();
    const lastAppliedAttributes = new WeakMap();

    function updateTextNode(node) {
      const current = node.nodeValue || '';
      if (lastAppliedText.get(node) === current) return;
      const trimmed = normalizedText(current);
      if (!trimmed) return;
      const replacement = resolveText(trimmed, overrides);
      if (replacement === undefined || replacement === trimmed) return;
      const leading = current.match(/^\s*/)[0];
      const trailing = current.match(/\s*$/)[0];
      node.nodeValue = `${leading}${replacement}${trailing}`;
      lastAppliedText.set(node, node.nodeValue);
    }

    function updateAttributes(element) {
      const previous = lastAppliedAttributes.get(element) || {};
      EDITABLE_ATTRIBUTES.forEach((attribute) => {
        if (!isEditableAttribute(element, attribute) || !element.hasAttribute(attribute)) return;
        const current = element.getAttribute(attribute);
        if (previous[attribute] === current) return;
        const replacement = resolveText(current, overrides);
        if (replacement !== undefined && replacement !== current) {
          element.setAttribute(attribute, replacement);
          previous[attribute] = replacement;
        }
      });
      lastAppliedAttributes.set(element, previous);
    }

    function visit(node) {
      if (node.nodeType === 3) {
        updateTextNode(node);
        return;
      }
      if (node.nodeType !== 1 || node.matches('script,style')) return;
      updateAttributes(node);
      node.childNodes.forEach(visit);
    }

    visit(rootElement);
    const observer = new MutationObserver((records) => {
      records.forEach((record) => {
        if (record.type === 'characterData') updateTextNode(record.target);
        if (record.type === 'attributes') updateAttributes(record.target);
        if (record.type === 'childList') record.addedNodes.forEach(visit);
      });
    });
    observer.observe(rootElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: EDITABLE_ATTRIBUTES,
    });
    return observer;
  }

  const api = {
    applyOverrides,
    catalogItems,
    collectDomCopy,
    collectScriptCopy,
    resolveText,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.CGMWebsiteCopyCore = api;
}(typeof window === 'undefined' ? null : window));
