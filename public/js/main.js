import {
  loadSettings,
  saveSettings,
  resetSettings,
  rebindKey,
  formatKeyCode,
  KEYBIND_LABELS,
} from './config/keybinds.js';
import { NetworkClient } from './engine/network.js';
import { GameEngine } from './engine/game.js';
import { LobbyUI } from './ui/lobby_ui.js';
import { HudUI } from './ui/hud_ui.js';
import { ShopUI } from './ui/shop_ui.js';
import { initFullscreenLock, setGameActive, setHostClient } from './ui/fullscreen_lock.js';
import { soundEngine } from './engine/audio.js';
import { preloadRiftGLB } from './engine/map.js';
import { preloadCommonModels, preloadAgentGLB } from './engine/models.js';
import { AGENT_MAP, getAgentPortraitDataURL, preloadAbilityIcons } from './config/agents.js';
import { SUMMONER_SPELLS } from './config/items.js';

// Remove any stale saved player name (including old default Duong404 / Dương404) so name starts empty
const STALE_DEFAULT_NAMES = new Set(['duong404', 'dương404']);
function clearStaleDefaultNames() {
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (/^(lov_)?(player_?name|user_?name|nickname|name)$/i.test(k)) {
        keysToRemove.push(k);
        continue;
      }
      const val = (localStorage.getItem(k) || '').trim();
      if (STALE_DEFAULT_NAMES.has(val.toLowerCase())) {
        keysToRemove.push(k);
      } else if (val.startsWith('{')) {
        try {
          const parsed = JSON.parse(val);
          if (parsed && typeof parsed === 'object') {
            let changed = false;
            if ('playerName' in parsed) {
              delete parsed.playerName;
              changed = true;
            }
            for (const pk of Object.keys(parsed)) {
              if (typeof parsed[pk] === 'string' && STALE_DEFAULT_NAMES.has(parsed[pk].trim().toLowerCase())) {
                delete parsed[pk];
                changed = true;
              }
            }
            if (changed) localStorage.setItem(k, JSON.stringify(parsed));
          }
        } catch {}
      }
    }
    for (const k of keysToRemove) localStorage.removeItem(k);
  } catch {
    // ignore storage access issues
  }
}
clearStaleDefaultNames();

// Immediately warm browser Cache API & parse Summoner's Rift 3D + common champion/weapon/hands GLBs!
preloadRiftGLB();
preloadCommonModels();

let settings = loadSettings();
soundEngine.setVolume(settings.masterVolume);
document.documentElement.style.setProperty('--ch-color', settings.crosshairColor || '#00ffcc');

const network = new NetworkClient();
network.connect();

let activeGame = null;
let lastLaunchParams = null;
const hudUI = new HudUI(settings);
const shopUI = new ShopUI();
shopUI.prewarm();
preloadAbilityIcons();
initFullscreenLock();

function showToast(msg) {
  const el = document.getElementById('toast-banner');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 3200);
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  document.getElementById(id)?.classList.add('active');
}

