// League of Valorant — Spatial Audio, Realistic Gun Acoustics, LoL Announcer/Shop/Ping & 31-Champion Voiceline Engine

const WEAPON_VARIANTS = {
  spectre: 3,
  phantom: 3,
  chamber_q: 2,
  chamber_ult: 2,
  bucky: 2,
  judge: 2,
  ares: 3,
  odin: 3,
  neon_ult: 2,
};

const WEAPON_FILE_ALIAS = {
  vandal: 'chamber_q',
  sheriff: 'chamber_q',
  operator: 'chamber_ult',
};

const RELOAD_FILE_MAP = {
  bucky: 'reload_bucky',
  odin: 'reload_lmg',
  ares: 'reload_lmg',
  phantom: 'reload_rifle',
  chamber_ult: 'reload_rifle',
  operator: 'reload_rifle',
  vandal: 'reload_rifle',
  spectre: 'reload_smg',
  judge: 'reload_smg',
  chamber_q: 'reload_smg',
};

const CHAMPION_VOICE_MANIFEST = {
  phoenix: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_return: ["X_return_1.mp3", "X_return_2.mp3"] },
  jett: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3"], E: ["E_1.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_kill: ["X_kill_1.mp3", "X_kill_2.mp3"] },
  reyna: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_kill: ["X_kill_1.mp3", "X_kill_2.mp3", "X_kill_3.mp3"] },
  raze: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_kill: ["X_kill_1.mp3", "X_kill_2.mp3", "X_kill_3.mp3"] },
  yoru: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3"], E_tp: ["E_tp_1.mp3", "E_tp_2.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_exit: ["X_exit_1.mp3"], X_kill: ["X_kill_1.mp3", "X_kill_2.mp3"] },
  neon: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3", "E_4.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_kill: ["X_kill_1.mp3", "X_kill_2.mp3", "X_kill_3.mp3"] },
  iso: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_kill: ["X_kill_1.mp3", "X_kill_2.mp3", "X_kill_3.mp3"] },
  waylay: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3"], E_tp: ["E_tp_1.mp3", "E_tp_2.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  sova: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], E_spotted: ["E_spotted_1.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  breach: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  skye: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3"], E_hit: ["E_hit_1.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_hit: ["X_hit_1.mp3", "X_hit_2.mp3", "X_hit_3.mp3"] },
  kayo: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], E_hit: ["E_hit_1.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  fade: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], E_spotted: ["E_spotted_1.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  gekko: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_hit: ["X_hit_1.mp3"] },
  tejo: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  brimstone: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_kill: ["X_kill_1.mp3", "X_kill_2.mp3"] },
  viper: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3"], E: ["E_1.mp3", "E_2.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  omen: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_cancel: ["X_cancel_1.mp3", "X_cancel_2.mp3"], X_kill: ["X_kill_1.mp3", "X_kill_2.mp3"] },
  astra: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  harbor: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  clove: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3"], E_dead: ["E_dead_1.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_survived: ["X_survived_1.mp3", "X_survived_2.mp3"] },
  miks: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  sage: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  killjoy: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3"], Q_trigger: ["Q_trigger_1.mp3"], E: ["E_1.mp3", "E_2.mp3"], E_spotted: ["E_spotted_1.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  chamber: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3"], C_trigger: ["C_trigger_1.mp3"], Q: ["Q_1.mp3", "Q_2.mp3"], E: ["E_1.mp3", "E_2.mp3"], E_tp: ["E_tp_1.mp3", "E_tp_2.mp3", "E_tp_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_kill: ["X_kill_1.mp3", "X_kill_2.mp3", "X_kill_3.mp3"] },
  deadlock: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3"], Q_trigger: ["Q_trigger_1.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"], X_caught: ["X_caught_1.mp3"], X_miss: ["X_miss_1.mp3"], X_enemy_caught: ["X_enemy_caught_1.mp3"] },
  veto: { select: ["select.mp3"], C: ["C_1.mp3"], C_tp: ["C_tp_1.mp3", "C_tp_2.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  steve: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  mario: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  freddy: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
  kirby: { select: ["select.mp3"], C: ["C_1.mp3", "C_2.mp3", "C_3.mp3"], Q: ["Q_1.mp3", "Q_2.mp3", "Q_3.mp3"], E: ["E_1.mp3", "E_2.mp3", "E_3.mp3"], X_ally: ["X_ally_1.mp3"], X_enemy: ["X_enemy_1.mp3"] },
};

const AGENT_VOICE_FX = {
  kayo:      { style: 'robot',       rate: 1.0, gain: 1.16, reverb: 0.16, mastered: true },
  freddy:    { style: 'animatronic', rate: 1.01, gain: 1.18, reverb: 0.22, mastered: true },
  omen:      { style: 'shadow',      rate: 1.01, gain: 1.18, reverb: 0.34, mastered: true },
  fade:      { style: 'shadow',      rate: 1.01, gain: 1.16, reverb: 0.28, mastered: true },
  reyna:     { style: 'shadow',      rate: 1.0, gain: 1.14, reverb: 0.24, mastered: true },
  yoru:      { style: 'shadow',      rate: 1.0, gain: 1.14, reverb: 0.24, mastered: true },
  astra:     { style: 'cosmic',      rate: 1.0, gain: 1.14, reverb: 0.30, mastered: true },
  veto:      { style: 'cosmic',      rate: 1.0, gain: 1.18, reverb: 0.24, mastered: true },
  waylay:    { style: 'cosmic',      rate: 1.0, gain: 1.12, reverb: 0.19, mastered: true },
  clove:     { style: 'cosmic',      rate: 1.0, gain: 1.12, reverb: 0.20, mastered: true },
  iso:       { style: 'cosmic',      rate: 1.0, gain: 1.12, reverb: 0.20, mastered: true },
  breach:    { style: 'radio',       rate: 1.0, gain: 1.16, reverb: 0.18, mastered: true },
  brimstone: { style: 'radio',       rate: 1.01, gain: 1.18, reverb: 0.17, mastered: true },
  tejo:      { style: 'radio',       rate: 1.0, gain: 1.14, reverb: 0.16, mastered: true },
  deadlock:  { style: 'radio',       rate: 1.01, gain: 1.14, reverb: 0.16, mastered: true },
  killjoy:   { style: 'radio',       rate: 1.0, gain: 1.12, reverb: 0.15, mastered: true },
  viper:     { style: 'mask',        rate: 1.01, gain: 1.16, reverb: 0.20, mastered: true },
  harbor:    { style: 'clean',       rate: 1.01, gain: 1.14, reverb: 0.22, mastered: true },
  phoenix:   { style: 'clean',       rate: 1.0, gain: 1.18, reverb: 0.12, mastered: true },
  jett:      { style: 'clean',       rate: 1.0, gain: 1.12, reverb: 0.16, mastered: true },
  raze:      { style: 'clean',       rate: 1.0, gain: 1.14, reverb: 0.18, mastered: true },
  neon:      { style: 'clean',       rate: 1.0, gain: 1.12, reverb: 0.16, mastered: true },
  sova:      { style: 'clean',       rate: 1.0, gain: 1.14, reverb: 0.20, mastered: true },
  chamber:   { style: 'clean',       rate: 1.01, gain: 1.14, reverb: 0.20, mastered: true },
  sage:      { style: 'clean',       rate: 1.0, gain: 1.12, reverb: 0.22, mastered: true },
  skye:      { style: 'clean',       rate: 1.0, gain: 1.14, reverb: 0.18, mastered: true },
  gekko:     { style: 'clean',       rate: 1.0, gain: 1.12, reverb: 0.16, mastered: true },
  miks:      { style: 'clean',       rate: 1.0, gain: 1.14, reverb: 0.20, mastered: true },
  steve:     { style: 'clean',       rate: 1.0, gain: 1.14, reverb: 0.18, mastered: true },
  kirby:     { style: 'cute',        rate: 1.0, gain: 1.10, reverb: 0.14, mastered: true },
  mario:     { style: 'cute',        rate: 1.0, gain: 1.12, reverb: 0.14, mastered: true },
};

const ANNOUNCER_PRIORITY = {
  victory: 3,
  defeat: 3,
  pentakill: 3,
  first_blood: 2,
  quadra_kill: 2,
  triple_kill: 2,
  double_kill: 2,
  shutdown: 2,
  baron_slain: 2,
  drake_soul: 2,
  drake_slain: 1,
  baron_spawn: 1,
  drake_spawn: 1,
  turret_destroyed: 1,
  inhib_destroyed: 1,
  you_slain: 2,
  kill_enemy: 1,
  ally_slain: 1,
  assist: 1,
  minions_spawn: 1,
  match_start: 1,
  turret_warn: 0,
};

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.7;
    this._masterGain = null;
    this._compressor = null;
    this._noiseBuf = null;
    this._driveCurve = null;
    this._voiceDriveCurve = null;
    this._chamberIR = null;
    this._arenaIR = null;
    this._bufCache = new Map();
    this._lastShotVariant = new Map();
    this._lastChampVariant = new Map();

    // Throttles & channel locks
    this._lastWarnAt = 0;
    this._lastTurretVoiceAt = 0;
    this._lastHurtAt = 0;
    this._lastJungleHitAt = 0;
    this._lastShopOpenAt = 0;
    this._lastPingVoiceAt = 0;
    this._lastChampVoiceAt = 0;
    this._lastChampVoiceSlot = null;
    this._champEndAt = 0;
    this._lastRemoteVoiceAt = 0;
    this._lastDistantShotAt = 0;
    this._sfxScale = 1.0;

    // Active voice sources & announcer queue
    this._annSrc = null;
    this._annBusyUntil = 0;
    this._annQueue = [];
    this._annTimer = null;
    this._pingSrc = null;
    this._champSrc = null;
    this._remoteSrc = null;
    this._lobbySrc = null;
    this._reloadSrc = null;

    this._monsterAttackBuf = null;
    this._monsterAttackLoading = false;
    this._basePreloaded = false;
    this._preloadedChamps = new Set();
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (this._masterGain && this.ctx) {
      this._masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        try {
          this.ctx = new AudioCtx();
        } catch (_) {
          this.ctx = null;
        }
      }
    }
    if (this.ctx && !this._masterGain) {
      this._compressor = this.ctx.createDynamicsCompressor();
      this._compressor.threshold.value = -14;
      this._compressor.knee.value = 12;
      this._compressor.ratio.value = 4;
      this._compressor.attack.value = 0.003;
      this._compressor.release.value = 0.16;

      this._masterGain = this.ctx.createGain();
      this._masterGain.gain.value = this.volume;
      this._compressor.connect(this._masterGain);
      this._masterGain.connect(this.ctx.destination);
    }
    if (this.ctx && !this._noiseBuf) {
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * 1.2));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuf = buf;
    }
    if (this.ctx && !this._driveCurve) {
      const n = 512;
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        curve[i] = Math.tanh(x * 2.4);
      }
      this._driveCurve = curve;
    }
    if (this.ctx && !this._voiceDriveCurve) {
      const n = 512;
      const curve = new Float32Array(n);
      const norm = Math.tanh(1.65);
      for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        curve[i] = Math.tanh(x * 1.65) / norm;
      }
      this._voiceDriveCurve = curve;
    }
    if (this.ctx && !this._chamberIR) {
      this._chamberIR = this._buildImpulseResponse(0.85, 2.35, 0.015, 4500);
    }
    if (this.ctx && !this._arenaIR) {
      this._arenaIR = this._buildImpulseResponse(1.45, 2.15, 0.024, 3800);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this._monsterAttackBuf && !this._monsterAttackLoading) {
      this._monsterAttackLoading = true;
      this._loadBuffer('./assets/audio/monster_attack.mp3').then((buf) => {
        if (buf) this._monsterAttackBuf = buf;
      });
    }
    if (this.ctx && !this._basePreloaded) {
      this._basePreloaded = true;
      this._preloadBaseAssets();
    }
  }

  _dest() {
    return this._compressor || this.ctx?.destination || null;
  }

  _loadBuffer(url) {
    if (!this.ctx || !url) return Promise.resolve(null);
    if (this._bufCache.has(url)) {
      const cached = this._bufCache.get(url);
      return cached instanceof Promise ? cached : Promise.resolve(cached);
    }
    const p = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((ab) => (ab && this.ctx ? this.ctx.decodeAudioData(ab) : null))
      .then((decoded) => {
        this._bufCache.set(url, decoded || null);
        return decoded || null;
      })
      .catch(() => {
        this._bufCache.set(url, null);
        return null;
      });
    this._bufCache.set(url, p);
    return p;
  }

  _getDecodedBufferSync(url) {
    const v = this._bufCache.get(url);
    if (v && !(v instanceof Promise)) return v;
    if (!v && this.ctx) this._loadBuffer(url);
    return null;
  }

  _preloadBaseAssets() {
    const urls = [];
    for (const [wId, count] of Object.entries(WEAPON_VARIANTS)) {
      for (let i = 1; i <= count; i++) {
        urls.push(`./assets/audio/weapons/${wId}_${i}.wav`);
      }
    }
    urls.push(
      './assets/audio/weapons/reload_smg.wav',
      './assets/audio/weapons/reload_rifle.wav',
      './assets/audio/weapons/reload_lmg.wav',
      './assets/audio/weapons/reload_bucky.wav',
      './assets/audio/ping/default.mp3',
      './assets/audio/ping/danger.mp3',
      './assets/audio/ping/missing.mp3',
      './assets/audio/ping/omw.mp3',
      './assets/audio/ping/assist.mp3',
      './assets/audio/announcer/match_start.mp3',
      './assets/audio/announcer/minions_spawn.mp3',
      './assets/audio/announcer/first_blood.mp3',
      './assets/audio/announcer/kill_enemy.mp3',
      './assets/audio/announcer/ally_slain.mp3',
      './assets/audio/announcer/you_slain.mp3',
      './assets/audio/announcer/double_kill.mp3',
      './assets/audio/announcer/turret_warn.mp3',
      './assets/audio/announcer/victory.mp3',
      './assets/audio/announcer/defeat.mp3'
    );
    for (const u of urls) this._loadBuffer(u);
  }

  _buildImpulseResponse(durationSec = 0.7, decay = 2.6, preDelaySec = 0.016, lpFreq = 4200) {
    if (!this.ctx) return null;
    const sr = this.ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * durationSec));
    const buf = this.ctx.createBuffer(2, len, sr);
    const preSamples = Math.floor(sr * preDelaySec);
    const alpha = Math.min(0.95, Math.max(0.05, (2 * Math.PI * lpFreq) / (sr + 2 * Math.PI * lpFreq)));
    const taps = [
      [preSamples, 0.72, 0.54],
      [Math.floor(preSamples * 1.48), 0.45, 0.68],
      [Math.floor(preSamples * 2.15), 0.56, 0.42],
      [Math.floor(preSamples * 2.9), 0.34, 0.50],
    ];
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (const [idx, gL, gR] of taps) {
        if (idx > 0 && idx < len) data[idx] += (ch === 0 ? gL : gR) * 0.65;
      }
      for (let i = preSamples; i < len; i++) {
        const t = (i - preSamples) / Math.max(1, len - preSamples);
        const env = Math.pow(1 - t, decay) * 0.38;
        const white = (Math.random() * 2 - 1) * env;
        lp += alpha * (white - lp);
        data[i] += lp;
      }
    }
    return buf;
  }

  _getChampionAudioUrls(agentId) {
    const m = CHAMPION_VOICE_MANIFEST[agentId];
    if (!m) return [];
    const urls = [];
    for (const files of Object.values(m)) {
      for (const f of files) {
        urls.push(`./assets/audio/champions/${agentId}/${f}`);
      }
    }
    return urls;
  }

  preloadChampion(agentId) {
    if (!agentId || this._preloadedChamps.has(agentId)) return;
    this._preloadedChamps.add(agentId);
    if (!this.ctx) return;
    for (const u of this._getChampionAudioUrls(agentId)) {
      this._loadBuffer(u);
    }
  }

  _gain(mult = 1) {
    const dest = this._dest();
    if (!this.ctx || !dest || this.volume <= 0.01) return null;
    const g = this.ctx.createGain();
    g.gain.value = mult * (this._sfxScale ?? 1.0);
    g.connect(dest);
    return g;
  }

  _noise(duration = 0.08, filterFreq = 1200, gainAmt = 0.25, opts = {}) {
    const scaledAmt = gainAmt * (this._sfxScale ?? 1.0);
    const out = this._gain(gainAmt);
    if (!out || !this._noiseBuf) return;
    const ctx = this.ctx;
    const delaySec = opts.delaySec || 0;
    const now = ctx.currentTime + delaySec;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf;

    const filt = ctx.createBiquadFilter();
    filt.type = opts.type || 'bandpass';
    filt.frequency.setValueAtTime(filterFreq, now);
    if (opts.endFreq && opts.endFreq !== filterFreq) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), now + duration);
    }
    filt.Q.value = opts.q ?? 1.0;

    out.gain.setValueAtTime(0.0001, ctx.currentTime);
    out.gain.setValueAtTime(Math.max(0.0008, scaledAmt), now);
    out.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    if (opts.saturate && this._driveCurve) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = this._driveCurve;
      src.connect(filt);
      filt.connect(shaper);
      shaper.connect(out);
    } else {
      src.connect(filt);
      filt.connect(out);
    }
    const offset = Math.random() * Math.max(0, this._noiseBuf.duration - duration - 0.05);
    src.start(now, offset, Math.min(duration + 0.02, this._noiseBuf.duration));
  }

  _tone(freq, endFreq, dur, type = 'sine', gainAmt = 0.2, delaySec = 0) {
    const scaledAmt = gainAmt * (this._sfxScale ?? 1.0);
    const out = this._gain(gainAmt);
    if (!out) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    }
    out.gain.setValueAtTime(0.0001, ctx.currentTime);
    out.gain.setValueAtTime(Math.max(0.0008, scaledAmt), now);
    out.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    osc.connect(out);
    osc.start(now);
    osc.stop(now + dur + 0.015);
  }

  _chime(freq, dur = 0.26, gainAmt = 0.16, delaySec = 0) {
    this._tone(freq, freq * 0.998, dur, 'sine', gainAmt, delaySec);
    this._tone(freq * 2, freq * 1.995, dur * 0.65, 'triangle', gainAmt * 0.36, delaySec);
    this._tone(freq * 3, freq * 2.99, dur * 0.38, 'sine', gainAmt * 0.14, delaySec);
  }

  _playVoiceBuffer(buf, { gain = 1.0, rate = 1.0, style = 'clean', reverb = null, mastered = false, isUlt = false, onNode } = {}) {
    const dest = this._dest();
    if (!this.ctx || !dest || !buf || this.volume <= 0.01) return null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;

    const vComp = ctx.createDynamicsCompressor();
    vComp.threshold.value = mastered ? -12 : -17;
    vComp.knee.value = 10;
    vComp.ratio.value = mastered ? 2.8 : 3.8;
    vComp.attack.value = 0.002;
    vComp.release.value = 0.12;

    const outGain = ctx.createGain();
    outGain.gain.value = gain * (isUlt ? 1.04 : 0.95);

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.96;

    // Build style character chain -> charOut
    // Offline-mastered champion MP3s already carry character EQ, grit, layered shadow/robotic/mask FX, and normalization;
    // connect cleanly through safety compression and spatial reverb without redundant EQ/filter mud.
    let charOut = vComp;
    if (mastered) {
      src.connect(vComp);
    } else {
      const chest = ctx.createBiquadFilter();
      chest.type = 'lowshelf';
      chest.frequency.value = 165;
      chest.gain.value = (style === 'shadow' || style === 'animatronic' || style === 'arena' || isUlt) ? 6.0 : 4.5;

      const bite = ctx.createBiquadFilter();
      bite.type = 'peaking';
      bite.frequency.value = style === 'radio' ? 1950 : 2850;
      bite.Q.value = 1.05;
      bite.gain.value = (style === 'radio' || style === 'arena' || isUlt) ? 5.2 : 4.2;

      src.connect(chest);
      chest.connect(bite);
      if (this._voiceDriveCurve) {
        const sat = ctx.createWaveShaper();
        sat.curve = this._voiceDriveCurve;
        bite.connect(sat);
        sat.connect(vComp);
      } else {
        bite.connect(vComp);
      }

      if (style === 'robot') {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1420;
        bp.Q.value = 0.65;
        const delay = ctx.createDelay(0.1);
        delay.delayTime.value = 0.012;
        const fb = ctx.createGain();
        fb.gain.value = 0.34;
        const mix = ctx.createGain();
        mix.gain.value = 1.0;
        vComp.connect(bp);
        bp.connect(mix);
        bp.connect(delay);
        delay.connect(fb);
        fb.connect(delay);
        delay.connect(mix);
        charOut = mix;
      } else if (style === 'animatronic') {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2800;
        const shaper = ctx.createWaveShaper();
        shaper.curve = this._driveCurve;
        const delay = ctx.createDelay(0.2);
        delay.delayTime.value = 0.032;
        const wetTap = ctx.createGain();
        wetTap.gain.value = 0.34;
        const mix = ctx.createGain();
        vComp.connect(lp);
        lp.connect(shaper);
        shaper.connect(mix);
        shaper.connect(delay);
        delay.connect(wetTap);
        wetTap.connect(mix);
        charOut = mix;
      } else if (style === 'shadow') {
        const delay = ctx.createDelay(0.25);
        delay.delayTime.value = 0.088;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 1950;
        const fb = ctx.createGain();
        fb.gain.value = 0.30;
        const mix = ctx.createGain();
        vComp.connect(mix);
        vComp.connect(delay);
        delay.connect(lp);
        lp.connect(fb);
        fb.connect(delay);
        lp.connect(mix);
        charOut = mix;
      } else if (style === 'cosmic') {
        const delay = ctx.createDelay(0.2);
        delay.delayTime.value = 0.048;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 900;
        const wetTap = ctx.createGain();
        wetTap.gain.value = 0.30;
        const mix = ctx.createGain();
        vComp.connect(mix);
        vComp.connect(delay);
        delay.connect(hp);
        hp.connect(wetTap);
        wetTap.connect(mix);
        charOut = mix;
      } else if (style === 'radio') {
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 175;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 4400;
        vComp.connect(hp);
        hp.connect(lp);
        charOut = lp;
      } else if (style === 'mask') {
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 160;
        const pk = ctx.createBiquadFilter();
        pk.type = 'peaking';
        pk.frequency.value = 1280;
        pk.Q.value = 1.4;
        pk.gain.value = 5.0;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 3900;
        vComp.connect(hp);
        hp.connect(pk);
        pk.connect(lp);
        charOut = lp;
      }
    }

    charOut.connect(dryGain);
    dryGain.connect(outGain);

    // Parallel Acoustic Reverb Send (chamber for C/Q/E & pings; grand arena hall for Announcer & Ultimates)
    const ir = (style === 'arena' || isUlt) ? (this._arenaIR || this._chamberIR) : this._chamberIR;
    if (ir) {
      const wetBase = typeof reverb === 'number' ? reverb
        : style === 'arena' ? 0.44
        : style === 'shadow' ? 0.34
        : style === 'cosmic' ? 0.30
        : style === 'animatronic' ? 0.24
        : style === 'robot' ? 0.20
        : style === 'mask' ? 0.22
        : style === 'radio' ? 0.18
        : style === 'cute' ? 0.16
        : 0.20;
      const wetAmt = wetBase + (isUlt && style !== 'arena' ? (mastered ? 0.09 : 0.14) : 0);
      const conv = ctx.createConvolver();
      conv.buffer = ir;
      const wetGain = ctx.createGain();
      wetGain.gain.value = wetAmt;
      charOut.connect(conv);
      conv.connect(wetGain);
      wetGain.connect(outGain);
    }

    outGain.connect(dest);
    try {
      src.start();
    } catch (_) {
      return null;
    }
    if (onNode) onNode(src);
    return src;
  }

  // ==================== REALISTIC VALORANT WEAPON ACOUSTICS ====================
  playShot(gunId = 'spectre', opts = {}) {
    this.unlock();
    if (!this.ctx || this.volume <= 0.01) return;
    const rawId = String(gunId || 'spectre').toLowerCase();
    const id = WEAPON_FILE_ALIAS[rawId] || rawId;
    const isDistant = (opts.volumeMult ?? 1.0) < 0.85;
    if (isDistant) {
      const nowMs = performance.now();
      if (nowMs - this._lastDistantShotAt < 95) return;
      this._lastDistantShotAt = nowMs;
    }
    const volMult = opts.volumeMult ?? 1.0;

    const varCount = WEAPON_VARIANTS[id] || 0;
    if (varCount > 0) {
      let v = 1 + Math.floor(Math.random() * varCount);
      if (varCount > 1 && this._lastShotVariant.get(id) === v) {
        v = (v % varCount) + 1;
      }
      this._lastShotVariant.set(id, v);
      const url = `./assets/audio/weapons/${id}_${v}.wav`;
      const buf = this._getDecodedBufferSync(url);
      if (buf) {
        const g = this._gain((id === 'chamber_ult' ? 0.92 : id === 'bucky' || id === 'judge' ? 0.86 : 0.78) * volMult);
        if (g) {
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          src.playbackRate.value = 0.965 + Math.random() * 0.07;
          if (isDistant) {
            const lp = this.ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = 1850;
            src.connect(lp);
            lp.connect(g);
          } else {
            src.connect(g);
            // Subtle crisp mechanical bolt/casing layer for non-silenced tactile firearms
            if (id === 'ares' || id === 'odin' || id === 'bucky' || id === 'judge' || id === 'chamber_q' || id === 'chamber_ult') {
              const prevScale = this._sfxScale;
              this._sfxScale = volMult;
              this._noise(0.018, 5200, id === 'chamber_ult' ? 0.08 : 0.045, { type: 'highpass', delaySec: 0.035 });
              this._sfxScale = prevScale;
            }
          }
          src.start();
          if (!isDistant && typeof opts.ammoRemaining === 'number' && opts.ammoRemaining <= 4 && id !== 'bucky' && id !== 'chamber_ult' && id !== 'neon_ult') {
            // Subtle tactical low-ammo spring click
            this._tone(4200, 2200, 0.018, 'triangle', 0.09, 0.022);
          }
          return;
        }
      }
    }

    // Fallback WebAudio synthesis while WAV decodes
    this._playSynthShotFallback(id, volMult);
  }

  playWeaponEquip(gunId = 'spectre') {
    this.unlock();
    if (!this.ctx || this.volume <= 0.01) return;
    const id = String(gunId || 'spectre').toLowerCase();
    if (id === 'bucky' || id === 'judge') {
      this._noise(0.045, 2200, 0.14, { type: 'bandpass', q: 1.8 });
      this._tone(210, 140, 0.05, 'triangle', 0.12, 0.03);
    } else if (id === 'ares' || id === 'odin') {
      this._noise(0.05, 1900, 0.15, { type: 'bandpass', q: 1.6 });
      this._tone(180, 120, 0.06, 'sawtooth', 0.10, 0.04);
    } else {
      this._noise(0.032, 3200, 0.12, { type: 'highpass' });
      this._tone(420, 620, 0.035, 'triangle', 0.09, 0.025);
    }
  }

  _playSynthShotFallback(id, volMult = 1.0) {
    const m = volMult;
    if (id === 'neon_ult') {
      this._noise(0.06, 3600, 0.16 * m, { type: 'bandpass', q: 2.2 });
      this._tone(680, 960, 0.055, 'sawtooth', 0.08 * m);
      return;
    }
    if (id === 'chamber_ult') {
      this._tone(128, 28, 0.24, 'sine', 0.44 * m);
      this._noise(0.055, 2200, 0.42 * m, { type: 'bandpass', q: 0.9, endFreq: 750, saturate: true });
      this._noise(0.28, 520, 0.36 * m, { type: 'lowpass', endFreq: 160, saturate: true });
      return;
    }
    if (id === 'chamber_q') {
      this._tone(172, 46, 0.095, 'triangle', 0.34 * m);
      this._noise(0.032, 2600, 0.38 * m, { type: 'highpass', saturate: true });
      this._noise(0.11, 1250, 0.34 * m, { type: 'bandpass', q: 1.0, endFreq: 480, saturate: true });
      return;
    }
    if (id === 'phantom') {
      this._tone(198, 62, 0.072, 'sine', 0.28 * m);
      this._noise(0.045, 2450, 0.24 * m, { type: 'bandpass', q: 1.7, endFreq: 1350, saturate: true });
      return;
    }
    if (id === 'bucky') {
      this._tone(142, 34, 0.17, 'sine', 0.42 * m);
      this._noise(0.19, 620, 0.44 * m, { type: 'lowpass', endFreq: 210, saturate: true });
      return;
    }
    if (id === 'judge') {
      this._tone(155, 42, 0.13, 'sine', 0.38 * m);
      this._noise(0.14, 720, 0.38 * m, { type: 'lowpass', endFreq: 260, saturate: true });
      return;
    }
    if (id === 'odin') {
      this._tone(148, 40, 0.11, 'triangle', 0.34 * m);
      this._noise(0.11, 880, 0.34 * m, { type: 'lowpass', endFreq: 320, saturate: true });
      return;
    }
    if (id === 'ares') {
      this._tone(176, 54, 0.088, 'triangle', 0.28 * m);
      this._noise(0.085, 1180, 0.29 * m, { type: 'bandpass', q: 1.0, endFreq: 520, saturate: true });
      return;
    }
    this._tone(215, 76, 0.052, 'sine', 0.22 * m);
    this._noise(0.038, 1950, 0.21 * m, { type: 'bandpass', q: 1.8, endFreq: 1100, saturate: true });
  }

  playReload(gunId = 'spectre', opts = {}) {
    this.unlock();
    if (!this.ctx || this.volume <= 0.01) return;
    const id = String(gunId || 'spectre').toLowerCase();
    const rk = RELOAD_FILE_MAP[id] || 'reload_smg';
    const buf = this._getDecodedBufferSync(`./assets/audio/weapons/${rk}.wav`);
    const reloadDur = opts.reloadDur || (id === 'odin' ? 3.1 : id === 'ares' ? 2.6 : id === 'judge' ? 2.1 : id === 'bucky' ? 2.0 : id === 'phantom' ? 1.85 : 1.6);
    if (buf) {
      const g = this._gain(0.76);
      if (g) {
        try { this._reloadSrc?.stop(); } catch (_) {}
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const rate = Math.max(0.72, Math.min(1.05, buf.duration / Math.max(1.1, reloadDur * 0.82)));
        src.playbackRate.value = rate;
        src.connect(g);
        src.start();
        this._reloadSrc = src;
        // Crisp final bolt-lock clack timed near completion of longer reloads
        const lockDelay = Math.max(0.45, reloadDur - 0.16);
        this._noise(0.032, 3100, 0.14, { type: 'bandpass', q: 2.2, delaySec: lockDelay });
        this._tone(240, 140, 0.04, 'triangle', 0.11, lockDelay);
        return;
      }
    }
    // Fallback synth reload
    this._noise(0.025, 3600, 0.14, { type: 'highpass', delaySec: 0.0 });
    this._tone(148, 62, 0.065, 'sine', 0.22, 0.42);
    this._noise(0.048, 2500, 0.17, { type: 'bandpass', q: 2.4, delaySec: 0.76 });
    this._noise(0.045, 3400, 0.20, { type: 'bandpass', q: 2.2, delaySec: 0.87 });
  }

  // ==================== LOL ANNOUNCER VOICELINES ====================
  playAnnouncer(key, { priority, queueIfBusy = true } = {}) {
    this.unlock();
    if (!this.ctx || this.volume <= 0.01 || !key) return;
    const prio = priority ?? ANNOUNCER_PRIORITY[key] ?? 1;
    const now = performance.now();

    if (now < this._annBusyUntil) {
      if (prio >= 2) {
        try { this._annSrc?.stop(); } catch (_) {}
        this._annQueue.length = 0;
        clearTimeout(this._annTimer);
      } else if (queueIfBusy && this._annQueue.length < 2) {
        if (!this._annQueue.some((q) => q.key === key)) {
          this._annQueue.push({ key, prio });
        }
        return;
      } else {
        return;
      }
    }

    this._playAnnouncerNow(key);
  }

  _playAnnouncerNow(key) {
    this._loadBuffer(`./assets/audio/announcer/${key}.mp3`).then((buf) => {
      if (!buf || !this.ctx) return;
      try { this._annSrc?.stop(); } catch (_) {}
      const rate = 1.03;
      const durMs = Math.max(600, Math.round((buf.duration / rate) * 1000));
      this._annBusyUntil = performance.now() + durMs + 35;
      this._annSrc = this._playVoiceBuffer(buf, { gain: 1.08, rate, style: 'arena', isUlt: true });
      clearTimeout(this._annTimer);
      this._annTimer = setTimeout(() => {
        if (this._annQueue.length > 0) {
          const next = this._annQueue.shift();
          this._playAnnouncerNow(next.key);
        }
      }, durMs + 45);
    });
  }

  // ==================== SHOP MONEY / COIN-SPEND SFX (NO SPOKEN VOICE) ====================
  _coinClink(freq = 2400, delaySec = 0, gainAmt = 0.16) {
    this._tone(freq, freq * 0.994, 0.11, 'sine', gainAmt, delaySec);
    this._tone(freq * 2.756, freq * 2.74, 0.065, 'triangle', gainAmt * 0.42, delaySec);
    this._noise(0.014, Math.min(6200, freq * 1.9), gainAmt * 0.45, { type: 'highpass', delaySec });
  }

  playShopOpen() {
    this.unlock();
    const now = performance.now();
    if (now - this._lastShopOpenAt < 400) return;
    this._lastShopOpenAt = now;
    this._noise(0.024, 2400, 0.09, { type: 'bandpass', q: 1.8 });
    this._chime(880, 0.11, 0.08, 0.01);
  }

  playShopBuy(kind = 'item', isLegendary = false) {
    this.unlock();
    // Crisp leather pouch drop + cascading gold-coin spend clinks
    this._noise(0.032, 480, 0.14, { type: 'lowpass', delaySec: 0.0 });
    this._coinClink(2180, 0.01, 0.16);
    this._coinClink(2640, 0.055, 0.15);
    this._coinClink(3120, 0.098, 0.14);
    this._coinClink(2860, 0.142, 0.12);
    if (kind === 'gun') {
      this._noise(0.038, 2900, 0.14, { type: 'bandpass', q: 2.2, delaySec: 0.15 });
      this._tone(480, 260, 0.05, 'triangle', 0.10, 0.18);
    } else if (isLegendary) {
      this._coinClink(3520, 0.18, 0.14);
      this._chime(1046.5, 0.24, 0.14, 0.16);
    }
  }

  playShopSell() {
    this.unlock();
    // Bright ascending coin-payout rattle
    this._coinClink(1960, 0.0, 0.14);
    this._coinClink(2420, 0.045, 0.15);
    this._coinClink(2960, 0.09, 0.16);
    this._coinClink(3520, 0.135, 0.14);
  }

  playShopUndo() {
    this.unlock();
    // Reverse coin-refund clink back into purse
    this._coinClink(2960, 0.0, 0.14);
    this._coinClink(2220, 0.05, 0.15);
    this._chime(784, 0.12, 0.10, 0.07);
  }

  playShopError() {
    this.unlock();
    this._tone(210, 145, 0.10, 'sawtooth', 0.11, 0.0);
    this._tone(165, 115, 0.12, 'sawtooth', 0.10, 0.09);
  }

  // ==================== LEAGUE OF LEGENDS PINGS (CHIME + VOICELINE) ====================
  playPing(type = 'default') {
    this.unlock();
    if (type === 'danger') {
      this._tone(1046, 740, 0.11, 'sawtooth', 0.14, 0.0);
      this._chime(880, 0.14, 0.12, 0.0);
      this._tone(987, 659, 0.13, 'sawtooth', 0.14, 0.13);
      this._chime(784, 0.18, 0.12, 0.13);
    } else if (type === 'missing') {
      this._chime(659.25, 0.14, 0.18, 0.0);
      this._chime(880.0, 0.24, 0.20, 0.09);
      this._tone(1318.5, 1480.0, 0.16, 'sine', 0.10, 0.11);
    } else if (type === 'omw') {
      this._chime(783.99, 0.15, 0.17, 0.0);
      this._chime(1174.66, 0.28, 0.19, 0.08);
    } else if (type === 'assist') {
      this._chime(1046.5, 0.14, 0.18, 0.0);
      this._chime(1318.5, 0.26, 0.20, 0.10);
    } else {
      this._chime(1318.5, 0.16, 0.20, 0.0);
      this._chime(1975.5, 0.34, 0.16, 0.065);
      this._tone(659.25, 659.25, 0.18, 'sine', 0.09, 0.0);
    }

    const now = performance.now();
    if (now - this._lastPingVoiceAt < 400) return;
    this._lastPingVoiceAt = now;
    const valid = ['default', 'danger', 'missing', 'omw', 'assist'].includes(type) ? type : 'default';
    this._loadBuffer(`./assets/audio/ping/${valid}.mp3`).then((buf) => {
      if (!buf || !this.ctx) return;
      try { this._pingSrc?.stop(); } catch (_) {}
      this._pingSrc = this._playVoiceBuffer(buf, { gain: 1.02, rate: 0.99, style: 'radio' });
    });
  }

  // ==================== CHAMPION VOICELINES (31 CHAMPIONS × RANDOMIZED C/Q/E + ALLY/ENEMY X) ====================
  _pickChampionVoiceFile(agentId, slotKey, { isEnemy = false, variantKey = null } = {}) {
    const manifest = CHAMPION_VOICE_MANIFEST[agentId];
    if (!manifest) return null;
    let list = null;
    let cacheKey = `${agentId}_${variantKey || slotKey}`;
    if (variantKey && manifest[variantKey]?.length) {
      list = manifest[variantKey];
    } else if (slotKey === 'X') {
      list = isEnemy ? manifest.X_enemy : manifest.X_ally;
      cacheKey = `${agentId}_X_${isEnemy ? 'enemy' : 'ally'}`;
    } else {
      list = manifest[slotKey];
    }
    if (!list || !list.length) return null;
    if (list.length === 1) return list[0];
    const prevIdx = this._lastChampVariant.get(cacheKey);
    let idx = Math.floor(Math.random() * list.length);
    if (idx === prevIdx) idx = (idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    this._lastChampVariant.set(cacheKey, idx);
    return list[idx];
  }

  playChampionVoice(agentId, slot = 'select', { isLocal = true, dist = 0, force = false, isEnemy = false, variantKey = null } = {}) {
    this.unlock();
    if (!this.ctx || this.volume <= 0.01 || !agentId) return;
    const s = ['select', 'C', 'Q', 'E', 'X'].includes(slot) ? slot : 'select';
    const now = performance.now();

    if (s === 'select') {
      this.preloadChampion(agentId);
      const f = this._pickChampionVoiceFile(agentId, 'select') || 'select.mp3';
      this._loadBuffer(`./assets/audio/champions/${agentId}/${f}`).then((buf) => {
        if (!buf || !this.ctx) return;
        try { this._lobbySrc?.stop(); } catch (_) {}
        const fx = AGENT_VOICE_FX[agentId] || { style: 'clean', rate: 1.0, gain: 1.14 };
        this._lobbySrc = this._playVoiceBuffer(buf, { gain: fx.gain * 0.96, rate: fx.rate, style: fx.style, reverb: fx.reverb, mastered: !!fx.mastered });
      });
      return;
    }

    // Per Valorant spec: Enemy C/Q/E skills are SFX only (no spoken line); Enemies DO speak on X (Ultimate)!
    if (isEnemy && s !== 'X') return;

    const fname = this._pickChampionVoiceFile(agentId, s, { isEnemy, variantKey });
    if (!fname) return;
    const url = `./assets/audio/champions/${agentId}/${fname}`;
    const isUlt = s === 'X';

    if (isLocal) {
      const minGap = this._lastChampVoiceSlot === s ? 1250 : 850;
      if (!force && !isUlt) {
        if (now - this._lastChampVoiceAt < minGap) return;
        if (this._champEndAt > now + 180) return;
      }
      this._lastChampVoiceAt = now;
      this._lastChampVoiceSlot = s;
      this._loadBuffer(url).then((buf) => {
        if (!buf || !this.ctx) return;
        try { this._champSrc?.stop(); } catch (_) {}
        const fx = AGENT_VOICE_FX[agentId] || { style: 'clean', rate: 1.0, gain: 1.14 };
        const rate = fx.rate || 1.0;
        const durMs = Math.round((buf.duration / rate) * 1000);
        const src = this._playVoiceBuffer(buf, { gain: fx.gain, rate, style: fx.style, reverb: fx.reverb, mastered: !!fx.mastered, isUlt });
        this._champSrc = src;
        this._champEndAt = src ? (performance.now() + durMs) : 0;
      });
    } else {
      if (dist > 58) return;
      if (!isUlt && dist > 24) return;
      if (!force && now - this._lastRemoteVoiceAt < (isUlt ? 1500 : 4800)) return;
      this._lastRemoteVoiceAt = now;
      const atten = Math.max(0.22, 1 - dist / 60) * (isUlt ? 0.92 : 0.76);
      this._loadBuffer(url).then((buf) => {
        if (!buf || !this.ctx) return;
        try { this._remoteSrc?.stop(); } catch (_) {}
        const fx = AGENT_VOICE_FX[agentId] || { style: 'clean', rate: 1.0, gain: 1.14 };
        this._remoteSrc = this._playVoiceBuffer(buf, { gain: fx.gain * atten, rate: fx.rate, style: fx.style, reverb: fx.reverb, mastered: !!fx.mastered, isUlt });
      });
    }
  }

  // ==================== LEAGUE OF LEGENDS TAKEDOWNS (SFX + ANNOUNCER) ====================
  playTakedown({
    isLocalKiller = false,
    isLocalAssister = false,
    isLocalVictim = false,
    isAllyVictim = false,
    multiKill = 1,
    firstBlood = false,
    shutdown = false,
  } = {}) {
    this.unlock();

    if (isLocalVictim) {
      this._tone(293.66, 220.0, 0.34, 'triangle', 0.22, 0.0);
      this._tone(220.0, 146.83, 0.48, 'sawtooth', 0.14, 0.16);
      this._noise(0.22, 320, 0.18, { type: 'lowpass', delaySec: 0.0 });
      this.playAnnouncer('you_slain', { priority: 2 });
      return;
    }

    if (firstBlood) {
      this._tone(146.83, 73.42, 0.42, 'sine', 0.30, 0.0);
      this._noise(0.18, 650, 0.24, { type: 'bandpass', q: 1.1, delaySec: 0.0 });
      this._chime(587.33, 0.26, 0.20, 0.04);
      this._chime(880.0, 0.34, 0.22, 0.14);
      this._chime(1174.66, 0.52, 0.24, 0.25);
      this.playAnnouncer('first_blood', { priority: 2 });
      return;
    }

    const mk = Math.max(1, Math.min(5, multiKill || 1));
    if (mk >= 5) this.playAnnouncer('pentakill', { priority: 3 });
    else if (mk === 4) this.playAnnouncer('quadra_kill', { priority: 2 });
    else if (mk === 3) this.playAnnouncer('triple_kill', { priority: 2 });
    else if (mk === 2) this.playAnnouncer('double_kill', { priority: 2 });
    else if (shutdown) this.playAnnouncer('shutdown', { priority: 2 });
    else if (isAllyVictim) this.playAnnouncer('ally_slain', { priority: 1 });
    else if (isLocalKiller) this.playAnnouncer('kill_enemy', { priority: 1 });
    else if (isLocalAssister) this.playAnnouncer('assist', { priority: 1 });
    else this.playAnnouncer('kill_enemy', { priority: 1 });

    if (isLocalKiller) {
      const baseNotes = [587.33, 659.25, 739.99, 880.0, 1046.5];
      const root = baseNotes[mk - 1];
      this._tone(165, 62, 0.16, 'sine', 0.26, 0.0);
      this._chime(root, 0.22, 0.20, 0.0);
      this._chime(root * 1.5, 0.34, 0.22, 0.10);
      if (mk >= 2 || shutdown) this._chime(root * 2.0, 0.44, 0.22, 0.20);
      if (mk >= 4) this._chime(root * 2.5, 0.58, 0.24, 0.30);
    } else if (isLocalAssister) {
      this._chime(880.0, 0.18, 0.18, 0.0);
      this._chime(1318.5, 0.32, 0.20, 0.09);
      this._tone(440.0, 440.0, 0.22, 'triangle', 0.08, 0.0);
    } else if (isAllyVictim) {
      this._tone(329.63, 261.63, 0.26, 'triangle', 0.14, 0.0);
      this._tone(246.94, 196.0, 0.32, 'sine', 0.14, 0.14);
    } else {
      this._chime(659.25, 0.18, 0.12, 0.0);
      this._chime(987.77, 0.26, 0.13, 0.09);
    }
  }

  playKill() {
    this.playTakedown({ isLocalKiller: true, multiKill: 1 });
  }

  // ==================== JUNGLE MONSTER ATTACK (CUSTOM MP3) ====================
  playJungleAttack() {
    const now = performance.now();
    if (now - this._lastJungleHitAt < 450) return;
    this._lastJungleHitAt = now;
    this.unlock();
    const g = this._gain(0.85);
    if (g && this._monsterAttackBuf && this.ctx) {
      const src = this.ctx.createBufferSource();
      src.buffer = this._monsterAttackBuf;
      src.connect(g);
      src.start();
    }
  }

  playMelee(mode = 'fist') {
    this.unlock();
    if (mode === 'kirby_orb') {
      this._tone(480, 980, 0.09, 'sine', 0.2);
      this._tone(980, 660, 0.07, 'triangle', 0.12, 0.04);
      return;
    }
    if (mode === 'claw') {
      this._noise(0.08, 2800, 0.28, { type: 'bandpass', q: 1.4, endFreq: 900, saturate: true });
      this._tone(320, 110, 0.10, 'sawtooth', 0.16);
      this._tone(1850, 1100, 0.08, 'triangle', 0.14, 0.01);
      return;
    }
    this._noise(0.065, 3400, 0.24, { type: 'bandpass', q: 2.0, endFreq: 1800, saturate: true });
    this._tone(1480, 1410, 0.19, 'triangle', 0.18, 0.0);
    this._tone(2210, 2140, 0.16, 'sine', 0.14, 0.0);
    this._tone(3140, 2980, 0.13, 'sine', 0.10, 0.012);
    this._tone(4380, 4120, 0.09, 'triangle', 0.07, 0.018);
  }

  playHit(crit = false, headshot = false) {
    this.unlock();
    if (headshot) {
      this._noise(0.032, 3600, 0.24, { type: 'bandpass', q: 1.9, saturate: true });
      this._tone(1860, 2520, 0.075, 'triangle', 0.26);
      this._tone(1040, 1480, 0.09, 'sine', 0.16, 0.012);
    } else if (crit) {
      this._noise(0.04, 1800, 0.18, { type: 'bandpass', q: 1.4 });
      this._tone(920, 1380, 0.085, 'triangle', 0.20);
    } else {
      this._noise(0.025, 1600, 0.14, { type: 'bandpass', q: 1.6 });
      this._tone(340, 180, 0.038, 'triangle', 0.12);
    }
  }

  playDamageTaken() {
    const now = performance.now();
    if (now - this._lastHurtAt < 180) return;
    this._lastHurtAt = now;
    this.unlock();
    this._tone(135, 52, 0.11, 'sine', 0.2);
    this._noise(0.06, 420, 0.14, { type: 'lowpass' });
  }

  playTurretWarn() {
    const now = performance.now();
    if (now - this._lastWarnAt < 950) return;
    this._lastWarnAt = now;
    this.unlock();
    this._tone(880, 740, 0.12, 'sawtooth', 0.12);
    this._tone(1120, 880, 0.11, 'sine', 0.1, 0.12);
    if (now - this._lastTurretVoiceAt > 12000) {
      this._lastTurretVoiceAt = now;
      this.playAnnouncer('turret_warn', { priority: 0, queueIfBusy: false });
    }
  }

  // ==================== BESPOKE ABILITY EQUIP & CHAMPION-SYNCED SKILL SFX ====================
  playAbilityEquip(ctx = {}) {
    this.unlock();
    const id = String(ctx.agentId || '').toLowerCase();
    if (id === 'sova') {
      this._tone(420, 680, 0.06, 'triangle', 0.11);
      this._noise(0.035, 2200, 0.09, { type: 'bandpass', q: 2.0 });
    } else if (id === 'chamber') {
      this._chime(1318, 0.12, 0.11);
      this._noise(0.025, 3400, 0.10, { type: 'highpass' });
    } else if (id === 'kayo' || id === 'killjoy' || id === 'tejo' || id === 'deadlock') {
      this._tone(960, 1440, 0.055, 'sine', 0.10);
      this._tone(1440, 1920, 0.045, 'triangle', 0.08, 0.035);
    } else if (id === 'breach' || id === 'brimstone') {
      this._noise(0.045, 1100, 0.12, { type: 'bandpass', q: 1.4 });
      this._tone(190, 290, 0.06, 'sawtooth', 0.09);
    } else if (id === 'omen' || id === 'fade' || id === 'reyna' || id === 'yoru' || id === 'veto') {
      this._noise(0.09, 850, 0.11, { type: 'bandpass', q: 1.5 });
      this._tone(220, 160, 0.10, 'sine', 0.09);
    } else if (id === 'astra' || id === 'waylay' || id === 'iso') {
      this._chime(1046.5, 0.12, 0.10);
      this._tone(620, 920, 0.07, 'sine', 0.08);
    } else if (id === 'viper' || id === 'phoenix' || id === 'harbor') {
      this._noise(0.07, 2600, 0.10, { type: 'bandpass', q: 1.8 });
      this._tone(340, 520, 0.06, 'sine', 0.08);
    } else if (id === 'sage' || id === 'skye' || id === 'clove' || id === 'gekko' || id === 'miks') {
      this._chime(784, 0.11, 0.10);
      this._noise(0.035, 1900, 0.08);
    } else if (id === 'freddy') {
      this._tone(180, 120, 0.07, 'square', 0.09);
      this._noise(0.04, 1500, 0.09);
    } else if (id === 'mario' || id === 'kirby') {
      this._tone(587, 880, 0.06, 'sine', 0.10);
    } else {
      this._tone(520, 780, 0.055, 'sine', 0.10);
      this._noise(0.03, 2400, 0.08, { type: 'bandpass', q: 1.8 });
    }
  }

  playAbility(kind = 'generic', ctx = {}) {
    this.unlock();
    const id = String(ctx.agentId || '').toLowerCase();
    const slot = ctx.slotKey || null;
    const abKind = ctx.abKind || '';
    const isLocal = ctx.isLocal !== false;
    const dist = Number(ctx.dist) || 0;

    let sfxMult = 1.0;
    if (!isLocal) {
      const maxDist = slot === 'X' ? 65 : 48;
      if (dist > maxDist) return;
      sfxMult = Math.max(0.10, 1 - dist / maxDist) * 0.72;
    }

    // 1. Champion-matched bespoke Ability SFX (spatially attenuated for remote units)
    const prevScale = this._sfxScale;
    this._sfxScale = sfxMult;
    try {
      this._playChampionAbilitySfx(kind, id, slot, abKind);
    } finally {
      this._sfxScale = prevScale;
    }

    // 2. Synced Champion Voiceline (skip if explicitly muted or remote enemy C/Q/E)
    if (id && slot && !ctx.skipVoice) {
      this.playChampionVoice(id, slot, {
        isLocal,
        dist,
        force: !!ctx.forceVoice,
        isEnemy: !!ctx.isEnemy,
        variantKey: ctx.variantKey || null,
      });
    }
  }

  _playChampionAbilitySfx(kind, id, slot, abKind) {
    // Dedicated per-champion, per-slot (C/Q/E/X) soundscapes synced to voicelines across all 31 champions!
    if (id === 'sova') {
      if (slot === 'C') {
        this._tone(280, 620, 0.22, 'sawtooth', 0.11);
        this._noise(0.24, 1800, 0.14, { type: 'bandpass', q: 1.6, endFreq: 2600 });
        this._chime(1320, 0.14, 0.10, 0.05);
      } else if (slot === 'Q') {
        this._tone(540, 180, 0.14, 'triangle', 0.18);
        this._noise(0.10, 3200, 0.15, { type: 'bandpass', q: 2.0 });
        this._tone(1180, 1640, 0.12, 'sawtooth', 0.09, 0.03);
      } else if (slot === 'E') {
        this._tone(480, 190, 0.12, 'triangle', 0.16);
        this._chime(1046.5, 0.26, 0.16, 0.08);
        this._chime(1567.98, 0.34, 0.13, 0.18);
      } else {
        this._tone(180, 640, 0.26, 'sawtooth', 0.20);
        this._noise(0.24, 2600, 0.22, { type: 'bandpass', q: 1.2, saturate: true });
        this._tone(95, 38, 0.30, 'sine', 0.26, 0.06);
      }
      return;
    }

    if (id === 'breach') {
      if (slot === 'Q') {
        // Flashpoint: wall punch + sharp blinding crack
        this._noise(0.06, 2600, 0.20, { type: 'bandpass', q: 1.8 });
        this._tone(1480, 420, 0.22, 'sine', 0.20, 0.05);
        this._tone(210, 90, 0.12, 'triangle', 0.16);
      } else if (slot === 'C') {
        // Aftershock: hydraulic drill + triple-charge blast
        this._tone(160, 52, 0.24, 'sawtooth', 0.18);
        this._noise(0.22, 620, 0.24, { type: 'lowpass', endFreq: 180, saturate: true });
      } else if (slot === 'X') {
        // Rolling Thunder: colossal seismic tremor wave
        this._tone(115, 28, 0.42, 'sine', 0.34);
        this._tone(190, 48, 0.34, 'sawtooth', 0.20);
        this._noise(0.36, 380, 0.32, { type: 'lowpass', endFreq: 100, saturate: true });
      } else {
        // Fault Line: piston slam + ground crack
        this._tone(140, 38, 0.28, 'sine', 0.28);
        this._noise(0.22, 480, 0.26, { type: 'lowpass', endFreq: 140, saturate: true });
        this._noise(0.06, 2200, 0.14, { type: 'bandpass', q: 2.2 });
      }
      return;
    }

    if (id === 'chamber') {
      if (slot === 'Q' || slot === 'X') {
        this._chime(1174.66, 0.18, 0.16);
        this._chime(1760.0, 0.24, 0.13, 0.06);
        this._noise(0.04, 3400, 0.14, { type: 'highpass', delaySec: 0.05 });
      } else if (slot === 'E') {
        this._chime(880, 0.22, 0.15);
        this._tone(340, 920, 0.20, 'sine', 0.13, 0.02);
      } else {
        this._chime(784, 0.14, 0.13);
        this._noise(0.06, 2100, 0.13, { type: 'bandpass', q: 2.0 });
      }
      return;
    }

    if (id === 'neon') {
      if (slot === 'X') {
        this._tone(280, 1180, 0.26, 'sawtooth', 0.18);
        this._noise(0.22, 3800, 0.20, { type: 'bandpass', q: 1.5, saturate: true });
        this._chime(1318.5, 0.26, 0.16, 0.05);
      } else if (slot === 'E') {
        this._noise(0.14, 2800, 0.18, { type: 'bandpass', q: 1.4, endFreq: 4200 });
        this._tone(420, 880, 0.14, 'triangle', 0.15);
      } else if (slot === 'C') {
        // Fast Lane twin electric curtain zip
        this._noise(0.22, 3200, 0.18, { type: 'bandpass', q: 1.3, endFreq: 1800 });
        this._tone(640, 1280, 0.18, 'sine', 0.13);
      } else {
        this._tone(880, 320, 0.14, 'sawtooth', 0.15);
        this._noise(0.12, 3400, 0.18, { type: 'bandpass', q: 2.0 });
      }
      return;
    }

    if (id === 'jett') {
      if (slot === 'X') {
        this._noise(0.16, 4200, 0.18, { type: 'highpass' });
        this._tone(1680, 2640, 0.18, 'triangle', 0.16);
        this._tone(2420, 3480, 0.14, 'sine', 0.12, 0.04);
      } else if (slot === 'Q' || slot === 'E') {
        this._noise(0.18, 1200, 0.22, { type: 'bandpass', q: 1.1, endFreq: 3200 });
        this._tone(310, 740, 0.16, 'sine', 0.15);
      } else {
        this._noise(0.22, 950, 0.19, { type: 'bandpass', q: 0.9, endFreq: 420 });
      }
      return;
    }

    if (id === 'raze') {
      if (slot === 'X') {
        this._tone(140, 44, 0.28, 'sine', 0.30);
        this._noise(0.22, 900, 0.26, { type: 'lowpass', saturate: true });
        this._tone(680, 420, 0.12, 'square', 0.09, 0.05);
      } else if (slot === 'C') {
        this._tone(720, 1080, 0.08, 'square', 0.10);
        this._tone(1080, 840, 0.08, 'square', 0.10, 0.09);
        this._noise(0.12, 1600, 0.13, { type: 'bandpass', q: 1.5 });
      } else {
        this._noise(0.22, 460, 0.28, { type: 'lowpass', saturate: true });
        this._tone(150, 36, 0.20, 'sawtooth', 0.20);
      }
      return;
    }

    if (id === 'omen') {
      if (slot === 'Q') {
        this._tone(580, 210, 0.28, 'sawtooth', 0.15);
        this._tone(185, 92, 0.32, 'sine', 0.20);
        this._noise(0.24, 950, 0.19, { type: 'bandpass', q: 1.4, endFreq: 360 });
      } else if (slot === 'X') {
        this._tone(98, 42, 0.45, 'sawtooth', 0.22);
        this._tone(148, 72, 0.40, 'triangle', 0.18, 0.05);
        this._noise(0.34, 440, 0.22, { type: 'lowpass' });
      } else if (slot === 'C') {
        // Shrouded Step shadow warp
        this._noise(0.22, 680, 0.18, { type: 'bandpass', q: 1.5, endFreq: 220 });
        this._tone(240, 110, 0.24, 'sine', 0.16);
      } else {
        // Dark Cover hollow orb
        this._tone(260, 140, 0.24, 'sine', 0.14);
        this._noise(0.22, 720, 0.16, { type: 'bandpass', q: 1.2, endFreq: 320 });
      }
      return;
    }

    if (id === 'fade') {
      if (slot === 'C') {
        // Prowler shadow beast snarl
        this._tone(260, 120, 0.24, 'sawtooth', 0.15);
        this._noise(0.22, 1150, 0.18, { type: 'bandpass', q: 1.8, endFreq: 420 });
      } else if (slot === 'Q') {
        // Seize ink tether snap
        this._chime(440, 0.18, 0.13);
        this._noise(0.18, 920, 0.18, { type: 'bandpass', q: 1.4, endFreq: 300 });
      } else if (slot === 'E') {
        // Haunt watcher shriek
        this._tone(640, 320, 0.22, 'triangle', 0.14);
        this._noise(0.20, 1400, 0.16, { type: 'bandpass', q: 1.5 });
      } else {
        // Nightfall dread roar
        this._tone(110, 44, 0.42, 'sawtooth', 0.22);
        this._noise(0.36, 520, 0.24, { type: 'lowpass', saturate: true });
      }
      return;
    }

    if (id === 'reyna') {
      if (slot === 'C') {
        this._tone(580, 220, 0.26, 'sawtooth', 0.15);
        this._noise(0.24, 980, 0.18, { type: 'bandpass', q: 1.4, endFreq: 380 });
      } else if (slot === 'Q') {
        // Devour soul siphon heal
        this._tone(280, 620, 0.22, 'sine', 0.15);
        this._chime(880, 0.22, 0.14, 0.05);
      } else if (slot === 'E') {
        // Dismiss intangible phase shift
        this._noise(0.22, 1600, 0.18, { type: 'bandpass', q: 1.6, endFreq: 480 });
        this._tone(360, 180, 0.20, 'sine', 0.14);
      } else {
        // Empress sinister surge
        this._tone(160, 72, 0.36, 'sawtooth', 0.20);
        this._chime(740, 0.28, 0.14, 0.04);
        this._noise(0.28, 1200, 0.20, { type: 'bandpass', q: 1.2 });
      }
      return;
    }

    if (id === 'yoru') {
      if (kind === 'blink') {
        // Gatecrash spatial dimensional rift teleport snap
        this._tone(165, 42, 0.28, 'sine', 0.24);
        this._tone(340, 1280, 0.16, 'triangle', 0.17);
        this._chime(1174.66, 0.24, 0.15, 0.025);
        this._noise(0.18, 2200, 0.19, { type: 'bandpass', q: 1.5, endFreq: 680 });
      } else if (slot === 'Q') {
        this._tone(1320, 420, 0.22, 'sine', 0.17);
        this._chime(1568, 0.18, 0.13);
      } else if (slot === 'C') {
        if (kind === 'deploy') {
          this._tone(420, 240, 0.09, 'triangle', 0.11);
          this._noise(0.05, 1600, 0.08, { type: 'bandpass', q: 1.8 });
        } else {
          this._noise(0.08, 900, 0.14, { type: 'bandpass', q: 1.6 });
          this._tone(240, 380, 0.14, 'triangle', 0.13, 0.05);
        }
      } else if (slot === 'X') {
        this._tone(130, 45, 0.32, 'sine', 0.22);
        this._chime(659.25, 0.30, 0.15);
        this._noise(0.22, 1900, 0.16, { type: 'bandpass', q: 1.4 });
      } else {
        this._chime(880, 0.18, 0.14);
        this._tone(320, 640, 0.16, 'sine', 0.13);
      }
      return;
    }

    if (id === 'waylay') {
      if (slot === 'Q') {
        // Lightspeed photon dash
        this._noise(0.14, 2800, 0.18, { type: 'bandpass', q: 1.5, endFreq: 4200 });
        this._tone(520, 1180, 0.14, 'sine', 0.15);
      } else if (slot === 'X') {
        // Convergent Paths prismatic surge
        this._chime(784, 0.26, 0.16);
        this._chime(1174.66, 0.32, 0.16, 0.06);
        this._tone(150, 52, 0.30, 'sine', 0.22);
      } else {
        this._chime(987.77, 0.20, 0.14);
        this._tone(420, 760, 0.16, 'triangle', 0.12);
      }
      return;
    }

    if (id === 'astra') {
      if (slot === 'X') {
        this._tone(110, 42, 0.40, 'sine', 0.26);
        this._chime(587.33, 0.32, 0.16);
        this._chime(880, 0.42, 0.15, 0.08);
      } else if (slot === 'C') {
        // Gravity Well inward pull
        this._tone(380, 120, 0.28, 'sine', 0.18);
        this._chime(659.25, 0.22, 0.13);
      } else {
        this._chime(784, 0.22, 0.15);
        this._chime(1174.66, 0.26, 0.12, 0.05);
      }
      return;
    }

    if (id === 'iso') {
      if (slot === 'X') {
        // Kill Contract digital domain drop
        this._tone(140, 48, 0.34, 'sine', 0.26);
        this._chime(659.25, 0.26, 0.16);
        this._chime(987.77, 0.36, 0.16, 0.08);
        this._noise(0.18, 2800, 0.16, { type: 'bandpass', q: 1.6 });
      } else if (slot === 'E') {
        // Double Tap shield chime
        this._chime(1046.5, 0.18, 0.15);
        this._chime(1567.98, 0.22, 0.12, 0.06);
      } else {
        this._tone(460, 820, 0.14, 'triangle', 0.15);
        this._noise(0.12, 2200, 0.14, { type: 'bandpass', q: 1.6 });
      }
      return;
    }

    if (id === 'sage') {
      if (slot === 'C') {
        this._chime(1480, 0.24, 0.15);
        this._chime(2093, 0.28, 0.13, 0.05);
        this._noise(0.16, 2200, 0.17, { type: 'bandpass', q: 1.6 });
      } else if (slot === 'Q') {
        // Slow Orb frost shatter
        this._chime(1318.5, 0.20, 0.14);
        this._noise(0.16, 3200, 0.16, { type: 'highpass', endFreq: 1400 });
      } else if (slot === 'X') {
        // Resurrection sacred chord
        this._chime(523.25, 0.34, 0.18);
        this._chime(783.99, 0.38, 0.18, 0.07);
        this._chime(1046.5, 0.46, 0.18, 0.14);
      } else {
        this._chime(523.25, 0.24, 0.15);
        this._chime(783.99, 0.30, 0.16, 0.08);
      }
      return;
    }

    if (id === 'clove') {
      if (slot === 'Q') {
        // Meddle decay orb pop
        this._tone(440, 190, 0.18, 'triangle', 0.16);
        this._noise(0.16, 1500, 0.16, { type: 'bandpass', q: 1.5 });
      } else if (slot === 'E') {
        // Ruse smoke cloud whisper
        this._noise(0.24, 1100, 0.18, { type: 'bandpass', q: 1.2, endFreq: 420 });
        this._tone(310, 170, 0.20, 'sine', 0.12);
      } else if (slot === 'X') {
        // Not Dead Yet butterfly rebirth
        this._chime(659.25, 0.26, 0.16);
        this._chime(987.77, 0.34, 0.16, 0.06);
        this._tone(160, 75, 0.28, 'sine', 0.18);
      } else {
        // Pick-me-up speed/heal surge
        this._tone(360, 720, 0.18, 'sine', 0.15);
        this._chime(880, 0.20, 0.13, 0.04);
      }
      return;
    }

    if (id === 'skye') {
      if (slot === 'C') {
        // Regrowth forest heal
        this._chime(587.33, 0.24, 0.15);
        this._chime(880.0, 0.30, 0.15, 0.08);
      } else if (slot === 'Q') {
        // Trailblazer wolf hound
        this._tone(240, 115, 0.22, 'sawtooth', 0.15);
        this._noise(0.16, 1200, 0.15, { type: 'bandpass', q: 1.5 });
      } else if (slot === 'E') {
        // Guiding Light hawk flash
        this._tone(1420, 720, 0.22, 'triangle', 0.17);
        this._chime(1760, 0.18, 0.13, 0.05);
      } else {
        // Seekers tracker bloom
        this._chime(784, 0.22, 0.15);
        this._noise(0.20, 1800, 0.16, { type: 'bandpass', q: 1.4 });
      }
      return;
    }

    if (id === 'miks') {
      if (slot === 'E') {
        // Groovy smoke vinyl mist
        this._noise(0.22, 1350, 0.18, { type: 'bandpass', q: 1.3, endFreq: 520 });
        this._tone(260, 140, 0.18, 'sawtooth', 0.12);
      } else {
        // Bass synth drop + harmonic chord
        this._tone(110, 55, 0.24, 'sawtooth', 0.19);
        this._chime(523.25, 0.20, 0.14);
        this._chime(659.25, 0.24, 0.13, 0.04);
        this._chime(783.99, 0.28, 0.12, 0.08);
      }
      return;
    }

    if (id === 'viper') {
      if (slot === 'X') {
        this._noise(0.36, 3000, 0.22, { type: 'highpass', endFreq: 1400 });
        this._tone(180, 82, 0.30, 'sine', 0.18);
      } else if (slot === 'C') {
        // Acid vial shatter + fizz
        this._noise(0.20, 3600, 0.18, { type: 'highpass', endFreq: 2100 });
        this._tone(340, 160, 0.14, 'triangle', 0.12);
      } else {
        this._noise(0.28, 3200, 0.20, { type: 'highpass', endFreq: 1700 });
        this._tone(210, 120, 0.20, 'sine', 0.12);
      }
      return;
    }

    if (id === 'phoenix') {
      if (slot === 'E') {
        // Curveball solar snap flash
        this._tone(1320, 440, 0.22, 'sine', 0.18);
        this._noise(0.10, 2600, 0.15, { type: 'bandpass', q: 1.8 });
      } else if (slot === 'X') {
        // Run It Back blazing rebirth
        this._chime(587.33, 0.24, 0.16);
        this._noise(0.24, 900, 0.20, { type: 'lowpass', saturate: true });
        this._tone(180, 62, 0.24, 'sawtooth', 0.16);
      } else {
        this._noise(0.22, 720, 0.22, { type: 'lowpass', saturate: true });
        this._tone(180, 58, 0.20, 'sawtooth', 0.16);
      }
      return;
    }

    if (id === 'harbor') {
      if (slot === 'Q') {
        // Cove water bubble shield
        this._chime(659.25, 0.22, 0.15);
        this._noise(0.22, 1100, 0.18, { type: 'bandpass', q: 1.2, endFreq: 420 });
      } else {
        this._noise(0.30, 820, 0.23, { type: 'lowpass', endFreq: 260 });
        this._tone(180, 95, 0.24, 'sine', 0.16);
      }
      return;
    }

    if (id === 'brimstone') {
      if (slot === 'C') {
        // Stim Beacon tactical drop + stim chord
        this._tone(660, 990, 0.10, 'sine', 0.13);
        this._chime(880, 0.20, 0.14, 0.05);
      } else if (slot === 'E') {
        // Sky Smoke bracer tap + orbital smoke thud
        this._tone(880, 1320, 0.06, 'sine', 0.12);
        this._noise(0.22, 780, 0.18, { type: 'bandpass', q: 1.2, delaySec: 0.08 });
      } else if (slot === 'X') {
        // Orbital Strike huge laser roar
        this._tone(110, 34, 0.42, 'sawtooth', 0.26);
        this._noise(0.38, 620, 0.28, { type: 'lowpass', endFreq: 150, saturate: true });
      } else {
        this._tone(190, 65, 0.18, 'triangle', 0.18);
        this._noise(0.22, 560, 0.22, { type: 'lowpass', saturate: true });
      }
      return;
    }

    if (id === 'kayo') {
      if (slot === 'Q') {
        // FLASH/drive digital flashbang
        this._tone(1180, 1760, 0.07, 'square', 0.11);
        this._tone(1480, 420, 0.22, 'sine', 0.18, 0.05);
      } else if (slot === 'E') {
        // ZERO/point suppression knife + EMP sonar
        this._noise(0.08, 2800, 0.15, { type: 'bandpass', q: 1.8 });
        this._chime(1046.5, 0.24, 0.15, 0.04);
        this._tone(420, 180, 0.18, 'sawtooth', 0.13, 0.06);
      } else if (slot === 'X') {
        // NULL/cmd EMP overdrive pulse
        this._tone(140, 52, 0.34, 'sawtooth', 0.22);
        this._tone(880, 1320, 0.14, 'square', 0.11, 0.04);
        this._noise(0.26, 1900, 0.20, { type: 'bandpass', q: 1.2, saturate: true });
      } else {
        // FRAG/ment explosive pulse
        this._noise(0.20, 740, 0.22, { type: 'lowpass', saturate: true });
        this._tone(520, 160, 0.16, 'square', 0.11);
      }
      return;
    }

    if (id === 'killjoy') {
      if (slot === 'X') {
        // Lockdown dome hum + capacitor charge
        this._tone(220, 440, 0.32, 'sawtooth', 0.16);
        this._chime(1046.5, 0.28, 0.15, 0.05);
      } else if (slot === 'E') {
        // Turret deploy servo + lock beep
        this._tone(780, 1180, 0.07, 'sine', 0.13);
        this._noise(0.08, 2200, 0.12, { type: 'bandpass', q: 1.8, delaySec: 0.04 });
      } else {
        this._tone(880, 1320, 0.07, 'sine', 0.12);
        this._noise(0.14, 1900, 0.15, { type: 'bandpass', q: 1.5 });
      }
      return;
    }

    if (id === 'deadlock') {
      if (slot === 'E') {
        // Barrier Mesh crystal hardlight lock
        this._chime(1174.66, 0.22, 0.15);
        this._noise(0.16, 2600, 0.16, { type: 'bandpass', q: 1.8 });
      } else if (slot === 'X') {
        // Annihilation nanowire cocoon hook
        this._noise(0.12, 3200, 0.18, { type: 'bandpass', q: 2.0 });
        this._tone(540, 220, 0.22, 'sawtooth', 0.16);
      } else {
        this._tone(620, 980, 0.09, 'triangle', 0.13);
        this._noise(0.14, 1800, 0.15, { type: 'bandpass', q: 1.6 });
      }
      return;
    }

    if (id === 'tejo') {
      if (slot === 'X') {
        // Armageddon airstrike siren + salvo boom
        this._tone(680, 920, 0.20, 'sawtooth', 0.14);
        this._noise(0.28, 560, 0.26, { type: 'lowpass', saturate: true, delaySec: 0.05 });
        this._tone(130, 38, 0.28, 'sine', 0.24, 0.05);
      } else if (slot === 'E') {
        // Guided Salvo twin missile whistle
        this._tone(960, 420, 0.18, 'triangle', 0.14);
        this._noise(0.16, 1400, 0.16, { type: 'bandpass', q: 1.4 });
      } else {
        this._tone(820, 1240, 0.08, 'sine', 0.12);
        this._noise(0.14, 1700, 0.15, { type: 'bandpass', q: 1.5 });
      }
      return;
    }

    if (id === 'gekko') {
      if (slot === 'C') {
        this._noise(0.18, 1200, 0.18, { type: 'bandpass', q: 1.4, endFreq: 480 });
        this._tone(380, 180, 0.16, 'sine', 0.14);
      } else {
        this._tone(520, 940, 0.10, 'sine', 0.15);
        this._tone(940, 680, 0.10, 'triangle', 0.13, 0.08);
        this._noise(0.12, 1600, 0.13);
      }
      return;
    }

    if (id === 'veto') {
      if (slot === 'X') {
        // Evolution bio-mutation monster roar
        this._tone(125, 44, 0.38, 'sawtooth', 0.24);
        this._noise(0.30, 720, 0.24, { type: 'lowpass', saturate: true });
      } else {
        // Void/mutation gadget snap
        this._tone(340, 680, 0.14, 'triangle', 0.14);
        this._noise(0.14, 1450, 0.15, { type: 'bandpass', q: 1.5 });
      }
      return;
    }

    if (id === 'steve') {
      if (slot === 'C') {
        this._noise(0.10, 2600, 0.16, { type: 'bandpass', q: 1.8 });
        this._tone(620, 940, 0.09, 'triangle', 0.13);
      } else if (slot === 'Q') {
        this._tone(240, 120, 0.12, 'square', 0.12);
        this._noise(0.06, 1800, 0.16);
      } else if (slot === 'X') {
        // Netherite anvil + enchantment powerup
        this._chime(523.25, 0.20, 0.16);
        this._chime(1046.5, 0.28, 0.16, 0.08);
        this._tone(180, 90, 0.18, 'triangle', 0.16);
      } else {
        this._chime(523.25, 0.16, 0.14);
        this._chime(783.99, 0.22, 0.15, 0.07);
      }
      return;
    }

    if (id === 'mario') {
      if (slot === 'X') {
        [523, 659, 784, 1046].forEach((f, idx) => this._tone(f, f * 1.02, 0.11, 'square', 0.10, idx * 0.06));
      } else if (slot === 'Q') {
        // Koopa shell kick
        this._tone(280, 560, 0.10, 'triangle', 0.16);
        this._noise(0.08, 1800, 0.14);
      } else if (slot === 'E') {
        // Super Stomp spring jump
        this._tone(320, 980, 0.15, 'sine', 0.17);
      } else {
        this._tone(420, 880, 0.12, 'sine', 0.15);
        this._tone(540, 320, 0.10, 'triangle', 0.11, 0.06);
      }
      return;
    }

    if (id === 'freddy') {
      if (slot === 'C') {
        // Power Outage descending music-box notes + blackout hum
        this._chime(587.33, 0.18, 0.13);
        this._chime(440.0, 0.24, 0.13, 0.11);
        this._tone(95, 42, 0.30, 'sawtooth', 0.18, 0.08);
      } else if (slot === 'Q') {
        // Animatronic triple claw swipe
        this._noise(0.10, 2600, 0.20, { type: 'bandpass', q: 1.5, endFreq: 900, saturate: true });
        this._tone(260, 95, 0.14, 'sawtooth', 0.15);
      } else if (slot === 'E') {
        // Jumpscare lunge shriek
        this._tone(720, 260, 0.22, 'square', 0.13);
        this._noise(0.18, 1500, 0.20, { type: 'bandpass', q: 1.2, saturate: true });
      } else {
        // Showtime Jumpscare massive blackout slam
        this._tone(105, 38, 0.36, 'sawtooth', 0.24);
        this._tone(780, 240, 0.24, 'square', 0.13, 0.02);
        this._noise(0.28, 1200, 0.24, { type: 'bandpass', q: 1.1, saturate: true });
      }
      return;
    }

    if (id === 'kirby') {
      if (slot === 'E') {
        // Inhale vacuum suction swoosh
        this._noise(0.26, 1800, 0.18, { type: 'bandpass', q: 1.4, endFreq: 420 });
        this._tone(680, 280, 0.22, 'sine', 0.14);
      } else if (slot === 'X') {
        // Warp Star cosmic whistle + crash
        this._tone(540, 1480, 0.20, 'sine', 0.17);
        this._chime(1046.5, 0.26, 0.15, 0.08);
        this._chime(1567.98, 0.30, 0.13, 0.14);
      } else {
        this._tone(540, 1180, 0.14, 'sine', 0.16);
        this._chime(1046.5, 0.20, 0.13, 0.05);
      }
      return;
    }

    // Generic fallback by kind
    if (kind === 'flash') {
      this._tone(1400, 380, 0.25, 'sine', 0.20);
    } else if (kind === 'heal') {
      this._chime(523.25, 0.20, 0.15);
      this._chime(783.99, 0.28, 0.15, 0.08);
    } else if (kind === 'dash' || kind === 'blink') {
      this._noise(0.14, 1600, 0.20);
      this._tone(280, 560, 0.14, 'sine', 0.14);
    } else if (kind === 'explosion') {
      this._noise(0.32, 320, 0.34, { type: 'lowpass', saturate: true });
      this._tone(120, 32, 0.3, 'sawtooth', 0.24);
    } else if (kind === 'smoke') {
      this._noise(0.28, 900, 0.21);
      this._tone(220, 120, 0.24, 'sine', 0.13);
    } else if (kind === 'wall') {
      this._noise(0.22, 1450, 0.22);
      this._tone(190, 440, 0.24, 'triangle', 0.18);
    } else if (kind === 'recall') {
      this._tone(392, 523, 0.16, 'sine', 0.13);
      this._tone(523, 784, 0.22, 'sine', 0.14, 0.12);
    } else if (kind === 'slash') {
      this.playMelee('sword');
    } else if (kind === 'claw' || kind === 'fist' || kind === 'kirby_orb') {
      this.playMelee(kind);
    } else {
      this._tone(340, 660, 0.18, 'triangle', 0.16);
    }
  }

  playGold() {
    this.unlock();
    this._chime(1318.5, 0.11, 0.12, 0.0);
    this._chime(1760.0, 0.14, 0.11, 0.045);
  }

  playLevelUp() {
    this.unlock();
    this._chime(523.25, 0.18, 0.18, 0.0);
    this._chime(659.25, 0.20, 0.18, 0.09);
    this._chime(783.99, 0.26, 0.20, 0.18);
    this._chime(1046.5, 0.36, 0.22, 0.27);
  }

  playTurretShot() {
    this.unlock();
    this._tone(1680, 340, 0.16, 'sawtooth', 0.16, 0.0);
    this._tone(2450, 620, 0.12, 'triangle', 0.12, 0.0);
    this._tone(140, 52, 0.10, 'sine', 0.20, 0.0);
    this._noise(0.06, 3200, 0.18, { type: 'bandpass', q: 2.0, saturate: true });
  }

  playFireballImpact() {
    this.unlock();
    this._tone(118, 22, 0.34, 'sine', 0.42, 0.0);
    this._tone(165, 34, 0.28, 'sawtooth', 0.26, 0.0);
    this._noise(0.36, 340, 0.44, { type: 'lowpass', endFreq: 110, saturate: true });
    this._noise(0.14, 1450, 0.26, { type: 'bandpass', q: 1.0, delaySec: 0.01 });
  }

  playMonsterRoar() {
    this.unlock();
    this._noise(0.28, 420, 0.25, { type: 'lowpass' });
    this._tone(145, 62, 0.34, 'sawtooth', 0.22);
  }

  playMatchEnd(won = true) {
    this.unlock();
    if (won) {
      this._chime(523.25, 0.22, 0.20, 0.0);
      this._chime(659.25, 0.22, 0.20, 0.14);
      this._chime(783.99, 0.28, 0.22, 0.28);
      this._chime(1046.5, 0.56, 0.24, 0.44);
      this.playAnnouncer('victory', { priority: 3 });
    } else {
      this._tone(392.0, 369.99, 0.24, 'sawtooth', 0.16, 0.0);
      this._tone(349.23, 311.13, 0.28, 'sawtooth', 0.16, 0.22);
      this._tone(261.63, 196.0, 0.52, 'sawtooth', 0.18, 0.46);
      this.playAnnouncer('defeat', { priority: 3 });
    }
  }
}

export const soundEngine = new SoundEngine();
