// Fullscreen & browser interaction lock:
// Uses the W3C Keyboard Lock API (navigator.keyboard.lock()) inside Fullscreen API
// plus capture-phase preventDefault guards (never stopPropagation, so in-game Ctrl+Q
// skill level-ups and Escape menus continue working) and beforeunload fallback.

const BLOCKED_CTRL_CODES = new Set([
  'KeyQ', 'KeyW', 'KeyR', 'KeyT', 'KeyN', 'KeyS', 'KeyP', 'KeyF',
  'KeyU', 'KeyH', 'KeyJ', 'KeyD', 'KeyO', 'KeyL', 'KeyG', 'KeyE',
  'KeyK', 'Tab',
  'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5',
  'Digit6', 'Digit7', 'Digit8', 'Digit9',
  'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract',
]);

const BLOCKED_CTRL_KEYS = new Set([
  'q', 'w', 'r', 't', 'n', 's', 'p', 'f', 'u', 'h', 'j', 'd', 'o', 'l',
  'g', 'e', 'k', 'tab', '=', '-', '+',
]);

const BLOCKED_CTRL_SHIFT_CODES = new Set(['KeyQ', 'KeyW', 'KeyI', 'KeyJ']);

const ESC_HOLD_MS = 1500;

let _initialized = false;
let _gameActive = false;
let _isHostClient = false;
let _escHoldTimer = null;

export function isFullscreen() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}

export function setGameActive(active) {
  _gameActive = !!active;
}

export function setHostClient(isHost) {
  _isHostClient = !!isHost;
}

function lockKeyboard() {
  try {
    if (navigator.keyboard && typeof navigator.keyboard.lock === 'function') {
      Promise.resolve(navigator.keyboard.lock()).catch(() => {});
    }
  } catch (_) {}
}

function unlockKeyboard() {
  try {
    if (navigator.keyboard && typeof navigator.keyboard.unlock === 'function') {
      navigator.keyboard.unlock();
    }
  } catch (_) {}
}

export async function enterFullscreen() {
  const el = document.documentElement;
  if (!el) return false;
  try {
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return false;
    try {
      await Promise.resolve(req.call(el, { navigationUI: 'hide' }));
    } catch (_) {
      await Promise.resolve(req.call(el));
    }
    if (isFullscreen()) lockKeyboard();
    return isFullscreen();
  } catch (_) {
    return false;
  }
}

export async function exitFullscreen() {
  clearEscHoldTimer();
  unlockKeyboard();
  try {
    const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
    if (exitFn && isFullscreen()) {
      await Promise.resolve(exitFn.call(document));
    }
  } catch (_) {}
}

export function toggleFullscreen() {
  if (isFullscreen()) return exitFullscreen();
  return enterFullscreen();
}

function clearEscHoldTimer() {
  if (_escHoldTimer) {
    clearTimeout(_escHoldTimer);
    _escHoldTimer = null;
  }
}

function updateFullscreenButtons() {
  const fs = isFullscreen();
  const btnSettings = document.getElementById('btn-fullscreen');
  if (btnSettings) {
    btnSettings.textContent = fs ? 'Thoát toàn màn hình (Giữ Esc)' : 'Toàn màn hình (F11)';
  }
  const btnHome = document.getElementById('btn-fullscreen-home');
  if (btnHome) {
    btnHome.textContent = fs ? '✕ Thoát toàn màn hình' : '⛶ Toàn màn hình';
  }
}