function launchMatch({
  mode,
  roster,
  localPlayerId,
  isOnlineHost,
  roomId,
  mapId = 'summoners_rift',
  matchId = null,
  seed = 0,
  resumeState = null,
}) {
  lastLaunchParams = { mode, roster, localPlayerId, isOnlineHost, roomId, mapId, matchId, seed };
  if (activeGame) {
    activeGame.destroy();
    activeGame = null;
  }
  showScreen('screen-game');
  document.getElementById('modal-endgame')?.classList.add('hidden');

  const canvas = document.getElementById('game-canvas');
  activeGame = new GameEngine({
    canvas,
    settings,
    network,
    hud: hudUI,
    shop: shopUI,
    onOpenSettings: () => openSettingsModal(true),
    onEndMatch: ({ winnerTeam, localTeam, champions, time }) => {
      network.send({
        type: 'end_match_session',
        matchEnded: true,
        matchId: matchId || activeGame?.matchId || null,
        roomId: roomId || activeGame?.roomId || null,
      });
      const won = winnerTeam === localTeam;
      document.getElementById('endgame-title').textContent = won ? 'CHIẾN THẮNG!' : 'THẤT BẠI';
      document.getElementById('endgame-title').style.color = won ? '#0ac8b9' : '#e84057';
      const m = Math.floor(time / 60);
      const s = Math.floor(time % 60);
      document.getElementById('endgame-subtitle').textContent = `Nhà chính ${winnerTeam === 'blue' ? 'Đội Đỏ' : 'Đội Xanh'} đã sụp đổ (${m}p ${s}s)`;
      const mvp = [...champions].sort((a, b) => (b.kills * 3 + b.assists - b.deaths + (b.dmgDealt || 0) / 1500) - (a.kills * 3 + a.assists - a.deaths + (a.dmgDealt || 0) / 1500))[0];
      document.getElementById('endgame-stats').innerHTML = champions
        .map((c) => `<div style="display:flex;justify-content:space-between;padding:5px 8px;border-bottom:1px solid rgba(255,255,255,.08)">
          <span style="color:${c.team === 'blue' ? '#0ac8b9' : '#e84057'}"><b>${c.agent.name}</b> (${c.name})${mvp && c.id === mvp.id ? ' <span style="color:#facc15;font-weight:900">★ MVP</span>' : ''}</span>
          <span>${c.kills}/${c.deaths}/${c.assists} · ${c.cs} CS · <b style="color:#facc15">${(c.dmgDealt || 0).toLocaleString('vi-VN')} ST</b></span>
        </div>`).join('');
      document.getElementById('modal-endgame')?.classList.remove('hidden');
    },
  });
  activeGame.startMatch({
    mode,
    roster,
    localPlayerId,
    isOnlineHost,
    roomId,
    mapId,
    matchId,
    seed,
    resumeState,
  });
  setGameActive(true);
}

const lobbyUI = new LobbyUI({
  network,
  onLaunchMatch: launchMatch,
  onToast: showToast,
});

// Listen for host-triggered online match start
network.on('match_started', (msg) => {
  clearPendingHomeAction();
  lobbyUI.cancelPendingSoloLaunch();
  if (activeGame && !activeGame.ended && msg.matchId && activeGame.matchId === msg.matchId) {
    return;
  }
  launchMatch({
    mode: 'online',
    roster: msg.roster,
    localPlayerId: network.clientId,
    isOnlineHost: msg.hostId === network.clientId,
    roomId: msg.roomId,
    mapId: msg.mapId || 'summoners_rift',
    matchId: msg.matchId || null,
    seed: msg.seed || 0,
  });
});

// Fetch server info (Host vs Non-Host, Public HTTPS vs LAN)
fetch('/api/info')
  .then((r) => r.json())
  .then((info) => {
    if (typeof info.isHost === 'boolean') {
      setHostClient(info.isHost);
    }
    const isHost = typeof info.isHost === 'boolean'
      ? info.isHost
      : ['localhost', '127.0.0.1'].includes(location.hostname);
    if (location.protocol === 'https:' || !isHost) {
      document.getElementById('home-server-info').textContent = `Đang chạy trực tuyến công khai · Chia sẻ link: ${location.origin}`;
    } else {
      const lan = info.lanIps && info.lanIps.length ? `http://${info.lanIps[0]}:${info.port}` : location.origin;
      document.getElementById('home-server-info').textContent = `Máy chủ Trực tuyến Sẵn sàng · Link mời LAN: ${lan}`;
    }
  })
  .catch(() => {
    document.getElementById('home-server-info').textContent = 'Đang chạy cục bộ';
  });

// Home Screen Name Gate & Buttons
const homeNameInput = document.getElementById('home-player-name');
const lobbyNameInput = document.getElementById('lobby-name-input');
if (homeNameInput) homeNameInput.value = '';
if (lobbyNameInput) lobbyNameInput.value = '';

function getValidHomeName() {
  return (homeNameInput?.value || '').trim();
}

function syncHomeNameGate() {
  const name = getValidHomeName();
  const hasName = name.length > 0;
  const gatedIds = [
    'btn-mode-bot',
    'btn-mode-practice',
    'btn-mode-online',
    'home-room-code',
    'btn-home-join',
    'btn-open-howto',
    'btn-open-settings',
  ];
  for (const id of gatedIds) {
    const el = document.getElementById(id);
    if (el) el.disabled = !hasName;
  }

  const card = document.getElementById('home-launcher-card');
  const actionsBar = document.getElementById('home-actions-bar');
  const hint = document.getElementById('home-name-hint');
  const badge = document.getElementById('home-req-badge');
  card?.classList.toggle('name-locked', !hasName);
  card?.classList.toggle('name-ready', hasName);
  actionsBar?.classList.toggle('name-locked', !hasName);
  if (badge) {
    badge.textContent = hasName ? 'ĐÃ XÁC NHẬN' : 'BẮT BUỘC';
    badge.classList.toggle('ready', hasName);
  }
  if (hint) {
    hint.textContent = hasName
      ? `✓ Sẵn sàng tác chiến: ${name}`
      : '⚠ Vui lòng đặt tên trước khi truy cập chế độ chơi hoặc menu';
    hint.classList.toggle('ready', hasName);
  }
}

