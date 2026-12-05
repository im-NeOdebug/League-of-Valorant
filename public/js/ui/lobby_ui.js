import * as THREE from 'three';
import { AGENTS, AGENT_MAP, ROLE_INFO, ROLE_ORDER, getAgentPortraitDataURL, renderAbilityIconHTML, preloadAbilityIcons } from '../config/agents.js';
import { SPELL_LIST } from '../config/items.js';
import { createChampionMesh, animateChampionMesh } from '../engine/models.js';
import { soundEngine } from '../engine/audio.js';
import { createRiftEnvironmentMap } from '../engine/map.js';
import { formatKeyCode } from '../config/keybinds.js';

export class LobbyUI {
  constructor({ network, onLaunchMatch, onToast }) {
    this.network = network;
    this.onLaunchMatch = onLaunchMatch;
    this.onToast = onToast;

    this.mode = 'bot'; // 'online' | 'bot' | 'practice'
    this.selectedAgentId = 'jett';
    this.spellF = 'flash';
    this.spellG = 'ignite';
    this.playerName = '';
    this.lastValidName = '';
    this.searchQuery = '';
    this.roleFilter = 'all';
    this._pendingSoloLaunch = null;

    this.previewRenderer = null;
    this.previewScene = null;
    this.previewCamera = null;
    this.previewMesh = null;
    this.previewRotY = 0.35;
    this.previewDragging = false;
    this._previewAnim = null;

    this._bindEvents();
    this._initPreview3D();
    preloadAbilityIcons();
    this.renderRoster();
    this.renderAgentDetails();
    this.renderSpellsPicker();
    this.renderOfflineTeams();
    this._syncLobbyNameGate();
  }

  _hasValidName() {
    return Boolean(this.playerName && this.playerName.trim().length > 0);
  }

  _requireName() {
    if (this._hasValidName()) return true;
    this.onToast('Vui lòng đặt tên trước khi thực hiện bất kỳ thao tác nào!');
    const inp = document.getElementById('lobby-name-input');
    if (inp) {
      inp.classList.remove('input-shake');
      void inp.offsetWidth;
      inp.classList.add('input-shake');
      inp.focus();
    }
    return false;
  }

  _syncLobbyNameGate() {
    const hasName = this._hasValidName();
    const gatedIds = [
      'btn-start-match',
      'btn-room-create',
      'btn-room-join',
      'btn-room-copy',
      'btn-room-switch',
      'btn-room-ready',
      'btn-room-leave',
      'lobby-room-input',
      'roster-search',
      'roster-class-filter',
      'btn-lobby-howto',
      'btn-lobby-settings',
    ];
    for (const id of gatedIds) {
      const el = document.getElementById(id);
      if (el) el.disabled = !hasName;
    }
    document.getElementById('screen-lobby')?.classList.toggle('name-locked', !hasName);
  }

