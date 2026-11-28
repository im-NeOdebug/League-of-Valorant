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
import { soundEngine } from './engine/audio.js';
import { preloadRiftGLB } from './engine/map.js';
import { preloadCommonModels, preloadAgentGLB } from './engine/models.js';
import { AGENT_MAP, getAgentPortraitDataURL } from './config/agents.js';
import { SUMMONER_SPELLS } from './config/items.js';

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

function launchMatch({ mode, roster, localPlayerId, isOnlineHost, roomId }) {
  lastLaunchParams = { mode, roster, localPlayerId, isOnlineHost, roomId };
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
  activeGame.startMatch({ mode, roster, localPlayerId, isOnlineHost, roomId });
}

const lobbyUI = new LobbyUI({
  network,
  onLaunchMatch: launchMatch,
  onToast: showToast,
});

// Listen for host-triggered online match start
network.on('match_started', (msg) => {
  launchMatch({
    mode: 'online',
    roster: msg.roster,
    localPlayerId: network.clientId,
    isOnlineHost: msg.hostId === network.clientId,
    roomId: msg.roomId,
  });
});

// Fetch server info (Public HTTPS vs LAN)
fetch('/api/info')
  .then((r) => r.json())
  .then((info) => {
    const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname) || location.hostname.startsWith('192.168.') || location.hostname.startsWith('10.');
    if (location.protocol === 'https:' || !isLocal) {
      document.getElementById('home-server-info').textContent = `Đang chạy trực tuyến công khai · Chia sẻ link: ${location.origin}`;
    } else {
      const lan = info.lanIps && info.lanIps.length ? `http://${info.lanIps[0]}:${info.port}` : location.origin;
      document.getElementById('home-server-info').textContent = `Máy chủ Trực tuyến Sẵn sàng · Link mời LAN: ${lan}`;
    }
  })
  .catch(() => {
    document.getElementById('home-server-info').textContent = 'Đang chạy cục bộ';
  });

// Home Screen Buttons
document.getElementById('btn-mode-online')?.addEventListener('click', () => {
  const name = document.getElementById('home-player-name').value.trim() || 'Duong404';
  lobbyUI.setMode('online', name);
  showScreen('screen-lobby');
  network.send({ type: 'create_room', name, agentId: lobbyUI.selectedAgentId, spellF: lobbyUI.spellF, spellG: lobbyUI.spellG });
});

document.getElementById('btn-home-join')?.addEventListener('click', () => {
  const name = document.getElementById('home-player-name').value.trim() || 'Duong404';
  const code = document.getElementById('home-room-code').value.trim().toUpperCase();
  if (!code) return showToast('Vui lòng nhập Mã Phòng!');
  lobbyUI.setMode('online', name);
  showScreen('screen-lobby');
  network.send({ type: 'join_room', roomId: code, name, agentId: lobbyUI.selectedAgentId });
});

document.getElementById('btn-mode-bot')?.addEventListener('click', () => {
  const name = document.getElementById('home-player-name').value.trim() || 'Duong404';
  lobbyUI.setMode('bot', name);
  showScreen('screen-lobby');
});

document.getElementById('btn-mode-practice')?.addEventListener('click', () => {
  const name = document.getElementById('home-player-name').value.trim() || 'Duong404';
  lobbyUI.setMode('practice', name);
  showScreen('screen-lobby');
});

document.getElementById('btn-lobby-back')?.addEventListener('click', () => {
  if (network.roomId) network.send({ type: 'leave_room' });
  showScreen('screen-home');
});

// Modals: How To Play & Settings
document.getElementById('btn-open-howto')?.addEventListener('click', () => document.getElementById('modal-howto')?.classList.remove('hidden'));
document.getElementById('btn-lobby-howto')?.addEventListener('click', () => document.getElementById('modal-howto')?.classList.remove('hidden'));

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

document.getElementById('btn-open-settings')?.addEventListener('click', () => openSettingsModal(false));
document.getElementById('btn-lobby-settings')?.addEventListener('click', () => openSettingsModal(false));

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
  if (activeGame) {
    activeGame.destroy();
    activeGame = null;
  }
  document.getElementById('modal-settings')?.classList.add('hidden');
  document.getElementById('modal-endgame')?.classList.add('hidden');
  if (network.roomId) network.send({ type: 'leave_room' });
  showScreen('screen-home');
}

document.getElementById('btn-quit-match')?.addEventListener('click', returnHome);
document.getElementById('btn-endgame-home')?.addEventListener('click', returnHome);
document.getElementById('btn-endgame-rematch')?.addEventListener('click', () => {
  if (!lastLaunchParams) return returnHome();
  if (lastLaunchParams.mode === 'online' && network.roomId) {
    if (activeGame) { activeGame.destroy(); activeGame = null; }
    document.getElementById('modal-endgame')?.classList.add('hidden');
    if (network.isHost) network.send({ type: 'return_lobby' });
    showScreen('screen-lobby');
  } else {
    launchMatch(lastLaunchParams);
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
  document.getElementById('home-room-code').value = inviteCode.toUpperCase();
  showToast(`Đã nhận mã phòng ${inviteCode.toUpperCase()} — Nhấn VÀO PHÒNG để chơi!`);
}