function promptRequiredName() {
  showToast('Vui lòng đặt tên trước khi thực hiện bất kỳ thao tác nào!');
  if (homeNameInput) {
    homeNameInput.classList.remove('input-shake');
    void homeNameInput.offsetWidth;
    homeNameInput.classList.add('input-shake');
    homeNameInput.focus();
  }
}

function requireHomeName() {
  const name = getValidHomeName();
  if (!name) {
    promptRequiredName();
    return null;
  }
  return name;
}

homeNameInput?.addEventListener('input', syncHomeNameGate);
homeNameInput?.addEventListener('change', syncHomeNameGate);
homeNameInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !getValidHomeName()) {
    e.preventDefault();
    promptRequiredName();
  }
});
document.getElementById('home-room-code')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!requireHomeName()) return;
    document.getElementById('btn-home-join')?.click();
  }
});
document.getElementById('home-launcher-card')?.addEventListener('click', (e) => {
  if (!getValidHomeName() && e.target !== homeNameInput) {
    promptRequiredName();
  }
});
document.getElementById('home-actions-bar')?.addEventListener('click', () => {
  if (!getValidHomeName()) {
    promptRequiredName();
  }
});
window.addEventListener('pageshow', () => {
  if (homeNameInput && STALE_DEFAULT_NAMES.has(homeNameInput.value.trim().toLowerCase())) {
    homeNameInput.value = '';
  }
  syncHomeNameGate();
});
syncHomeNameGate();

let pendingHomeAction = null;
let lastAcceptedName = '';
let _lastRejectStamp = 0;
let _lastRejectText = '';

function clearPendingHomeAction() {
  if (pendingHomeAction?.timerId) {
    clearTimeout(pendingHomeAction.timerId);
  }
  pendingHomeAction = null;
}

function submitHomeAction(kind, payload) {
  if (pendingHomeAction) {
    showToast('Đang xử lý yêu cầu, vui lòng chờ...');
    return;
  }
  const timerId = setTimeout(() => {
    if (!pendingHomeAction) return;
    clearPendingHomeAction();
    showToast('Kết nối máy chủ quá thời gian. Vui lòng thử lại!');
  }, 6000);
  pendingHomeAction = {
    kind,
    name: payload.name,
    payload,
    sent: false,
    timerId,
  };
  const sent = network.send(payload);
  if (sent) {
    pendingHomeAction.sent = true;
  } else {
    showToast('Đang kết nối lại máy chủ...');
    network.connect();
  }
}

function handleNameRejection(msg) {
  const errMsg = msg?.message || 'Tên tài khoản không hợp lệ hoặc đã có người sử dụng!';
  const now = performance.now();
  if (errMsg === _lastRejectText && now - _lastRejectStamp < 100) {
    return;
  }
  _lastRejectStamp = now;
  _lastRejectText = errMsg;

  clearPendingHomeAction();
  showToast(errMsg);

  const onHome = document.getElementById('screen-home')?.classList.contains('active');
  if (onHome || !document.getElementById('screen-lobby')?.classList.contains('active')) {
    const hint = document.getElementById('home-name-hint');
    if (hint) {
      hint.textContent = `⚠ ${errMsg}`;
      hint.classList.remove('ready');
    }
    if (homeNameInput) {
      homeNameInput.classList.remove('input-shake');
      void homeNameInput.offsetWidth;
      homeNameInput.classList.add('input-shake');
      homeNameInput.focus();
    }
  }
}

network.on('welcome', (msg) => {
  if (typeof msg?.isHost === 'boolean') {
    setHostClient(msg.isHost);
  }
  if (msg?.hasResume) {
    clearPendingHomeAction();
    return;
  }
  if (pendingHomeAction && !pendingHomeAction.sent) {
    const sent = network.send(pendingHomeAction.payload);
    if (sent) {
      pendingHomeAction.sent = true;
    } else {
      clearPendingHomeAction();
      showToast('Không thể gửi yêu cầu tới máy chủ.');
    }
  }
});