function isEditableTarget(target) {
  if (!target || !(target instanceof Element)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

function onFullscreenChange() {
  const fs = isFullscreen();
  if (fs) {
    document.documentElement.classList.add('fs-locked');
    lockKeyboard();
  } else {
    clearEscHoldTimer();
    unlockKeyboard();
    document.documentElement.classList.remove('fs-locked');
  }
  updateFullscreenButtons();
}

function onKeyDownCapture(e) {
  // Intercept F11 so it uses Fullscreen API (which supports Keyboard Lock) instead of browser F11 mode
  if (e.code === 'F11' || e.key === 'F11') {
    e.preventDefault();
    if (!e.repeat) toggleFullscreen();
    return;
  }

  // Always block reload shortcuts (Ctrl/Meta+R, Ctrl+Shift+R, F5, Ctrl+F5) regardless of fullscreen/game state
  const isReloadKey = ((e.ctrlKey || e.metaKey) && (e.code === 'KeyR' || (e.key || '').toLowerCase() === 'r'))
    || e.code === 'F5' || e.key === 'F5' || e.code === 'BrowserRefresh' || e.key === 'BrowserRefresh';
  if (isReloadKey) {
    e.preventDefault();
    return;
  }

  const fs = isFullscreen();
  const keyLower = (e.key || '').toLowerCase();
  const isSourceOrDevToolsShortcut =
    e.code === 'F12' || e.key === 'F12' ||
    ((e.ctrlKey || e.metaKey) && (
      e.code === 'KeyU' || keyLower === 'u' ||
      e.code === 'KeyS' || keyLower === 's' ||
      (e.shiftKey && (
        e.code === 'KeyI' || keyLower === 'i' ||
        e.code === 'KeyJ' || keyLower === 'j'
      ))
    ));

  if (!_isHostClient && isSourceOrDevToolsShortcut) {
    e.preventDefault();
    return;
  }

  // Hold Escape for 1.5s to exit fullscreen; keep Escape propagating so game menus work
  if (e.code === 'Escape' || e.key === 'Escape') {
    if (fs && !e.repeat && !_escHoldTimer) {
      _escHoldTimer = setTimeout(() => {
        _escHoldTimer = null;
        if (isFullscreen()) exitFullscreen();
      }, ESC_HOLD_MS);
    }
    return;
  }

  // On host client outside fullscreen, keep DevTools (F12, Ctrl+Shift+I/J) and View Source (Ctrl+U) unrestricted
  if (_isHostClient && !fs && isSourceOrDevToolsShortcut) {
    return;
  }

  if (!fs && !_gameActive) return;

  if (e.ctrlKey || e.metaKey) {
    if (
      BLOCKED_CTRL_CODES.has(e.code) ||
      BLOCKED_CTRL_KEYS.has(keyLower) ||
      (e.shiftKey && (BLOCKED_CTRL_SHIFT_CODES.has(e.code) || BLOCKED_CTRL_SHIFT_CODES.has(`Key${keyLower.toUpperCase()}`)))
    ) {
      // Prevent browser shortcut (e.g. Ctrl+Q, Ctrl+W, Ctrl+R) WITHOUT stopPropagation,
      // so the game's own Ctrl+Q ability level-up listener still receives the event.
      e.preventDefault();
      return;
    }
  }

  if (e.altKey && (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    return;
  }

  if (e.code === 'BrowserBack' || e.key === 'BrowserBack' || e.code === 'F5' || e.key === 'F5') {
    e.preventDefault();
  }
}

function onKeyUpCapture(e) {
  if (e.code === 'Escape' || e.key === 'Escape') {
    clearEscHoldTimer();
  }
}

function onBeforeUnload(e) {
  e.preventDefault();
  e.returnValue = '';
}

function onLockedInteractionGuard(e) {
  if (e.type === 'contextmenu' && !_isHostClient && !isEditableTarget(e.target)) {
    e.preventDefault();
    return;
  }
  if (!isFullscreen()) return;
  if (isEditableTarget(e.target)) return;
  e.preventDefault();
}

function onWheelCapture(e) {
  if (isFullscreen() && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
  }
}

export function initFullscreenLock() {
  if (_initialized) return;
  _initialized = true;

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  window.addEventListener('keydown', onKeyDownCapture, { capture: true });
  window.addEventListener('keyup', onKeyUpCapture, { capture: true });
  window.addEventListener('blur', clearEscHoldTimer);
  window.addEventListener('beforeunload', onBeforeUnload);

  document.addEventListener('contextmenu', onLockedInteractionGuard, { capture: true });
  document.addEventListener('dragstart', onLockedInteractionGuard, { capture: true });
  document.addEventListener('selectstart', onLockedInteractionGuard, { capture: true });
  window.addEventListener('wheel', onWheelCapture, { passive: false, capture: true });

  document.getElementById('btn-fullscreen')?.addEventListener('click', () => {
    toggleFullscreen();
  });
  document.getElementById('btn-fullscreen-home')?.addEventListener('click', () => {
    toggleFullscreen();
  });

  updateFullscreenButtons();
}
