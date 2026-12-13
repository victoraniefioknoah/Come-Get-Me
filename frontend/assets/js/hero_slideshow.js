// Preloads and cycles the homepage hero through a shuffled set of Unsplash photos.
(() => {
  const photoFrame = document.querySelector('.hero-visual .photo-frame');
  const currentPhoto = photoFrame && photoFrame.querySelector('.hero-photo');
  if (!photoFrame || !currentPhoto) return;

  const photos = [
    ['1548210612-9968def675bb', 'A couple kissing in daylight'],
    ['1685708124061-68d717436586', 'A couple sharing a kiss'],
    ['1652391662470-88d4a44349c6', 'A man and woman kissing'],
    ['1540076156429-35ffe82b7870', 'A man kissing his partner on the forehead'],
    ['1541385496969-a3edfa5a94ed', 'A man and woman kissing'],
    ['1514480657081-a987d9a45e90', 'A man kissing his partner on the forehead in bed'],
    ['1504194569341-48a2e831a3a7', 'A couple cuddling together in bed'],
    ['1499568509606-4f9b771232ed', 'A man and woman embracing'],
    ['1641617254442-30e517accac0', 'A couple embracing on the beach'],
    ['1541089404510-5c9a779841fc', 'A man and woman hugging each other'],
    ['1525206809752-65312b959c88', 'Two people resting together, head to head'],
    ['1591969851586-adbbd4accf81', 'Two people embracing in silhouette'],
    ['1578660692094-da697dfc1c78', 'A couple embracing by the shore'],
    ['1701401942416-bea590efe2ad', 'A couple sitting together on the beach at sunset'],
    ['1496046596374-a16aa8b8ae63', 'A young couple spending time together at the beach'],
    ['1565150459176-a3522e97c744', 'A man and woman together at the beach'],
    ['1508978053361-f0df91897005', 'A man carrying his partner along the shore'],
    ['1615966650071-855b15f29ad1', 'A couple dancing on the beach at golden hour'],
    ['1630276740239-5d9c23d49531', 'A man and woman sharing food outdoors'],
    ['1556911261-6bd341186b2f', 'A man and woman spending time together in a kitchen'],
    ['1571771826307-98d0d0999028', 'A man and woman sharing a close moment'],
    ['1655759738595-418970010986', 'A couple laughing together'],
    ['1655185388722-ebdc57a4a385', 'A man and woman embracing'],
    ['1575390130709-7b5fee2919e4', 'A woman holding hands with her partner'],
    ['1531747056595-07f6cbbe10ad', 'A couple dancing together'],
    ['1763713512972-58f361318408', 'A couple dancing together at home'],
    ['1530227222086-4037fdd5e723', 'A man and woman walking together'],
    ['1644446770253-5c6b45c38ba8', 'A man and woman sitting together at a table'],
    ['1627941433145-3ca08bb930f5', 'A couple sitting together at sunset'],
    ['1495345679747-53991aedf9c2', 'A couple walking hand in hand'],
    ['1506014299253-3725319c0f69', 'Two people holding hands'],
    ['1564020435666-f67ed5319a32', 'A close-up of two people holding hands'],
    ['1778110843326-71684d993dd7', 'A woman embracing her partner outdoors'],
    ['1460978812857-470ed1c77af0', 'A bride and groom sharing a wedding moment'],
    ['1705746401571-f56b8aeb4a99', 'A man and woman relaxing together on a couch'],
    ['1658691530647-8b1169ab7352', 'A couple together on a beach in wedding attire'],
    ['1611765083444-a3ce30f1c885', 'Two people sharing a toast over dinner'],
    ['1606787503066-794bb59c64bc', 'A man holding a woman close'],
    ['1597249844594-de80eb5cb76c', 'A man and woman holding hands while walking'],
    ['1758523668128-1ff5dd9eac87', 'A couple kissing and embracing in bed'],
  ].map(([id, alt]) => ({
    src: `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1100&q=85`,
    alt,
  }));

  function shuffle(items) {
    const shuffled = items.slice();
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
    }
    return shuffled;
  }

  function preloadPhoto(photo) {
    return new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(photo);
      image.onerror = () => resolve(null);
      image.src = photo.src;
    });
  }

  Promise.all(photos.map(preloadPhoto)).then((preloaded) => {
    if (!photoFrame.isConnected) return;
    const availablePhotos = preloaded.filter(Boolean);
    if (!availablePhotos.length) return;

    const sequence = shuffle(availablePhotos);
    let activePhoto = currentPhoto;
    let inactivePhoto = document.createElement('img');
    let activeIndex = 0;
    let transitionTimer;

    currentPhoto.src = sequence[activeIndex].src;
    currentPhoto.alt = sequence[activeIndex].alt;
    inactivePhoto.className = 'hero-photo';
    inactivePhoto.alt = '';
    inactivePhoto.setAttribute('aria-hidden', 'true');
    photoFrame.insertBefore(inactivePhoto, photoFrame.querySelector('.photo-wash'));

    window.setInterval(() => {
      if (!photoFrame.isConnected) return;
      const nextIndex = (activeIndex + 1) % sequence.length;
      const nextPhoto = sequence[nextIndex];
      inactivePhoto.src = nextPhoto.src;
      inactivePhoto.alt = nextPhoto.alt;
      inactivePhoto.removeAttribute('aria-hidden');
      activePhoto.setAttribute('aria-hidden', 'true');
      inactivePhoto.classList.add('is-active');
      activePhoto.classList.remove('is-active');

      window.clearTimeout(transitionTimer);
      transitionTimer = window.setTimeout(() => {
        [activePhoto, inactivePhoto] = [inactivePhoto, activePhoto];
        activePhoto.alt = nextPhoto.alt;
        activePhoto.removeAttribute('aria-hidden');
        inactivePhoto.alt = '';
        inactivePhoto.setAttribute('aria-hidden', 'true');
        activeIndex = nextIndex;
      }, 900);
    }, 60_000);
  });
})();
