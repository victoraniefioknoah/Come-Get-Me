// Provides a shared six-box code entry with paste, autofill, and keyboard support.
(() => {
  function mount(container, { onChange } = {}) {
    const valueInput = container.querySelector('[data-code-value]');
    const digitInputs = [...container.querySelectorAll('[data-code-digit]')];
    if (!valueInput || digitInputs.length !== 6) {
      throw new Error('Six-digit code input requires one value field and six digit fields.');
    }

    function syncValue() {
      valueInput.value = digitInputs.map((input) => input.value).join('');
      if (typeof onChange === 'function') onChange(valueInput.value);
    }

    function distribute(value, startIndex = 0) {
      const digits = String(value || '').replace(/\D/g, '');
      if (digits.length > 1) startIndex = 0;
      digitInputs.slice(startIndex).forEach((input) => { input.value = ''; });
      let index = startIndex;
      for (const digit of digits) {
        if (index >= digitInputs.length) break;
        digitInputs[index].value = digit;
        index += 1;
      }
      syncValue();
      const nextEmpty = digitInputs.find((input) => !input.value);
      const focusIndex = nextEmpty
        ? digitInputs.indexOf(nextEmpty)
        : Math.min(index, digitInputs.length - 1);
      digitInputs[focusIndex].focus();
    }

    digitInputs.forEach((input, index) => {
      input.addEventListener('input', () => {
        const digits = input.value.replace(/\D/g, '');
        if (digits.length > 1) {
          distribute(digits, index);
          return;
        }
        input.value = digits;
        syncValue();
        if (digits && digitInputs[index + 1]) digitInputs[index + 1].focus();
      });

      input.addEventListener('keydown', (event) => {
        if (event.key === 'Backspace' && !input.value && digitInputs[index - 1]) {
          event.preventDefault();
          digitInputs[index - 1].focus();
        } else if (event.key === 'ArrowLeft' && digitInputs[index - 1]) {
          event.preventDefault();
          digitInputs[index - 1].focus();
        } else if (event.key === 'ArrowRight' && digitInputs[index + 1]) {
          event.preventDefault();
          digitInputs[index + 1].focus();
        }
      });

      input.addEventListener('paste', (event) => {
        const text = event.clipboardData && event.clipboardData.getData('text');
        const digits = String(text || '').replace(/\D/g, '');
        if (!digits) return;
        event.preventDefault();
        distribute(digits, index);
      });
    });

    return {
      clear() {
        digitInputs.forEach((input) => { input.value = ''; });
        syncValue();
      },
      focus() {
        const firstEmpty = digitInputs.find((input) => !input.value);
        (firstEmpty || digitInputs[0]).focus();
      },
      isComplete(length = digitInputs.length) {
        return new RegExp(`^\\d{${length}}$`).test(valueInput.value);
      },
      get value() {
        return valueInput.value;
      },
    };
  }

  window.CGMSixDigitCode = { mount };
})();
