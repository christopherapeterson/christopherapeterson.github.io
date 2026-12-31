function installNavigation() {
  const nav = document.querySelector('#site-nav');
  const header = nav.closest('.navbar-logo-left');
  const button = header.querySelector('.menu-button');
  const compact = matchMedia('(max-width: 991px)');

  // Tab from the open toggle directly into the links, in reading order.
  nav.before(button);
  nav.setAttribute('aria-label', 'Main');
  for (const link of nav.querySelectorAll('.nav-link')) {
    const label = link.textContent.trim();
    const word = document.createElement('span');
    word.className = 'nav-word';
    word.setAttribute('aria-hidden', 'true');
    link.setAttribute('aria-label', label);
    Array.from(label).forEach((letter, index) => {
      const glyph = document.createElement('span');
      glyph.textContent = letter;
      glyph.style.setProperty('--letter', index);
      word.append(glyph);
    });
    link.replaceChildren(word);
  }

  function setMenu(open, animate = false) {
    header.classList.toggle('menu-motion', animate);
    nav.classList.toggle('is-open', open);
    nav.inert = compact.matches && !open;
    button.setAttribute('aria-expanded', String(open));
  }

  setMenu(false);
  compact.addEventListener('change', () => setMenu(false));
  button.addEventListener('click', event => {
    setMenu(!nav.classList.contains('is-open'), event.detail > 0);
  });
  document.addEventListener('click', event => {
    if (!nav.classList.contains('is-open') || button.contains(event.target)) return;
    if (!nav.contains(event.target) || event.target.closest('a')) setMenu(false, event.detail > 0);
  });
  document.addEventListener('focusin', event => {
    if (nav.classList.contains('is-open') && !header.contains(event.target)) setMenu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav.classList.contains('is-open')) {
      setMenu(false);
      button.focus();
    }
  });
}

installNavigation();

function installDotCursor() {
  const mouseAvailable = matchMedia('(any-hover: hover) and (any-pointer: fine) and (forced-colors: none)');
  const canInvert = CSS.supports('backdrop-filter', 'invert(1)') ||
    CSS.supports('-webkit-backdrop-filter', 'invert(1)');
  if (!canInvert || !window.PointerEvent) return;

  const dot = document.createElement('div');
  dot.className = 'cursor-block';
  dot.hidden = true;
  dot.setAttribute('aria-hidden', 'true');
  document.body.append(dot);

  function hide() {
    if (dot.hidden) return;
    dot.hidden = true;
    document.documentElement.classList.remove('has-dot-cursor');
  }

  function follow(event) {
    if (!mouseAvailable.matches || event.pointerType !== 'mouse' || event.target instanceof HTMLIFrameElement) {
      hide();
      return;
    }
    dot.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0) translate(-50%, -50%)`;
    if (dot.hidden) {
      dot.hidden = false;
      document.documentElement.classList.add('has-dot-cursor');
    }
  }

  document.addEventListener('pointermove', follow, { passive: true });
  document.addEventListener('pointerover', follow, { passive: true });
  document.addEventListener('pointerdown', follow, { passive: true });
  document.addEventListener('pointerout', (event) => {
    if (!event.relatedTarget || event.relatedTarget instanceof HTMLIFrameElement) hide();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') hide();
  });
  window.addEventListener('blur', hide);
  window.addEventListener('pagehide', hide);
  mouseAvailable.addEventListener('change', hide);
}

installDotCursor();

// The liquid trail is optional. Keep the existing cursor independent of WebGL.
const trailMedia = matchMedia(
  '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)'
);
let removeTrail;
async function syncCursorTrail() {
  if (!trailMedia.matches) {
    removeTrail?.();
    removeTrail = undefined;
    return;
  }
  try {
    const { installCursorTrail } = await import('./cursor-trail.js');
    if (trailMedia.matches && !removeTrail) removeTrail = installCursorTrail();
  } catch {
    // Some graphics drivers lack the floating-point render targets used by the trail.
  }
}
trailMedia.addEventListener('change', syncCursorTrail);
syncCursorTrail();

const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const hero = document.querySelector('.title-container');

function installHeroZoom(stage) {
  const section = stage.closest('.section-hero');
  const bolt = stage.querySelector('.logo-img');
  let frame = 0;
  let progress = 0;
  let target = 0;

  function draw() {
    frame = 0;
    // Match the live Webflow interaction's 50% smoothing on each frame.
    progress = Math.abs(target - progress) < .0001 ? target : (progress + target) / 2;
    bolt.style.transform = `scale(${1 + 34 * progress})`;

    // The original background changes from #eceff2 to white between 3% and 72%.
    const tint = Math.min(1, Math.max(0, (progress - .03) / .69));
    stage.style.backgroundColor = `rgb(${236 + 19 * tint}, ${239 + 16 * tint}, ${242 + 13 * tint})`;
    if (progress !== target) frame = requestAnimationFrame(draw);
  }

  function sync() {
    const bounds = section.getBoundingClientRect();
    target = Math.min(1, Math.max(0, -bounds.top / bounds.height));
    if (target !== progress && !frame) frame = requestAnimationFrame(draw);
  }

  function setMotion() {
    if (motion.matches) {
      window.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      cancelAnimationFrame(frame);
      frame = progress = target = 0;
      bolt.style.removeProperty('transform');
      stage.style.removeProperty('background-color');
      return;
    }
    window.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    sync();
  }

  setMotion();
  motion.addEventListener('change', setMotion);
}

if (hero) installHeroZoom(hero);

if (hero && !motion.matches) {
  import('./canvas.js').then(() => hero.classList.add('is-animated')).catch(() => {
    // The still image is visible on devices without WebGL.
  });
}

const aboutAnimation = document.querySelector('.about-animation');
if (aboutAnimation) {
  let inView = false;

  function updatePlayback() {
    if (!inView || motion.matches) {
      aboutAnimation.pause();
      return;
    }
    // The poster stays visible if the browser blocks autoplay.
    aboutAnimation.play().catch(() => {});
  }

  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updatePlayback();
  });
  observer.observe(aboutAnimation);
  motion.addEventListener('change', updatePlayback);
}

const scene = document.querySelector('.spline-scene canvas');
if (scene && !motion.matches) {
  let app;
  let loading;
  let visible = false;
  async function loadScene() {
    const { Application } = await import('https://cdn.jsdelivr.net/npm/@splinetool/runtime@2.0.184/build/runtime.js');
    app = new Application(scene);
    await app.load('/media/contact.splinecode');
    if (!visible) app.stop();
  }
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && !loading) loading = loadScene().catch(() => { scene.hidden = true; });
    else if (app) visible ? app.play() : app.stop();
  });
  observer.observe(scene);
}

if (['noaverage.agency', 'www.noaverage.agency'].includes(location.hostname)) {
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  const tag = document.createElement('script');
  tag.async = true;
  tag.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-MB2QSXM';
  document.head.append(tag);
}