  _bindEvents() {
    const lobbyNameEl = document.getElementById('lobby-name-input');
    const syncNameFromInput = (sendNetwork = false) => {
      const val = (lobbyNameEl?.value || '').trim();
      this.playerName = val;
      const homeEl = document.getElementById('home-player-name');
      if (homeEl && homeEl.value !== val) {
        homeEl.value = val;
        homeEl.dispatchEvent(new Event('input', { bubbles: true }));
      }
      this._syncLobbyNameGate();
      if (sendNetwork && val) {
        this.network.send({ type: 'set_name', name: val });
        if (this.network.roomId) {
          this.network.send({ type: 'select_agent', name: val });
        }
      }
      if (!this.network.roomId) {
        this.renderOfflineTeams();
      }
    };
    lobbyNameEl?.addEventListener('input', () => syncNameFromInput(false));
    lobbyNameEl?.addEventListener('change', () => syncNameFromInput(true));
    document.getElementById('screen-lobby')?.addEventListener('click', (e) => {
      if (this._hasValidName()) return;
      const target = e.target;
      if (!target || target === lobbyNameEl) return;
      if (target.closest?.('#btn-lobby-back')) return;
      this._requireName();
    });

    document.getElementById('btn-room-create')?.addEventListener('click', () => {
      if (!this._requireName()) return;
      const sent = this.network.send({
        type: 'create_room',
        name: this.playerName,
        mapId: 'summoners_rift',
        agentId: this.selectedAgentId,
        spellF: this.spellF,
        spellG: this.spellG,
      });
      if (!sent) {
        this.onToast('Chưa kết nối máy chủ, đang kết nối lại...');
        this.network.connect();
      }
    });

    document.getElementById('btn-room-join')?.addEventListener('click', () => {
      if (!this._requireName()) return;
      const code = document.getElementById('lobby-room-input').value.trim().toUpperCase();
      if (!code) return this.onToast('Vui lòng nhập Mã phòng!');
      const sent = this.network.send({
        type: 'join_room',
        roomId: code,
        name: this.playerName,
        agentId: this.selectedAgentId,
      });
      if (!sent) {
        this.onToast('Chưa kết nối máy chủ, đang kết nối lại...');
        this.network.connect();
      }
    });

    document.getElementById('btn-room-copy')?.addEventListener('click', () => {
      if (!this._requireName()) return;
      const code = this.network.roomId || document.getElementById('lobby-room-input').value.trim().toUpperCase();
      if (!code) return this.onToast('Hãy tạo hoặc vào phòng trước khi sao chép!');
      const url = `${location.origin}/?room=${code}`;
      navigator.clipboard?.writeText(url).catch(() => {});
      this.onToast(`Đã sao chép lời mời: ${url} (Mã: ${code})`);
    });

    document.getElementById('btn-room-switch')?.addEventListener('click', () => {
      if (!this._requireName()) return;
      if (this.network.roomId) this.network.send({ type: 'switch_team' });
      else this.onToast('Chuyển đội chỉ dùng khi ở trong phòng trực tuyến.');
    });

    document.getElementById('btn-room-ready')?.addEventListener('click', () => {
      if (!this._requireName()) return;
      if (this.network.roomId) this.network.send({ type: 'toggle_ready' });
      else this.onToast('Ở chế độ Offline/Bot bạn có thể nhấn Bắt đầu ngay!');
    });

    document.getElementById('btn-room-leave')?.addEventListener('click', () => {
      if (!this._requireName()) return;
      if (this.network.roomId) this.network.send({ type: 'leave_room' });
    });

    document.getElementById('btn-start-match')?.addEventListener('click', () => this.startMatchFromLobby());

    document.getElementById('roster-search')?.addEventListener('input', (e) => {
      this.searchQuery = e.target.value.trim().toLowerCase();
      this.renderRoster();
    });
    document.getElementById('roster-class-filter')?.addEventListener('change', (e) => {
      this.roleFilter = e.target.value;
      this.renderRoster();
    });

    // Network lobby listeners
    this.network.on('welcome', (msg) => {
      if (msg?.hasResume) {
        this.cancelPendingSoloLaunch();
        return;
      }
      if (this._pendingSoloLaunch && !this._pendingSoloLaunch.sent) {
        const sent = this.network.send(this._pendingSoloLaunch.payload);
        if (sent) {
          this._pendingSoloLaunch.sent = true;
        } else {
          this.cancelPendingSoloLaunch();
          this.onToast('Không thể kết nối máy chủ để bắt đầu trận.');
        }
      }
    });
    this.network.on('connected', (isConnected) => {
      if (!isConnected && this._pendingSoloLaunch) {
        this._pendingSoloLaunch.sent = false;
      }
    });
    this.network.on('name_accepted', (msg) => {
      const clean = (msg?.name || '').trim();
      if (clean) this.lastValidName = clean;
    });
    this.network.on('solo_match_started', (msg) => {
      const pending = this._pendingSoloLaunch;
      if (!pending) return;
      this.cancelPendingSoloLaunch();
      if (pending.name) this.lastValidName = pending.name;
      this.onLaunchMatch({
        mode: pending.mode,
        roster: pending.roster,
        localPlayerId: pending.localPlayerId,
        isOnlineHost: true,
        roomId: null,
        mapId: msg?.mapId || pending.mapId || 'summoners_rift',
        matchId: msg?.matchId || null,
        seed: msg?.seed || 0,
      });
    });
    this.network.on('name_rejected', () => {
      this._handleLobbyNameReject();
    });
    this.network.on('room_created', (msg) => {
      if (this.playerName) this.lastValidName = this.playerName;
      document.getElementById('lobby-room-input').value = msg.room.roomId;
      this.onToast(`Đã tạo phòng ${msg.room.roomId}! Gửi mã này cho bạn bè.`);
      this.renderOnlineTeams(msg.room);
    });
    this.network.on('room_joined', (msg) => {
      if (this.playerName) this.lastValidName = this.playerName;
      document.getElementById('lobby-room-input').value = msg.room.roomId;
      this.onToast(`Đã tham gia phòng ${msg.room.roomId}!`);
      this.renderOnlineTeams(msg.room);
    });
    this.network.on('room_state', (msg) => this.renderOnlineTeams(msg.room));
    this.network.on('left_room', () => {
      document.getElementById('room-status-line').textContent = 'Đã rời phòng · Chế độ Offline';
      this.renderOfflineTeams();
    });
    this.network.on('error', (msg) => {
      if (msg?.code === 'NAME_IN_USE' || msg?.code === 'EMPTY_NAME') {
        this._handleLobbyNameReject();
        return;
      }
      if (this._pendingSoloLaunch) {
        this.cancelPendingSoloLaunch();
      }
      this.onToast(msg.message || 'Có lỗi xảy ra.');
    });
  }

