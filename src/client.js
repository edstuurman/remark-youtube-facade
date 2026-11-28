/**
 * Progressive Enhancement: click-to-load YouTube facades.
 *
 * Markup is generated at build time by `remark-youtube-facade`. No iframe (and no
 * Google/YouTube script, cookie, or request beyond the thumbnail) is loaded
 * until a visitor activates the play button.
 */

const DEFAULT_SELECTOR = '.youtube-embed';
const BUTTON_SELECTOR = '.youtube-embed-btn';

/** @type {(() => void) | null} */
let activeCleanup = null;

/**
 * Initialize click-to-load behavior (and optional `#video` hash autoplay) for
 * YouTube facade figures. Safe to call multiple times; re-binding replaces any
 * previously registered listeners.
 *
 * @param {object} [options]
 * @param {string} [options.selector='.youtube-embed']
 * @param {(info: { videoId: string; path: string }) => void} [options.onPlay]
 * @param {boolean} [options.nocookie=true]
 * @param {boolean} [options.enableHashAutoplay=true]
 * @returns {() => void} Cleanup function that removes the registered listeners.
 */
export function initYouTubeFacades(options = {}) {
  if (typeof document === 'undefined') {
    return () => {};
  }

  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  const {
    selector = DEFAULT_SELECTOR,
    onPlay,
    nocookie = true,
    enableHashAutoplay = true,
  } = options;

  /** @param {HTMLElement} figure */
  function loadPlayer(figure) {
    const videoId = figure.dataset?.videoId;
    if (!videoId || figure.querySelector('iframe')) return;

    onPlay?.({ videoId, path: window.location.pathname });

    const domain = nocookie ? 'https://www.youtube-nocookie.com' : 'https://www.youtube.com';
    const iframe = document.createElement('iframe');
    iframe.src = `${domain}/embed/${videoId}?autoplay=1&rel=0`;
    iframe.title = figure.dataset?.title || 'YouTube video player';
    iframe.allow =
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';

    const button = figure.querySelector(BUTTON_SELECTOR);
    button?.replaceWith(iframe);
    figure.classList.add('is-playing');
    iframe.focus();
  }

  /** @param {MouseEvent} event */
  function handleClick(event) {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest(BUTTON_SELECTOR);
    if (!button) return;
    const figure = button.closest(selector);
    if (figure instanceof HTMLElement) {
      event.preventDefault();
      event.stopPropagation();
      loadPlayer(figure);
    }
  }

  function checkVideoHash() {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash;
    if (!hash || !/^#video(-\d+)?$/.test(hash)) return;
    const target =
      document.getElementById(hash.slice(1)) ?? document.querySelector(selector);
    if (target instanceof HTMLElement && target.matches(selector)) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      loadPlayer(target);
    }
  }

  document.addEventListener('click', handleClick);

  let domReadyListener = null;
  if (enableHashAutoplay && typeof window !== 'undefined') {
    if (document.readyState === 'loading') {
      domReadyListener = checkVideoHash;
      document.addEventListener('DOMContentLoaded', domReadyListener, { once: true });
    } else {
      checkVideoHash();
    }
    window.addEventListener('hashchange', checkVideoHash);
  }

  const cleanup = () => {
    document.removeEventListener('click', handleClick);
    if (domReadyListener) {
      document.removeEventListener('DOMContentLoaded', domReadyListener);
    }
    if (enableHashAutoplay && typeof window !== 'undefined') {
      window.removeEventListener('hashchange', checkVideoHash);
    }
    if (activeCleanup === cleanup) {
      activeCleanup = null;
    }
  };

  activeCleanup = cleanup;
  return cleanup;
}

if (typeof document !== 'undefined') {
  initYouTubeFacades();
}

export default initYouTubeFacades;