network.on('connected', (isConnected) => {
  if (!isConnected && pendingHomeAction) {
    pendingHomeAction.sent = false;
  }
});

network.on('name_accepted', (msg) => {
  const acceptedName = (msg?.name || pendingHomeAction?.name || getValidHomeName()).trim();
  if (acceptedName) lastAcceptedName = acceptedName;
  if (!pendingHomeAction) return;
  if (pendingHomeAction.kind !== 'bot' && pendingHomeAction.kind !== 'practice') return;
  const mode = msg?.pendingMode || pendingHomeAction.kind;
  const name = acceptedName || pendingHomeAction.name;
  clearPendingHomeAction();
  lobbyUI.setMode(mode, name, lastAcceptedName || name);
  showScreen('screen-lobby');
});

network.on('room_created', () => {
  const activeName = (homeNameInput?.value || lobbyNameInput?.value || pendingHomeAction?.name || '').trim();
  if (activeName) lastAcceptedName = activeName;
  if (pendingHomeAction && pendingHomeAction.kind === 'online') {
    const name = pendingHomeAction.name || activeName;
    clearPendingHomeAction();
    lobbyUI.setMode('online', name, lastAcceptedName || name);
    showScreen('screen-lobby');
  }
});

network.on('room_joined', () => {
  const activeName = (homeNameInput?.value || lobbyNameInput?.value || pendingHomeAction?.name || '').trim();
  if (activeName) lastAcceptedName = activeName;
  if (pendingHomeAction && pendingHomeAction.kind === 'join') {
    const name = pendingHomeAction.name || activeName;
    clearPendingHomeAction();
    lobbyUI.setMode('online', name, lastAcceptedName || name);
    showScreen('screen-lobby');
  }
});

network.on('name_rejected', (msg) => {
  handleNameRejection(msg);
});

network.on('error', (msg) => {
  if (msg?.code === 'NAME_IN_USE' || msg?.code === 'EMPTY_NAME') {
    handleNameRejection(msg);
    return;
  }
  if (pendingHomeAction) {
    clearPendingHomeAction();
  }
});

network.on('session_replaced', (msg) => {
  clearPendingHomeAction();
  lobbyUI.cancelPendingSoloLaunch();
  setGameActive(false);
  if (activeGame) {
    activeGame.destroy();
    activeGame = null;
  }
  if (document.pointerLockElement) {
    try { document.exitPointerLock(); } catch (_) {}
  }
  for (const mid of ['modal-settings', 'modal-endgame', 'modal-howto', 'modal-scoreboard', 'modal-shop']) {
    document.getElementById(mid)?.classList.add('hidden');
  }
  network.room = null;
  syncHomeNameGate();
  showScreen('screen-home');
  showToast(msg?.message || 'Kết nối từ IP này đã được mở ở phiên khác; phiên cũ đã dừng.');
});

network.on('resume_match', (msg) => {
  clearPendingHomeAction();
  lobbyUI.cancelPendingSoloLaunch();
  if (activeGame && !activeGame.ended && msg.matchId && activeGame.matchId === msg.matchId) {
    return;
  }
  const resumeName = (msg.name || '').trim();
  if (resumeName) lastAcceptedName = resumeName;
  if (homeNameInput) homeNameInput.value = resumeName;
  if (lobbyNameInput) lobbyNameInput.value = resumeName;
  syncHomeNameGate();
  lobbyUI.setMode(msg.mode || 'bot', resumeName, resumeName);
  network.room = msg.room || null;
  if (msg.room && msg.mode === 'online') {
    lobbyUI.renderOnlineTeams(msg.room);
  }
  launchMatch({
    mode: msg.mode || 'bot',
    roster: msg.roster || [],
    localPlayerId: msg.localPlayerId || network.clientId,
    isOnlineHost: msg.mode !== 'online' || msg.hostId === network.clientId,
    roomId: msg.roomId || null,
    mapId: msg.mapId || 'summoners_rift',
    matchId: msg.matchId || null,
    seed: msg.seed || 0,
    resumeState: {
      playerProgress: msg.playerProgress || null,
      matchProgress: msg.matchProgress || null,
    },
  });
});

