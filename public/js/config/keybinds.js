export const DEFAULT_KEYBINDS = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  jump: 'Space',
  abilityC: 'KeyC',
  abilityQ: 'KeyQ',
  abilityE: 'KeyE',
  abilityX: 'KeyX',
  spellF: 'KeyF',
  spellG: 'KeyG',
  reload: 'KeyR',
  recall: 'KeyB',
  shop: 'KeyP',
  ward: 'KeyT',
  ping: 'KeyZ',
  expandMap: 'KeyM',
  scoreboard: 'Tab',
  chat: 'Enter',
  item1: 'Digit1',
  item2: 'Digit2',
  item3: 'Digit3',
  item4: 'Digit4',
  item5: 'Digit5',
  item6: 'Digit6',
};

export const KEYBIND_LABELS = {
  moveForward: 'Tiến lên',
  moveBackward: 'Lùi lại',
  moveLeft: 'Sang trái',
  moveRight: 'Sang phải',
  jump: 'Nhảy',
  abilityC: 'Chiêu 1 (C)',
  abilityQ: 'Chiêu 2 (Q)',
  abilityE: 'Chiêu 3 (E)',
  abilityX: 'Chiêu cuối (X)',
  spellF: 'Phép bổ trợ 1',
  spellG: 'Phép bổ trợ 2',
  reload: 'Nạp đạn',
  recall: 'Biến về',
  shop: 'Cửa hàng',
  ward: 'Cắm mắt',
  ping: 'Ping bản đồ',
  expandMap: 'Mở rộng bản đồ',
  scoreboard: 'Bảng điểm',
  chat: 'Mở Chat',
  item1: 'Trang bị ô 1',
  item2: 'Trang bị ô 2',
  item3: 'Trang bị ô 3',
  item4: 'Trang bị ô 4',
  item5: 'Trang bị ô 5',
  item6: 'Trang bị ô 6',
};

export const DEFAULT_SETTINGS = {
  sensitivity: 1.0,
  fov: 85,
  maxFps: 240,
  graphics: 'medium',
  masterVolume: 0.7,
  crosshairColor: '#00ffcc',
  keybinds: { ...DEFAULT_KEYBINDS },
};

const STORAGE_KEY = 'lov_rift_settings_v1';

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      keybinds: { ...DEFAULT_KEYBINDS, ...(parsed.keybinds || {}) },
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function resetSettings() {
  const fresh = structuredClone(DEFAULT_SETTINGS);
  saveSettings(fresh);
  return fresh;
}

export function formatKeyCode(code) {
  if (!code) return '?';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Space') return 'SPACE';
  if (code === 'Tab') return 'TAB';
  if (code === 'Enter') return 'ENTER';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'CTRL';
  return code.toUpperCase();
}

export function rebindKey(settings, action, newCode) {
  const oldCode = settings.keybinds[action];
  for (const [k, v] of Object.entries(settings.keybinds)) {
    if (k !== action && v === newCode) {
      settings.keybinds[k] = oldCode;
    }
  }
  settings.keybinds[action] = newCode;
  saveSettings(settings);
}
