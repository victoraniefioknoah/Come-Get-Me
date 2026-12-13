// Renders the free "ID & Photo Verified" blue checkmark badge and its click-to-open info panel.
(function initVerifiedBadge(globalScope) {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  let sharedDialog = null;

  function createCheckSvg(size = 12) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('d', 'M9.55 17.65 4.9 13l1.4-1.4 3.25 3.25 8.15-8.15 1.4 1.4-9.55 9.55Z');
    svg.append(path);
    return svg;
  }

  function ensureDialog() {
    if (sharedDialog && sharedDialog.isConnected) return sharedDialog;
    const dialog = document.createElement('dialog');
    dialog.className = 'cgm-verified-dialog';
    dialog.setAttribute('aria-labelledby', 'cgm-verified-dialog-title');

    const card = document.createElement('div');
    card.className = 'cgm-verified-dialog-card';

    const header = document.createElement('div');
    header.className = 'cgm-verified-dialog-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'cgm-verified-dialog-title-wrap';

    const icon = document.createElement('span');
    icon.className = 'cgm-verified-badge cgm-verified-badge--dialog';
    icon.append(createCheckSvg(14));

    const title = document.createElement('h2');
    title.id = 'cgm-verified-dialog-title';
    title.textContent = 'ID & Photo Verified';

    titleWrap.append(icon, title);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'cgm-verified-dialog-close';
    closeBtn.setAttribute('aria-label', 'Close verification details');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => dialog.close());

    header.append(titleWrap, closeBtn);

    const list = document.createElement('ul');
    list.className = 'cgm-verified-dialog-list';

    const itemOne = document.createElement('li');
    itemOne.textContent = 'Verified via live video selfie and ID match.';

    const itemTwo = document.createElement('li');
    itemTwo.className = 'cgm-verified-dialog-note';
    itemTwo.textContent = "Important: Verification confirms identity, but does not guarantee someone's character or safety.";

    list.append(itemOne, itemTwo);
    card.append(header, list);
    dialog.append(card);

    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });

    document.body.append(dialog);
    sharedDialog = dialog;
    return dialog;
  }

  function openInfoPanel() {
    const dialog = ensureDialog();
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', 'open');
    }
  }

  function createBadge() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cgm-verified-badge';
    button.setAttribute('aria-label', 'ID & Photo Verified');
    button.setAttribute('title', 'ID & Photo Verified');
    button.append(createCheckSvg(11));
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openInfoPanel();
    });
    return button;
  }

  function appendBadge(container, isVerified) {
    if (!container || !isVerified) return null;
    const badge = createBadge();
    container.append(badge);
    return badge;
  }

  globalScope.CGMVerifiedBadge = {
    createBadge,
    appendBadge,
    openInfoPanel,
  };
}(window));