document.getElementById('btn-mode-online')?.addEventListener('click', () => {
  const name = requireHomeName();
  if (!name) return;
  submitHomeAction('online', {
    type: 'create_room',
    name,
    mapId: 'summoners_rift',
    agentId: lobbyUI.selectedAgentId,
    spellF: lobbyUI.spellF,
    spellG: lobbyUI.spellG,
  });
});

document.getElementById('btn-home-join')?.addEventListener('click', () => {
  const name = requireHomeName();
  if (!name) return;
  const code = document.getElementById('home-room-code').value.trim().toUpperCase();
  if (!code) return showToast('Vui lòng nhập Mã Phòng!');
  submitHomeAction('join', {
    type: 'join_room',
    roomId: code,
    name,
    agentId: lobbyUI.selectedAgentId,
  });
});

document.getElementById('btn-mode-bot')?.addEventListener('click', () => {
  const name = requireHomeName();
  if (!name) return;
  submitHomeAction('bot', {
    type: 'claim_name',
    name,
    pendingMode: 'bot',
  });
});

document.getElementById('btn-mode-practice')?.addEventListener('click', () => {
  const name = requireHomeName();
  if (!name) return;
  submitHomeAction('practice', {
    type: 'claim_name',
    name,
    pendingMode: 'practice',
  });
});

document.getElementById('btn-lobby-back')?.addEventListener('click', () => {
  clearPendingHomeAction();
  lobbyUI.cancelPendingSoloLaunch();
  if (network.roomId) network.send({ type: 'leave_room' });
  syncHomeNameGate();
  showScreen('screen-home');
});

// Modals: How To Play & Settings
document.getElementById('btn-open-howto')?.addEventListener('click', () => {
  if (!requireHomeName()) return;
  document.getElementById('modal-howto')?.classList.remove('hidden');
});
document.getElementById('btn-lobby-howto')?.addEventListener('click', () => {
  if (!lobbyUI._requireName()) return;
  document.getElementById('modal-howto')?.classList.remove('hidden');
});

function openSettingsModal(inGame = false) {
  document.getElementById('btn-resume-game')?.classList.toggle('hidden', !inGame);
  document.getElementById('btn-quit-match')?.classList.toggle('hidden', !inGame);

  document.getElementById('set-sens').value = settings.sensitivity;
  document.getElementById('val-sens').textContent = settings.sensitivity.toFixed(1);
  document.getElementById('set-fov').value = settings.fov;
  document.getElementById('val-fov').textContent = settings.fov;
  document.getElementById('set-graphics').value = settings.graphics;
  const fpsEl = document.getElementById('set-fps');
  if (fpsEl) fpsEl.value = String(settings.maxFps ?? 240);
  document.getElementById('set-vol').value = settings.masterVolume;
  document.getElementById('val-vol').textContent = `${Math.round(settings.masterVolume * 100)}%`;
  document.getElementById('set-ch-color').value = settings.crosshairColor;

  renderKeybindsEditor();
  document.getElementById('modal-settings')?.classList.remove('hidden');
}

function renderKeybindsEditor() {
  const list = document.getElementById('keybinds-list');
  if (!list) return;
  list.innerHTML = '';
  for (const [action, label] of Object.entries(KEYBIND_LABELS)) {
    const row = document.createElement('div');
    row.className = 'kb-row';
    const btn = document.createElement('button');
    btn.className = 'kb-btn';
    btn.textContent = formatKeyCode(settings.keybinds[action]);
    btn.addEventListener('click', () => {
      btn.classList.add('listening');
      btn.textContent = 'NHẤN PHÍM...';
      const handler = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        window.removeEventListener('keydown', handler, true);
        if (ev.code !== 'Escape') {
          rebindKey(settings, action, ev.code);
          if (activeGame) activeGame.applySettings(settings);
        }
        renderKeybindsEditor();
      };
      window.addEventListener('keydown', handler, true);
    });
    row.innerHTML = `<span>${label}</span>`;
    row.appendChild(btn);
    list.appendChild(row);
  }
}

document.getElementById('btn-open-settings')?.addEventListener('click', () => {
  if (!requireHomeName()) return;
  openSettingsModal(false);
});
document.getElementById('btn-lobby-settings')?.addEventListener('click', () => {
  if (!lobbyUI._requireName()) return;
  openSettingsModal(false);
});

