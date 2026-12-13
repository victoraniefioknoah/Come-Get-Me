// Enhances standard selects while leaving radio-style pill groups native.
(() => {
  const selectValueDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  let nextId = 0;
  let openControl = null;

  function normalizeSearch(value) {
    return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
  }

  function close(control) {
    if (!control || !control.popup.isConnected) return;
    control.popup.remove();
    control.trigger.setAttribute('aria-expanded', 'false');
    control.wrapper.classList.remove('cgm-select-open');
    if (openControl === control) openControl = null;
  }

  function position(control) {
    if (!control.popup.isConnected) return;
    const rect = control.trigger.getBoundingClientRect();
    const gap = 8;
    const edge = 8;
    const below = window.innerHeight - rect.bottom - gap - edge;
    const above = rect.top - gap - edge;
    const placeAbove = below < 190 && above > below;
    const available = Math.max(100, placeAbove ? above : below);
    const height = Math.min(control.popup.scrollHeight, available, 240);

    control.popup.style.left = `${Math.max(edge, Math.min(rect.left, window.innerWidth - rect.width - edge))}px`;
    control.popup.style.width = `${Math.min(rect.width, window.innerWidth - edge * 2)}px`;
    control.popup.style.maxHeight = `${height}px`;
    control.popup.style.top = placeAbove
      ? `${Math.max(edge, rect.top - gap - height)}px`
      : `${Math.min(window.innerHeight - height - edge, rect.bottom + gap)}px`;
  }

  function sync(control) {
    const selected = control.select.options[control.select.selectedIndex];
    control.trigger.textContent = selected ? selected.textContent.trim() : '';
    control.trigger.classList.toggle('cgm-select-placeholder', !selected || selected.value === '');
    control.trigger.setAttribute('aria-valuetext', control.trigger.textContent);
    control.options.forEach((option, index) => {
      const selectedOption = control.select.options[index];
      option.setAttribute('aria-selected', String(Boolean(selectedOption && selectedOption.selected)));
    });
    control.trigger.removeAttribute('aria-invalid');
    control.trigger.removeAttribute('aria-describedby');
    control.error.hidden = true;
  }

  function setActive(control, index) {
    const enabledIndex = (optionIndex) => control.select.options[optionIndex]
      && !control.select.options[optionIndex].disabled
      && !control.options[optionIndex].hidden;
    if (!enabledIndex(index)) index = control.options.findIndex((option, optionIndex) => enabledIndex(optionIndex));
    control.activeIndex = index;
    control.options.forEach((option, optionIndex) => {
      option.classList.toggle('cgm-select-active', optionIndex === index);
    });
    if (index < 0) {
      control.trigger.removeAttribute('aria-activedescendant');
      return;
    }
    control.trigger.setAttribute('aria-activedescendant', control.options[index].id);
    control.options[index].scrollIntoView({ block: 'nearest' });
  }

  function filterOptions(control, query) {
    const normalizedQuery = normalizeSearch(query.trim());
    control.options.forEach((option, index) => {
      const label = normalizeSearch(control.select.options[index].textContent.trim());
      option.hidden = Boolean(normalizedQuery && !label.includes(normalizedQuery));
    });
    const hasVisibleOption = control.options.some((option) => !option.hidden);
    if (control.emptyMessage) {
      control.emptyMessage.hidden = hasVisibleOption;
      control.emptyMessage.textContent = control.select.dataset.noResultsText || 'No matching options.';
    }
    setActive(control, control.options.findIndex((option) => !option.hidden));
    position(control);
  }

  function selectOption(control, index) {
    const option = control.select.options[index];
    if (!option || option.disabled || control.options[index].hidden) return;
    control.select.selectedIndex = index;
    sync(control);
    control.select.dispatchEvent(new Event('input', { bubbles: true }));
    control.select.dispatchEvent(new Event('change', { bubbles: true }));
    close(control);
    control.trigger.focus();
  }

  function open(control, activeIndex) {
    if (control.select.disabled || control.popup.isConnected) return;
    if (openControl) close(openControl);
    openControl = control;
    control.wrapper.classList.add('cgm-select-open');
    control.trigger.setAttribute('aria-expanded', 'true');
    if (control.searchInput) {
      control.searchInput.value = '';
      filterOptions(control, '');
    }
    control.popupHost.append(control.popup);
    position(control);

    if (control.searchInput) control.searchInput.focus();
    else setActive(control, activeIndex);
  }

  function moveActive(control, direction) {
    const count = control.select.options.length;
    if (!control.options.some((option) => !option.hidden)) return;
    let index = control.activeIndex;
    for (let attempt = 0; attempt < count; attempt += 1) {
      index = (index + direction + count) % count;
      if (control.select.options[index] && !control.select.options[index].disabled
        && !control.options[index].hidden) break;
    }
    control.activeIndex = index;
    control.options.forEach((option, optionIndex) => {
      option.classList.toggle('cgm-select-active', optionIndex === index);
    });
    control.trigger.setAttribute('aria-activedescendant', control.options[index] ? control.options[index].id : '');
    if (control.options[index]) control.options[index].scrollIntoView({ block: 'nearest' });
  }

  function initialize(select) {
    if (select.multiple || select.dataset.customSelect) return;
    select.dataset.customSelect = 'true';
    select.classList.add('cgm-select-native');
    const required = select.required;
    select.required = false;

    const wrapper = document.createElement('div');
    wrapper.className = 'cgm-select';
    if (select.parentElement.tagName === 'LABEL') wrapper.classList.add('cgm-select-in-label');
    select.after(wrapper);
    wrapper.append(select);

    const trigger = document.createElement('div');
    const id = `cgm-select-${++nextId}`;
    trigger.className = 'cgm-select-trigger';
    trigger.id = id;
    trigger.tabIndex = select.disabled ? -1 : 0;
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', `${id}-listbox`);
    trigger.setAttribute('aria-required', String(required));
    if (select.disabled) trigger.setAttribute('aria-disabled', 'true');
    const label = select.labels && select.labels[0];
    if (label) {
      if (label.htmlFor === select.id) label.htmlFor = id;
      const labelCopy = label.cloneNode(true);
      labelCopy.querySelectorAll('select, .cgm-select').forEach((element) => element.remove());
      const labelText = labelCopy.textContent.trim().replace(/\s+/g, ' ');
      if (labelText) trigger.setAttribute('aria-label', labelText);
    } else if (select.getAttribute('aria-label')) {
      trigger.setAttribute('aria-label', select.getAttribute('aria-label'));
    }
    wrapper.append(trigger);

    const popup = document.createElement('div');
    popup.className = 'cgm-select-popup';
    const listbox = document.createElement('div');
    listbox.id = `${id}-listbox`;
    listbox.setAttribute('role', 'listbox');
    listbox.setAttribute('aria-label', label ? label.textContent.trim() : 'Options');
    const searchInput = select.hasAttribute('data-searchable')
      ? document.createElement('input')
      : null;
    if (searchInput) {
      searchInput.type = 'search';
      searchInput.className = 'cgm-select-search';
      searchInput.placeholder = select.dataset.searchPlaceholder || 'Type to search';
      searchInput.setAttribute('role', 'searchbox');
      searchInput.setAttribute('aria-label', `Search ${label ? label.textContent.trim() : 'options'}`);
      searchInput.autocomplete = 'off';
      popup.append(searchInput);
    }
    const emptyMessage = searchInput ? document.createElement('div') : null;
    if (emptyMessage) {
      emptyMessage.className = 'cgm-select-empty';
      emptyMessage.setAttribute('role', 'status');
      emptyMessage.hidden = true;
      popup.append(emptyMessage);
    }
    popup.append(listbox);
    const options = Array.from(select.options, (nativeOption, index) => {
      const option = document.createElement('div');
      option.className = 'cgm-select-option';
      option.id = `${id}-option-${index}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(nativeOption.selected));
      option.setAttribute('aria-disabled', String(nativeOption.disabled));
      option.textContent = nativeOption.textContent.trim();
      if (nativeOption.disabled) option.classList.add('cgm-select-option-disabled');
      option.addEventListener('pointerdown', (event) => event.preventDefault());
      option.addEventListener('click', () => selectOption(control, index));
      listbox.append(option);
      return option;
    });
    const error = document.createElement('span');
    error.className = 'cgm-select-error';
    error.hidden = true;
    error.setAttribute('role', 'alert');
    wrapper.append(error);

    const control = {
      select,
      wrapper,
      trigger,
      popup,
      searchInput,
      emptyMessage,
      listbox,
      popupHost: select.closest('dialog') || document.body,
      options,
      error,
      activeIndex: select.selectedIndex,
    };
    select.addEventListener('cgm:options-updated', () => {
      listbox.replaceChildren();
      control.options = Array.from(select.options, (nativeOption, index) => {
        const option = document.createElement('div');
        option.className = 'cgm-select-option';
        option.id = `${id}-option-${index}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(nativeOption.selected));
        option.setAttribute('aria-disabled', String(nativeOption.disabled));
        option.textContent = nativeOption.textContent.trim();
        if (nativeOption.disabled) option.classList.add('cgm-select-option-disabled');
        option.addEventListener('pointerdown', (event) => event.preventDefault());
        option.addEventListener('click', () => selectOption(control, index));
        listbox.append(option);
        return option;
      });
      control.activeIndex = select.selectedIndex;
      sync(control);
    });
    sync(control);

    trigger.addEventListener('click', () => {
      if (popup.isConnected) close(control);
      else open(control, select.selectedIndex);
    });
    trigger.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!popup.isConnected) open(control, select.selectedIndex);
        else moveActive(control, event.key === 'ArrowDown' ? 1 : -1);
      } else if (event.key === 'Home' && popup.isConnected) {
        event.preventDefault();
        setActive(control, 0);
      } else if (event.key === 'End' && popup.isConnected) {
        event.preventDefault();
        setActive(control, select.options.length - 1);
      } else if ((event.key === 'Enter' || event.key === ' ') && !popup.isConnected) {
        event.preventDefault();
        open(control, select.selectedIndex);
      } else if ((event.key === 'Enter' || event.key === ' ') && popup.isConnected) {
        event.preventDefault();
        selectOption(control, control.activeIndex);
      } else if (event.key === 'Escape' && popup.isConnected) {
        event.preventDefault();
        close(control);
      } else if (control.searchInput && event.key.length === 1
        && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        if (!popup.isConnected) open(control, select.selectedIndex);
        control.searchInput.value = event.key;
        filterOptions(control, event.key);
        control.searchInput.focus();
      } else if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
        const start = popup.isConnected ? control.activeIndex + 1 : select.selectedIndex + 1;
        const query = normalizeSearch(`${control.typeahead || ''}${event.key}`);
        control.typeahead = query;
        clearTimeout(control.typeaheadTimer);
        control.typeaheadTimer = setTimeout(() => { control.typeahead = ''; }, 700);
        const count = select.options.length;
        for (let offset = 0; offset < count; offset += 1) {
          const index = (start + offset) % count;
          if (!select.options[index].disabled
            && normalizeSearch(select.options[index].textContent.trim()).startsWith(query)) {
            if (popup.isConnected) setActive(control, index);
            else selectOption(control, index);
            break;
          }
        }
      } else if (event.key === 'Tab') {
        close(control);
      }
    });
    if (searchInput) {
      searchInput.addEventListener('input', () => filterOptions(control, searchInput.value));
      searchInput.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          moveActive(control, event.key === 'ArrowDown' ? 1 : -1);
        } else if (event.key === 'Enter' && control.activeIndex >= 0) {
          event.preventDefault();
          selectOption(control, control.activeIndex);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          close(control);
          trigger.focus();
        } else if (event.key === 'Tab') {
          close(control);
        }
      });
    }
    select.addEventListener('change', () => sync(control));
    select.dispatchEvent(new CustomEvent('cgm:select-ready', { bubbles: true }));
    if (selectValueDescriptor && selectValueDescriptor.configurable) {
      Object.defineProperty(select, 'value', {
        configurable: true,
        get() { return selectValueDescriptor.get.call(this); },
        set(value) {
          selectValueDescriptor.set.call(this, value);
          sync(control);
        },
      });
    }

    if (label) {
      label.addEventListener('click', (event) => {
        if (!wrapper.contains(event.target)) {
          event.preventDefault();
          trigger.focus();
          open(control, select.selectedIndex);
        }
      });
    }

    if (select.form) {
      if (required) {
        select.form.addEventListener('submit', (event) => {
          if (!select.value
            && !select.closest('[hidden]')
            && !select.matches('[data-birth-date-part]')) {
            event.preventDefault();
            error.textContent = 'Please choose an option.';
            error.hidden = false;
            trigger.setAttribute('aria-invalid', 'true');
            trigger.setAttribute('aria-describedby', `${id}-error`);
            error.id = `${id}-error`;
            trigger.focus();
            event.stopImmediatePropagation();
          }
        }, true);
      }
      select.form.addEventListener('reset', () => setTimeout(() => sync(control), 0));
    }
  }

  document.querySelectorAll('select:not([data-choice-pills])').forEach(initialize);

  document.addEventListener('pointerdown', (event) => {
    if (openControl && !openControl.wrapper.contains(event.target) && !openControl.popup.contains(event.target)) {
      close(openControl);
    }
  });
  window.addEventListener('resize', () => openControl && position(openControl));
  window.addEventListener('scroll', () => openControl && position(openControl), true);
})();