  _handleLobbyNameReject() {
    this.cancelPendingSoloLaunch();
    if (!document.getElementById('screen-lobby')?.classList.contains('active')) return;
    const fallback = this.lastValidName || '';
    this.playerName = fallback;
    const lobbyEl = document.getElementById('lobby-name-input');
    if (lobbyEl) {
      lobbyEl.value = fallback;
      lobbyEl.classList.remove('input-shake');
      void lobbyEl.offsetWidth;
      lobbyEl.classList.add('input-shake');
      lobbyEl.focus();
    }
    const homeEl = document.getElementById('home-player-name');
    if (homeEl && homeEl.value !== fallback) {
      homeEl.value = fallback;
      homeEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
    this._syncLobbyNameGate();
    if (!this.network.roomId) this.renderOfflineTeams();
  }

  cancelPendingSoloLaunch() {
    if (this._pendingSoloLaunch?.timerId) {
      clearTimeout(this._pendingSoloLaunch.timerId);
    }
    this._pendingSoloLaunch = null;
  }

  setMode(mode, nameFromHome = '', validName = '') {
    this.mode = mode;
    const cleanName = (nameFromHome || '').trim();
    this.playerName = cleanName;
    if (validName && validName.trim()) {
      this.lastValidName = validName.trim();
    } else if (cleanName && !this.lastValidName) {
      this.lastValidName = cleanName;
    }
    const lobbyNameInput = document.getElementById('lobby-name-input');
    if (lobbyNameInput) lobbyNameInput.value = cleanName;
    this._syncLobbyNameGate();
    const lbl = mode === 'online'
      ? '5v5 TÙY CHỌN TRỰC TUYẾN · SUMMONER\'S RIFT'
      : mode === 'practice'
        ? 'PHÒNG TẬP (PRACTICE TOOL) · SUMMONER\'S RIFT'
        : '5v5 ĐẤU VỚI MÁY · SUMMONER\'S RIFT · 9 BOTS';
    document.getElementById('lobby-mode-label').textContent = lbl;
    if (!this.network.roomId) this.renderOfflineTeams();
  }

  _initPreview3D() {
    const canvas = document.getElementById('lobby-preview-canvas');
    if (!canvas) return;
    this.previewScene = new THREE.Scene();
    this.previewCamera = new THREE.PerspectiveCamera(42, 1, 0.1, 50);
    this.previewCamera.position.set(0, 1.45, 3.6);

    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 1.3);
    const key = new THREE.DirectionalLight(0xfff7ed, 2.1);
    key.position.set(2.5, 4.5, 3.5);
    const rim = new THREE.DirectionalLight(0x38bdf8, 1.4);
    rim.position.set(-3, 2.5, -3);
    this.previewScene.add(hemi, key, rim);

    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.25, 0.18, 28),
      new THREE.MeshLambertMaterial({ color: 0x1e293b })
    );
    ped.position.y = -0.09;
    this.previewScene.add(ped);

    this.previewRenderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.previewRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.previewRenderer.toneMappingExposure = 1.24;
    const prevEnv = createRiftEnvironmentMap(this.previewRenderer);
    if (prevEnv) this.previewScene.environment = prevEnv;
    this._lastPreviewW = 0;
    this._lastPreviewH = 0;
    const resize = () => {
      const rect = canvas.parentElement.getBoundingClientRect();
      const w = Math.floor(rect.width);
      const h = Math.floor(rect.height);
      if (w > 10 && h > 10 && (w !== this._lastPreviewW || h !== this._lastPreviewH)) {
        this._lastPreviewW = w;
        this._lastPreviewH = h;
        this.previewRenderer.setSize(w, h, false);
        this.previewCamera.aspect = w / h;
        this.previewCamera.updateProjectionMatrix();
      }
    };
    window.addEventListener('resize', resize);
    setTimeout(resize, 100);

    canvas.addEventListener('mousedown', () => { this.previewDragging = true; });
    window.addEventListener('mouseup', () => { this.previewDragging = false; });
    window.addEventListener('mousemove', (e) => {
      if (this.previewDragging) this.previewRotY += e.movementX * 0.012;
    });

    let lastT = performance.now();
    const tick = (now) => {
      this._previewAnim = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;
      if (document.getElementById('screen-lobby')?.classList.contains('active')) {
        resize();
        if (this.previewMesh) {
          if (!this.previewDragging) this.previewRotY += 0.008;
          this.previewMesh.rotation.y = this.previewRotY;
          this.previewMesh.position.y = 0;
          animateChampionMesh(this.previewMesh, dt, {
            alive: true,
            moving: false,
            inAir: false,
            velY: 0,
            showWeapon: false,
            visible: true,
          });
        }
        this.previewRenderer.render(this.previewScene, this.previewCamera);
      }
    };
    tick(lastT);
  }

  _updatePreviewModel() {
    if (!this.previewScene) return;
    if (this.previewMesh) this.previewScene.remove(this.previewMesh);
    const agent = AGENT_MAP[this.selectedAgentId] || AGENTS[0];
    this.previewMesh = createChampionMesh(agent, 'blue', { showWeapon: false, noFallback: true });
    this.previewScene.add(this.previewMesh);
  }

  selectAgent(agentId) {
    if (!this._requireName()) return;
    this.selectedAgentId = agentId;
    soundEngine.playChampionVoice(agentId, 'select');
    this.renderRoster();
    this.renderAgentDetails();
    if (this.network.roomId) {
      this.network.send({ type: 'select_agent', agentId, spellF: this.spellF, spellG: this.spellG });
    } else {
      this.renderOfflineTeams();
    }
  }

  renderAgentDetails() {
    const ag = AGENT_MAP[this.selectedAgentId] || AGENTS[0];
    const role = ROLE_INFO[ag.role];
    const detAvt = document.getElementById('detail-agent-avatar');
    if (detAvt) {
      detAvt.src = getAgentPortraitDataURL(ag);
      detAvt.alt = ag.name;
    }
    document.getElementById('detail-role-badge').textContent = role.label.toUpperCase();
    document.getElementById('detail-role-badge').style.color = role.color;
    document.getElementById('detail-origin-badge').textContent = ag.origin;
    document.getElementById('detail-agent-name').textContent = ag.name;
    document.getElementById('detail-agent-bio').textContent = ag.bio;

    const b = ag.baseStats;
    document.getElementById('detail-base-stats').innerHTML = `
      Máu: <b>${b.hp}</b> (+${b.hpLvl}/cấp)<br>
      AD: <b>${b.ad}</b> · Giáp: <b>${b.armor}</b> · MR: <b>${b.mr}</b><br>
      Tốc chạy: <b>${b.ms}</b>
    `;

    const list = document.getElementById('detail-skills-list');
    list.innerHTML = `
      <div class="skill-card">
        <div class="skill-card-icon">${renderAbilityIconHTML(ag.passive.icon, ag.passive.name, 'skill-icon-img')}<small>P</small></div>
        <div>
          <div class="skill-card-head"><span>${ag.passive.name}</span><span class="skill-card-meta">NỘI TẠI</span></div>
          <div class="skill-card-desc">${ag.passive.desc}</div>
        </div>
      </div>
    `;
    for (const key of ['C', 'Q', 'E', 'X']) {
      const ab = ag.abilities[key];
      const card = document.createElement('div');
      card.className = 'skill-card';
      card.innerHTML = `
        <div class="skill-card-icon">${renderAbilityIconHTML(ab.icon, ab.name, 'skill-icon-img')}<small>${key}</small></div>
        <div>
          <div class="skill-card-head"><span>${ab.name}</span><span class="skill-card-meta">Hồi: ${ab.cd[0]}s · Mana: ${ab.mana[0]}</span></div>
          <div class="skill-card-desc">${ab.desc}</div>
        </div>
      `;
      list.appendChild(card);
    }

    const wImg = document.getElementById('lobby-weapon-img');
    const wName = document.getElementById('lobby-weapon-name');
    const wSub = document.getElementById('lobby-weapon-sub');
    if (wName && wSub) {
      if (ag.noGun) {
        if (wImg) wImg.style.display = 'none';
        wName.textContent = ag.weaponLabel || ag.name;
        wSub.textContent = ag.weaponMode === 'kirby_orb'
          ? 'Tấn công tầm xa bằng Đạn Hồng · Cân bằng chỉ số hỗ trợ 5v5 · Không mua súng'
          : 'Vũ khí cận chiến độc quyền · Cân bằng chỉ số cận chiến 5v5 · Không mua súng';
      } else {
        if (wImg) wImg.style.display = '';
        wName.textContent = 'SPECTRE';
        wSub.textContent = 'SMG · 30 viên · Mua & dùng toàn bộ súng Valorant (Bucky / Judge / Phantom / Ares / Odin) trong Cửa hàng [P]';
      }
    }

    this._updatePreviewModel();
  }

  renderSpellsPicker() {
    const grid = document.getElementById('lobby-spells-grid');
    if (!grid) return;
    grid.innerHTML = '';
    for (const sp of SPELL_LIST) {
      const btn = document.createElement('button');
      btn.className = `spell-pick-btn ${this.spellF === sp.id ? 'sel-f' : ''} ${this.spellG === sp.id ? 'sel-g' : ''}`;
      btn.title = `${sp.name}: ${sp.desc} (Chuột trái: Phím F | Chuột phải: Phím G)`;
      const tag = this.spellF === sp.id ? '<span class="tag">F</span>' : this.spellG === sp.id ? '<span class="tag">G</span>' : '';
      btn.innerHTML = `${sp.icon}${tag}`;
      btn.addEventListener('click', () => {
        if (!this._requireName()) return;
        if (this.spellG === sp.id) this.spellG = this.spellF;
        this.spellF = sp.id;
        this.renderSpellsPicker();
        if (this.network.roomId) this.network.send({ type: 'select_agent', spellF: this.spellF, spellG: this.spellG });
      });
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!this._requireName()) return;
        if (this.spellF === sp.id) this.spellF = this.spellG;
        this.spellG = sp.id;
        this.renderSpellsPicker();
        if (this.network.roomId) this.network.send({ type: 'select_agent', spellF: this.spellF, spellG: this.spellG });
      });
      grid.appendChild(btn);
    }
  }

  renderRoster() {
    const grid = document.getElementById('roster-classes-grid');
    if (!grid) return;
    grid.innerHTML = '';

    const rolesToShow = this.roleFilter === 'all' ? ROLE_ORDER : [this.roleFilter];
    let totalShown = 0;

    for (const rKey of rolesToShow) {
      const rInfo = ROLE_INFO[rKey];
      const agents = AGENTS.filter((a) => {
        if (a.role !== rKey) return false;
        if (this.searchQuery && !a.name.toLowerCase().includes(this.searchQuery) && !a.origin.toLowerCase().includes(this.searchQuery)) return false;
        return true;
      });
      totalShown += agents.length;

      const col = document.createElement('div');
      col.className = 'class-column';
      col.innerHTML = `<div class="class-col-head" style="color:${rInfo.color}"><span>${rInfo.label}</span><span>${agents.length}</span></div>`;
      const wrap = document.createElement('div');
      wrap.className = 'class-agents-wrap';

      for (const ag of agents) {
        const tile = document.createElement('div');
        tile.className = `agent-tile ${ag.id === this.selectedAgentId ? 'selected' : ''}`;
        tile.title = `${ag.name} (${ag.origin}) — ${ag.title}`;
        tile.innerHTML = `<img src="${getAgentPortraitDataURL(ag)}" alt="${ag.name}"/><span>${ag.name}</span>${ag.isCrossover ? '<div class="xover-dot" title="Tướng Crossover"></div>' : ''}`;
        tile.addEventListener('click', () => this.selectAgent(ag.id));
        wrap.appendChild(tile);
      }
      col.appendChild(wrap);
      grid.appendChild(col);
    }
    document.getElementById('roster-count-badge').textContent = totalShown;
  }

  renderOfflineTeams() {
    const blue = document.getElementById('blue-slots');
    const red = document.getElementById('red-slots');
    document.getElementById('blue-count').textContent = '1/5';
    document.getElementById('red-count').textContent = '0/5';
    document.getElementById('room-status-line').textContent = this.mode === 'practice'
      ? 'Phòng Tập · 1 Người chơi + Bù nhìn'
      : 'Chế độ Offline · Sẵn sàng ghép 9 Bot';

    const agObj = AGENT_MAP[this.selectedAgentId] || AGENTS[0];
    const agName = agObj?.name || 'JETT';
    const agImg = getAgentPortraitDataURL(agObj);
    const weapTag = agObj?.noGun ? (agObj.weaponLabel || 'Cận chiến') : 'SPECTRE';
    const previewBots = AGENTS.filter((a) => a.id !== agObj.id);
    const makeBotSlot = (idx) => {
      const botAg = previewBots[idx % previewBots.length];
      return `<div class="slot-row bot"><img class="slot-avatar bot-avt" src="${getAgentPortraitDataURL(botAg)}" alt="${botAg.name}"/><div class="slot-info"><div class="slot-name"><span>Bot · ${botAg.name}</span><span>AI</span></div><div class="slot-meta">Tự động ghép đội</div></div></div>`;
    };
    blue.innerHTML = `<div class="slot-row me"><img class="slot-avatar" src="${agImg}" alt="${agName}"/><div class="slot-info"><div class="slot-name"><span>${this.playerName || 'Chưa đặt tên'} (BẠN)</span><span>${this._hasValidName() ? '✓' : '⚠'}</span></div><div class="slot-meta">${agName} · ${weapTag}</div></div></div>` +
      Array.from({ length: 4 }, (_, i) => makeBotSlot(i)).join('');
    red.innerHTML = Array.from({ length: 5 }, (_, i) => makeBotSlot(i + 4)).join('');
  }

  renderOnlineTeams(room) {
    if (!room) return;
    const blueEl = document.getElementById('blue-slots');
    const redEl = document.getElementById('red-slots');
    const bluePlayers = room.players.filter((p) => p.team === 'blue');
    const redPlayers = room.players.filter((p) => p.team === 'red');
    document.getElementById('blue-count').textContent = `${bluePlayers.length}/5`;
    document.getElementById('red-count').textContent = `${redPlayers.length}/5`;

    const amHost = room.hostId === this.network.clientId;
    const mapLabel = (room.mapId || 'summoners_rift').replace(/_/g, ' ').toUpperCase();
    document.getElementById('room-status-line').textContent = `Phòng ${room.roomId} · ${mapLabel} · ${room.players.length}/10 người · ${amHost ? 'Bạn là Chủ phòng' : 'Đang chờ Chủ phòng bắt đầu'}`;

    const drawCol = (el, list) => {
      const bySlot = Object.fromEntries(list.map((p) => [p.slot, p]));
      el.innerHTML = Array.from({ length: 5 }, (_, slot) => {
        const p = bySlot[slot];
        if (!p) return `<div class="slot-row bot"><div class="slot-avatar slot-avatar-empty">AI</div><div class="slot-info"><div class="slot-name">Vị trí trống - Bot</div><div class="slot-meta">Bot lấp chỗ</div></div></div>`;
        const isMe = p.clientId === this.network.clientId;
        const isHost = p.clientId === room.hostId;
        const agObj = AGENT_MAP[p.agentId] || AGENTS[0];
        const ag = agObj?.name || p.agentId.toUpperCase();
        const agImg = getAgentPortraitDataURL(agObj);
        const weapTag = agObj?.noGun ? (agObj.weaponLabel || 'Cận chiến') : 'SPECTRE';
        const discTag = p.connected === false ? ' (Mất KN)' : '';
        return `<div class="slot-row ${isMe ? 'me' : ''}">
          <img class="slot-avatar" src="${agImg}" alt="${ag}"/>
          <div class="slot-info">
            <div class="slot-name"><span>${p.name}${isHost ? ' 👑' : ''}${discTag}</span><span>${p.ready ? 'SẴN SÀNG' : '...'}</span></div>
            <div class="slot-meta">${ag} · ${weapTag}</div>
          </div>
        </div>`;
      }).join('');
    };
    drawCol(blueEl, bluePlayers);
    drawCol(redEl, redPlayers);
  }

  launchSoloMatch({ mode, roster, localPlayerId = 'local_player', name = '', mapId = 'summoners_rift' }) {
    if (this._pendingSoloLaunch) {
      this.onToast('Đang khởi tạo trận đấu, vui lòng chờ...');
      return;
    }
    const cleanName = (name || this.playerName || this.lastValidName || '').trim();
    if (!cleanName) {
      this._requireName();
      return;
    }
    const payload = {
      type: 'start_solo_match',
      mode: mode || this.mode,
      mapId: mapId || 'summoners_rift',
      name: cleanName,
      roster,
      localPlayerId,
    };
    const timerId = setTimeout(() => {
      if (!this._pendingSoloLaunch) return;
      this.cancelPendingSoloLaunch();
      this.onToast('Máy chủ phản hồi chậm. Vui lòng thử lại!');
    }, 6000);
    this._pendingSoloLaunch = {
      mode: payload.mode,
      mapId: payload.mapId,
      name: cleanName,
      roster,
      localPlayerId,
      payload,
      sent: false,
      timerId,
    };
    const sent = this.network.send(payload);
    if (sent) {
      this._pendingSoloLaunch.sent = true;
    } else {
      this.onToast('Đang kết nối lại máy chủ...');
      this.network.connect();
    }
  }

  startMatchFromLobby() {
    const lobbyInputVal = document.getElementById('lobby-name-input')?.value;
    if (typeof lobbyInputVal === 'string') {
      this.playerName = lobbyInputVal.trim();
    }
    if (!this._requireName()) return;
    if (this.network.roomId) {
      if (!this.network.isHost) {
        this.onToast('Chỉ Chủ phòng mới có thể nhấn Bắt đầu trận!');
        return;
      }
      this.network.send({ type: 'set_name', name: this.playerName });
      this.network.send({
        type: 'select_agent',
        name: this.playerName,
        agentId: this.selectedAgentId,
        spellF: this.spellF,
        spellG: this.spellG,
      });
      this.network.send({ type: 'start_match', name: this.playerName });
      return;
    }

    // Build offline / practice roster
    const pool = AGENTS.filter((a) => a.id !== this.selectedAgentId);
    const roster = [{
      id: 'local_player',
      isBot: false,
      name: this.playerName,
      team: 'blue',
      slot: 0,
      agentId: this.selectedAgentId,
      spellF: this.spellF,
      spellG: this.spellG,
    }];

    if (this.mode !== 'practice') {
      let idx = 0;
      for (const team of ['blue', 'red']) {
        for (let slot = 0; slot < 5; slot++) {
          if (team === 'blue' && slot === 0) continue;
          const ag = pool[idx % pool.length];
          idx++;
          roster.push({
            id: `bot_${team}_${slot}`,
            isBot: true,
            name: `Bot ${ag.name}`,
            team,
            slot,
            agentId: ag.id,
            spellF: 'flash',
            spellG: slot === 1 ? 'smite' : 'ignite',
          });
        }
      }
    }

    this.launchSoloMatch({
      mode: this.mode,
      roster,
      localPlayerId: 'local_player',
      name: this.playerName,
      mapId: 'summoners_rift',
    });
  }
}