document.getElementById('set-sens')?.addEventListener('input', (e) => {
  settings.sensitivity = Number(e.target.value);
  document.getElementById('val-sens').textContent = settings.sensitivity.toFixed(1);
  saveSettings(settings);
  if (activeGame) activeGame.applySettings(settings);
});
document.getElementById('set-fov')?.addEventListener('input', (e) => {
  settings.fov = Number(e.target.value);
  document.getElementById('val-fov').textContent = settings.fov;
  saveSettings(settings);
  if (activeGame) activeGame.applySettings(settings);
});
document.getElementById('set-graphics')?.addEventListener('change', (e) => {
  settings.graphics = e.target.value;
  saveSettings(settings);
  if (activeGame) activeGame.applySettings(settings);
});
document.getElementById('set-fps')?.addEventListener('change', (e) => {
  settings.maxFps = Number(e.target.value);
  saveSettings(settings);
  if (activeGame) activeGame.applySettings(settings);
});
document.getElementById('set-vol')?.addEventListener('input', (e) => {
  settings.masterVolume = Number(e.target.value);
  document.getElementById('val-vol').textContent = `${Math.round(settings.masterVolume * 100)}%`;
  saveSettings(settings);
  if (activeGame) activeGame.applySettings(settings);
});
document.getElementById('set-ch-color')?.addEventListener('input', (e) => {
  settings.crosshairColor = e.target.value;
  saveSettings(settings);
  if (activeGame) activeGame.applySettings(settings);
});

document.getElementById('btn-reset-settings')?.addEventListener('click', () => {
  settings = resetSettings();
  if (activeGame) activeGame.applySettings(settings);
  openSettingsModal(!!activeGame);
  showToast('Đã khôi phục cài đặt mặc định!');
});

document.getElementById('btn-resume-game')?.addEventListener('click', () => {
  document.getElementById('modal-settings')?.classList.add('hidden');
  try { Promise.resolve(activeGame?.canvas.requestPointerLock?.()).catch(() => {}); } catch (_) {}
});

function returnHome() {
  clearPendingHomeAction();
  lobbyUI.cancelPendingSoloLaunch();
  const wasEnded = !!activeGame?.ended;
  const curMatchId = activeGame?.matchId || lastLaunchParams?.matchId || null;
  const curRoomId = activeGame?.roomId || network.roomId || lastLaunchParams?.roomId || null;
  setGameActive(false);
  if (activeGame) {
    activeGame.destroy();
    activeGame = null;
  }
  document.getElementById('modal-settings')?.classList.add('hidden');
  document.getElementById('modal-endgame')?.classList.add('hidden');
  network.send({
    type: 'end_match_session',
    matchEnded: wasEnded,
    matchId: curMatchId,
    roomId: curRoomId,
  });
  if (network.roomId) network.send({ type: 'leave_room' });
  syncHomeNameGate();
  showScreen('screen-home');
}

document.getElementById('btn-quit-match')?.addEventListener('click', returnHome);
document.getElementById('btn-endgame-home')?.addEventListener('click', returnHome);
document.getElementById('btn-endgame-rematch')?.addEventListener('click', () => {
  if (!lastLaunchParams) return returnHome();
  if (lastLaunchParams.mode === 'online' && network.roomId) {
    setGameActive(false);
    if (activeGame) { activeGame.destroy(); activeGame = null; }
    document.getElementById('modal-endgame')?.classList.add('hidden');
    if (network.isHost) network.send({ type: 'return_lobby' });
    showScreen('screen-lobby');
  } else {
    lobbyUI.launchSoloMatch({
      mode: lastLaunchParams.mode,
      roster: lastLaunchParams.roster,
      localPlayerId: lastLaunchParams.localPlayerId || 'local_player',
      name: lobbyUI.playerName || getValidHomeName() || lastAcceptedName,
      mapId: lastLaunchParams.mapId || 'summoners_rift',
    });
  }
});

document.querySelectorAll('.modal-close').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById(btn.dataset.close)?.classList.add('hidden');
  });
});

// Auto-fill ?room=XXXX invite link
const urlParams = new URLSearchParams(location.search);
const inviteCode = urlParams.get('room');
if (inviteCode) {
  const code = inviteCode.trim().toUpperCase();
  document.getElementById('home-room-code').value = code;
  if (getValidHomeName()) {
    showToast(`Đã nhận mã phòng ${code} — Nhấn VÀO PHÒNG để chơi!`);
  } else {
    showToast(`Đã nhận mã phòng ${code} — Vui lòng đặt tên trước khi VÀO PHÒNG!`);
  }
}
