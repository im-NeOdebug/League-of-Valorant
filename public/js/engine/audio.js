// League of Valorant — Spatial Audio, Realistic Gun Acoustics, LoL Announcer/Shop/Ping & 31-Champion Voiceline Engine

const WEAPON_VARIANTS = {
  spectre: 3,
  phantom: 3,
  chamber_q: 2,
  vandal: 2,
  sheriff: 2,
  chamber_ult: 2,
  operator: 2,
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

const AGENT_VOICE_FX = {
  kayo: { style: 'robot', rate: 1.0, gain: 0.95 },
  freddy: { style: 'animatronic', rate: 0.96, gain: 1.05 },
  omen: { style: 'shadow', rate: 0.97, gain: 1.05 },
  fade: { style: 'shadow', rate: 0.99, gain: 1.0 },
  reyna: { style: 'shadow', rate: 1.0, gain: 0.98 },
  astra: { style: 'cosmic', rate: 1.0, gain: 0.98 },
  veto: { style: 'cosmic', rate: 0.98, gain: 1.02 },
  waylay: { style: 'cosmic', rate: 1.02, gain: 0.95 },
  clove: { style: 'cosmic', rate: 1.0, gain: 0.95 },
  breach: { style: 'radio', rate: 1.0, gain: 1.0 },
  brimstone: { style: 'radio', rate: 1.0, gain: 1.02 },
  tejo: { style: 'radio', rate: 1.0, gain: 0.98 },
  deadlock: { style: 'radio', rate: 1.0, gain: 0.96 },
  viper: { style: 'mask', rate: 0.98, gain: 0.98 },
  kirby: { style: 'cute', rate: 1.05, gain: 0.92 },
  mario: { style: 'cute', rate: 1.02, gain: 0.95 },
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
    this._bufCache = new Map();
    this._lastShotVariant = new Map();

    // Throttles & channel locks
    this._lastWarnAt = 0;
    this._lastTurretVoiceAt = 0;
    this._lastHurtAt = 0;
    this._lastJungleHitAt = 0;
    this._lastShopOpenAt = 0;
    this._lastPingVoiceAt = 0;
    this._lastChampVoiceAt = 0;
    this._lastRemoteVoiceAt = 0;
    this._lastDistantShotAt = 0;
    this._shopBuyIdx = 0;

    // Active voice sources & announcer queue
    this._annSrc = null;
    this._annBusyUntil = 0;
    this._annQueue = [];
    this._annTimer = null;
    this._shopSrc = null;
    this._pingSrc = null;
    this._champSrc = null;
    this._remoteSrc = null;
    this._lobbySrc = null;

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
    const urls = [
      './assets/audio/weapons/spectre_1.wav',
      './assets/audio/weapons/spectre_2.wav',
      './assets/audio/weapons/spectre_3.wav',
      './assets/audio/weapons/phantom_1.wav',
      './assets/audio/weapons/phantom_2.wav',
      './assets/audio/weapons/chamber_q_1.wav',
      './assets/audio/weapons/chamber_ult_1.wav',
      './assets/audio/weapons/bucky_1.wav',
      './assets/audio/weapons/judge_1.wav',
      './assets/audio/weapons/ares_1.wav',
      './assets/audio/weapons/odin_1.wav',
      './assets/audio/weapons/neon_ult_1.wav',
      './assets/audio/weapons/reload_smg.wav',
      './assets/audio/weapons/reload_rifle.wav',
      './assets/audio/weapons/reload_lmg.wav',
      './assets/audio/weapons/reload_bucky.wav',
      './assets/audio/ping/default.mp3',
      './assets/audio/ping/danger.mp3',
      './assets/audio/ping/missing.mp3',
      './assets/audio/ping/omw.mp3',
      './assets/audio/ping/assist.mp3',
      './assets/audio/shop/shop_open.mp3',
      './assets/audio/shop/buy_item_1.mp3',
      './assets/audio/shop/buy_item_2.mp3',
      './assets/audio/shop/buy_item_3.mp3',
      './assets/audio/shop/buy_legendary.mp3',
      './assets/audio/shop/buy_gun.mp3',
      './assets/audio/shop/sell_item.mp3',
      './assets/audio/shop/undo_purchase.mp3',
      './assets/audio/shop/no_gold.mp3',
      './assets/audio/shop/out_of_fountain.mp3',
      './assets/audio/announcer/match_start.mp3',
      './assets/audio/announcer/minions_spawn.mp3',
      './assets/audio/announcer/first_blood.mp3',
      './assets/audio/announcer/kill_enemy.mp3',
      './assets/audio/announcer/ally_slain.mp3',
      './assets/audio/announcer/you_slain.mp3',
      './assets/audio/announcer/double_kill.mp3',
      './assets/audio/announcer/turret_warn.mp3',
      './assets/audio/announcer/victory.mp3',
      './assets/audio/announcer/defeat.mp3',
    ];
    for (const u of urls) this._loadBuffer(u);
  }

  preloadChampion(agentId) {
    if (!agentId || this._preloadedChamps.has(agentId)) return;
    this._preloadedChamps.add(agentId);
    if (!this.ctx) return;
    for (const slot of ['select', 'C', 'Q', 'E', 'X']) {
      this._loadBuffer(`./assets/audio/champions/${agentId}/${slot}.mp3`);
    }
  }

  _gain(mult = 1) {
    const dest = this._dest();
    if (!this.ctx || !dest || this.volume <= 0.01) return null;
    const g = this.ctx.createGain();
    g.gain.value = mult;
    g.connect(dest);
    return g;
  }

  _noise(duration = 0.08, filterFreq = 1200, gainAmt = 0.25, opts = {}) {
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
    out.gain.setValueAtTime(gainAmt, now);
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
    out.gain.setValueAtTime(gainAmt, now);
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

  _playVoiceBuffer(buf, { gain = 0.95, rate = 1.0, style = 'clean', onNode } = {}) {
    const dest = this._dest();
    if (!this.ctx || !dest || !buf || this.volume <= 0.01) return null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;

    const g = ctx.createGain();
    g.gain.value = gain;

    if (style === 'robot') {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1350;
      bp.Q.value = 0.75;
      const delay = ctx.createDelay(0.1);
      delay.delayTime.value = 0.013;
      const fb = ctx.createGain();
      fb.gain.value = 0.36;
      src.connect(bp);
      bp.connect(g);
      bp.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(g);
    } else if (style === 'animatronic') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2500;
      const shaper = ctx.createWaveShaper();
      shaper.curve = this._driveCurve;
      const delay = ctx.createDelay(0.2);
      delay.delayTime.value = 0.035;
      const wet = ctx.createGain();
      wet.gain.value = 0.32;
      src.connect(lp);
      lp.connect(shaper);
      shaper.connect(g);
      shaper.connect(delay);
      delay.connect(wet);
      wet.connect(g);
    } else if (style === 'shadow') {
      const low = ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 260;
      low.gain.value = 5.5;
      const delay = ctx.createDelay(0.25);
      delay.delayTime.value = 0.095;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1750;
      const fb = ctx.createGain();
      fb.gain.value = 0.28;
      src.connect(low);
      low.connect(g);
      low.connect(delay);
      delay.connect(lp);
      lp.connect(fb);
      fb.connect(delay);
      lp.connect(g);
    } else if (style === 'cosmic') {
      const delay = ctx.createDelay(0.2);
      delay.delayTime.value = 0.052;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 850;
      const wet = ctx.createGain();
      wet.gain.value = 0.26;
      src.connect(g);
      src.connect(delay);
      delay.connect(hp);
      hp.connect(wet);
      wet.connect(g);
    } else if (style === 'radio') {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1480;
      bp.Q.value = 0.65;
      src.connect(bp);
      bp.connect(g);
    } else if (style === 'mask') {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1280;
      bp.Q.value = 0.85;
      src.connect(bp);
      bp.connect(g);
    } else if (style === 'arena') {
      const delay = ctx.createDelay(0.25);
      delay.delayTime.value = 0.058;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2800;
      const wet = ctx.createGain();
      wet.gain.value = 0.22;
      src.connect(g);
      src.connect(delay);
      delay.connect(lp);
      lp.connect(wet);
      wet.connect(g);
    } else {
      src.connect(g);
    }

    g.connect(dest);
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

  playReload(gunId = 'spectre') {
    this.unlock();
    if (!this.ctx || this.volume <= 0.01) return;
    const id = String(gunId || 'spectre').toLowerCase();
    const rk = RELOAD_FILE_MAP[id] || 'reload_smg';
    const buf = this._getDecodedBufferSync(`./assets/audio/weapons/${rk}.wav`);
    if (buf) {
      const g = this._gain(0.76);
      if (g) {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(g);
        src.start();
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
      const durMs = Math.max(800, Math.round(buf.duration * 1000));
      this._annBusyUntil = performance.now() + durMs + 120;
      this._annSrc = this._playVoiceBuffer(buf, { gain: 0.96, rate: 1.0, style: 'arena' });
      clearTimeout(this._annTimer);
      this._annTimer = setTimeout(() => {
        if (this._annQueue.length > 0) {
          const next = this._annQueue.shift();
          this._playAnnouncerNow(next.key);
        }
      }, durMs + 150);
    });
  }

  // ==================== LOL SHOPKEEPER VOICELINES & SFX ====================
  playShopOpen() {
    this.unlock();
    const now = performance.now();
    if (now - this._lastShopOpenAt < 25000) return;
    this._lastShopOpenAt = now;
    this._chime(880, 0.14, 0.10, 0.0);
    this._playShopVoice('shop_open');
  }

  playShopBuy(kind = 'item', isLegendary = false) {
    this.unlock();
    this.playGold();
    if (kind === 'gun') {
      this._noise(0.04, 2800, 0.16, { type: 'bandpass', q: 2.4, delaySec: 0.02 });
      this._tone(480, 260, 0.05, 'triangle', 0.11, 0.06);
      this._playShopVoice('buy_gun');
    } else if (isLegendary) {
      this._chime(1046.5, 0.25, 0.16, 0.05);
      this._playShopVoice('buy_legendary');
    } else {
      const variants = ['buy_item_1', 'buy_item_2', 'buy_item_3'];
      const key = variants[this._shopBuyIdx % variants.length];
      this._shopBuyIdx++;
      this._playShopVoice(key);
    }
  }

  playShopSell() {
    this.unlock();
    this.playGold();
    this._playShopVoice('sell_item');
  }

  playShopUndo() {
    this.unlock();
    this._chime(784, 0.12, 0.12, 0.0);
    this._chime(587, 0.14, 0.10, 0.06);
    this._playShopVoice('undo_purchase');
  }

  playShopError(reason = 'no_gold') {
    this.unlock();
    this._tone(240, 160, 0.14, 'sawtooth', 0.12, 0.0);
    this._playShopVoice(reason === 'out_of_fountain' ? 'out_of_fountain' : 'no_gold');
  }

  _playShopVoice(key) {
    if (!this.ctx || this.volume <= 0.01) return;
    this._loadBuffer(`./assets/audio/shop/${key}.mp3`).then((buf) => {
      if (!buf || !this.ctx) return;
      try { this._shopSrc?.stop(); } catch (_) {}
      this._shopSrc = this._playVoiceBuffer(buf, { gain: 0.90, rate: 1.0, style: 'clean' });
    });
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
      this._pingSrc = this._playVoiceBuffer(buf, { gain: 0.88, rate: 1.0, style: 'radio' });
    });
  }

  // ==================== CHAMPION VOICELINES (31 CHAMPIONS × 5 LINES) ====================
  playChampionVoice(agentId, slot = 'select', { isLocal = true, dist = 0, force = false } = {}) {
    this.unlock();
    if (!this.ctx || this.volume <= 0.01 || !agentId) return;
    const s = ['select', 'C', 'Q', 'E', 'X'].includes(slot) ? slot : 'select';
    const now = performance.now();

    if (s === 'select') {
      this.preloadChampion(agentId);
      this._loadBuffer(`./assets/audio/champions/${agentId}/select.mp3`).then((buf) => {
        if (!buf || !this.ctx) return;
        try { this._lobbySrc?.stop(); } catch (_) {}
        const fx = AGENT_VOICE_FX[agentId] || { style: 'clean', rate: 1.0, gain: 0.92 };
        this._lobbySrc = this._playVoiceBuffer(buf, { gain: fx.gain * 0.9, rate: fx.rate, style: fx.style });
      });
      return;
    }

    if (isLocal) {
      const isUlt = s === 'X';
      if (!force && !isUlt && now - this._lastChampVoiceAt < 2200) return;
      this._lastChampVoiceAt = now;
      this._loadBuffer(`./assets/audio/champions/${agentId}/${s}.mp3`).then((buf) => {
        if (!buf || !this.ctx) return;
        try { this._champSrc?.stop(); } catch (_) {}
        const fx = AGENT_VOICE_FX[agentId] || { style: 'clean', rate: 1.0, gain: 0.95 };
        this._champSrc = this._playVoiceBuffer(buf, { gain: fx.gain, rate: fx.rate, style: fx.style });
      });
    } else {
      if (dist > 55) return;
      const isUlt = s === 'X';
      if (!isUlt && dist > 22) return;
      if (now - this._lastRemoteVoiceAt < (isUlt ? 1800 : 5500)) return;
      this._lastRemoteVoiceAt = now;
      const atten = Math.max(0.18, 1 - dist / 58) * 0.68;
      this._loadBuffer(`./assets/audio/champions/${agentId}/${s}.mp3`).then((buf) => {
        if (!buf || !this.ctx) return;
        try { this._remoteSrc?.stop(); } catch (_) {}
        const fx = AGENT_VOICE_FX[agentId] || { style: 'clean', rate: 1.0, gain: 0.92 };
        this._remoteSrc = this._playVoiceBuffer(buf, { gain: fx.gain * atten, rate: fx.rate, style: fx.style });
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
      // Compound bow draw click
      this._tone(420, 680, 0.06, 'triangle', 0.12);
      this._noise(0.035, 2200, 0.10, { type: 'bandpass', q: 2.0 });
    } else if (id === 'chamber') {
      // Golden slide/card chime
      this._chime(1318, 0.12, 0.12);
      this._noise(0.025, 3400, 0.12, { type: 'highpass' });
    } else if (id === 'kayo' || id === 'killjoy' || id === 'tejo' || id === 'deadlock') {
      // Tech gadget ready chirp
      this._tone(960, 1440, 0.055, 'sine', 0.11);
      this._tone(1440, 1920, 0.045, 'triangle', 0.08, 0.035);
    } else if (id === 'omen' || id === 'fade' || id === 'reyna' || id === 'yoru') {
      // Dark rift whisper ready
      this._noise(0.09, 850, 0.12, { type: 'bandpass', q: 1.5 });
      this._tone(220, 160, 0.10, 'sine', 0.10);
    } else {
      // Crisp Valorant equip pulse
      this._tone(520, 780, 0.055, 'sine', 0.11);
      this._noise(0.03, 2400, 0.09, { type: 'bandpass', q: 1.8 });
    }
  }

  playAbility(kind = 'generic', ctx = {}) {
    this.unlock();
    const id = String(ctx.agentId || '').toLowerCase();
    const slot = ctx.slotKey || null;
    const abKind = ctx.abKind || '';

    // 1. Champion-matched bespoke Ability SFX
    this._playChampionAbilitySfx(kind, id, slot, abKind);

    // 2. Synced Champion Voiceline (skip if explicitly muted or remote non-ult)
    if (id && slot && !ctx.skipVoice) {
      this.playChampionVoice(id, slot, {
        isLocal: ctx.isLocal !== false,
        dist: ctx.dist || 0,
        force: !!ctx.forceVoice,
      });
    }
  }

  _playChampionAbilitySfx(kind, id, slot, abKind) {
    // Signature per-champion / per-ability soundscapes!
    if (id === 'sova') {
      if (slot === 'C') {
        // Owl Drone propeller startup + electronic beep
        this._tone(280, 620, 0.22, 'sawtooth', 0.12);
        this._noise(0.24, 1800, 0.16, { type: 'bandpass', q: 1.6, endFreq: 2600 });
        this._chime(1320, 0.14, 0.10, 0.05);
      } else if (slot === 'Q') {
        // Shock Bolt bow twang + electric arc whistle
        this._tone(540, 180, 0.14, 'triangle', 0.20);
        this._noise(0.10, 3200, 0.18, { type: 'bandpass', q: 2.0 });
        this._tone(1180, 1640, 0.12, 'sawtooth', 0.10, 0.03);
      } else if (slot === 'E') {
        // Recon Bolt bow snap + sonar radar ping
        this._tone(480, 190, 0.12, 'triangle', 0.18);
        this._chime(1046.5, 0.28, 0.18, 0.08);
        this._chime(1567.98, 0.36, 0.14, 0.18);
      } else if (slot === 'X') {
        // Hunter's Fury deep rail-bow charge + thunderous beam
        this._tone(180, 640, 0.28, 'sawtooth', 0.22);
        this._noise(0.26, 2600, 0.26, { type: 'bandpass', q: 1.2, saturate: true });
        this._tone(95, 38, 0.32, 'sine', 0.30, 0.06);
      }
      return;
    }

    if (id === 'breach') {
      // Heavy hydraulic piston + seismic earth-shatter rumble
      this._tone(135, 34, 0.32, 'sine', 0.34);
      this._tone(210, 58, 0.26, 'sawtooth', 0.20);
      this._noise(0.28, 420, 0.36, { type: 'lowpass', endFreq: 120, saturate: true });
      this._noise(0.08, 2200, 0.18, { type: 'bandpass', q: 2.2 });
      return;
    }

    if (id === 'chamber') {
      if (slot === 'Q' || slot === 'X') {
        // Golden gun materialize chime + precision lock
        this._chime(1174.66, 0.18, 0.18);
        this._chime(1760.0, 0.24, 0.14, 0.06);
        this._noise(0.04, 3400, 0.16, { type: 'highpass', delaySec: 0.05 });
      } else if (slot === 'E') {
        // Golden teleport shimmer
        this._chime(880, 0.22, 0.16);
        this._tone(340, 920, 0.20, 'sine', 0.14, 0.02);
      } else {
        this._chime(784, 0.14, 0.14);
        this._noise(0.06, 2100, 0.14, { type: 'bandpass', q: 2.0 });
      }
      return;
    }

    if (id === 'neon') {
      if (slot === 'X') {
        // Overdrive high-voltage discharge
        this._tone(280, 1180, 0.28, 'sawtooth', 0.20);
        this._noise(0.24, 3800, 0.24, { type: 'bandpass', q: 1.5, saturate: true });
        this._chime(1318.5, 0.28, 0.18, 0.05);
      } else if (slot === 'E') {
        this._noise(0.14, 2800, 0.20, { type: 'bandpass', q: 1.4, endFreq: 4200 });
        this._tone(420, 880, 0.14, 'triangle', 0.16);
      } else {
        // Electric snap + bounce zap
        this._tone(880, 320, 0.14, 'sawtooth', 0.16);
        this._noise(0.12, 3400, 0.20, { type: 'bandpass', q: 2.0 });
      }
      return;
    }

    if (id === 'jett') {
      if (slot === 'X') {
        // Blade Storm 5-knife metallic fan shing!
        this._noise(0.16, 4200, 0.22, { type: 'highpass' });
        this._tone(1680, 2640, 0.18, 'triangle', 0.18);
        this._tone(2420, 3480, 0.14, 'sine', 0.14, 0.04);
      } else if (slot === 'Q' || slot === 'E') {
        // Crisp wind gust sweep
        this._noise(0.18, 1200, 0.26, { type: 'bandpass', q: 1.1, endFreq: 3200 });
        this._tone(310, 740, 0.16, 'sine', 0.16);
      } else {
        this._noise(0.22, 950, 0.22, { type: 'bandpass', q: 0.9, endFreq: 420 });
      }
      return;
    }

    if (id === 'raze') {
      if (slot === 'X') {
        // Showstopper bazooka ready + heavy launch thump
        this._tone(140, 44, 0.28, 'sine', 0.34);
        this._noise(0.22, 900, 0.30, { type: 'lowpass', saturate: true });
        this._tone(680, 420, 0.12, 'square', 0.10, 0.05);
      } else if (slot === 'C') {
        // Boom Bot mechanical chirps + wheels
        this._tone(720, 1080, 0.08, 'square', 0.11);
        this._tone(1080, 840, 0.08, 'square', 0.11, 0.09);
        this._noise(0.12, 1600, 0.14, { type: 'bandpass', q: 1.5 });
      } else {
        // Satchel / Paint Shells explosive pop
        this._noise(0.22, 460, 0.34, { type: 'lowpass', saturate: true });
        this._tone(150, 36, 0.22, 'sawtooth', 0.24);
      }
      return;
    }

    if (id === 'omen' || id === 'fade' || id === 'reyna') {
      if (kind === 'flash' || slot === 'C' && id === 'reyna' || slot === 'Q' && id === 'omen') {
        // Eerie shadow shriek + nearsight pulse
        this._tone(580, 210, 0.28, 'sawtooth', 0.16);
        this._tone(185, 92, 0.34, 'sine', 0.22);
        this._noise(0.26, 950, 0.22, { type: 'bandpass', q: 1.4, endFreq: 380 });
      } else if (slot === 'X') {
        // Dark ultimate dread gong
        this._tone(110, 48, 0.45, 'sawtooth', 0.24);
        this._tone(165, 82, 0.40, 'triangle', 0.20, 0.05);
        this._noise(0.36, 480, 0.26, { type: 'lowpass' });
      } else {
        this._noise(0.24, 720, 0.20, { type: 'bandpass', q: 1.3, endFreq: 260 });
        this._tone(240, 130, 0.24, 'sine', 0.16);
      }
      return;
    }

    if (id === 'yoru' || id === 'waylay' || id === 'astra' || id === 'iso') {
      if (slot === 'X') {
        // Cosmic / dimensional tear chime + sub-boom
        this._tone(130, 45, 0.32, 'sine', 0.28);
        this._chime(659.25, 0.30, 0.18);
        this._chime(987.77, 0.42, 0.18, 0.08);
        this._noise(0.22, 2400, 0.18, { type: 'bandpass', q: 1.4 });
      } else {
        this._chime(880, 0.18, 0.15);
        this._tone(320, 640, 0.16, 'sine', 0.14);
        this._noise(0.14, 1800, 0.15, { type: 'bandpass', q: 1.5 });
      }
      return;
    }

    if (id === 'sage' || id === 'clove' || id === 'skye' || id === 'miks') {
      if (id === 'miks') {
        // Groovy bass synth drop + harmonic chord
        this._tone(110, 55, 0.26, 'sawtooth', 0.22);
        this._chime(523.25, 0.22, 0.16);
        this._chime(659.25, 0.26, 0.15, 0.04);
        this._chime(783.99, 0.30, 0.14, 0.08);
      } else if (kind === 'wall' || (id === 'sage' && slot === 'C')) {
        // Crystalline ice wall shatter/formation
        this._chime(1480, 0.24, 0.16);
        this._chime(2093, 0.28, 0.14, 0.05);
        this._noise(0.18, 2200, 0.20, { type: 'bandpass', q: 1.6 });
      } else if (kind === 'heal' || slot === 'E' || slot === 'X') {
        this._chime(523.25, 0.24, 0.16);
        this._chime(783.99, 0.32, 0.18, 0.08);
        this._chime(1046.5, 0.38, 0.14, 0.16);
      } else {
        this._chime(698.46, 0.20, 0.15);
        this._noise(0.14, 1500, 0.15);
      }
      return;
    }

    if (id === 'viper' || id === 'phoenix' || id === 'harbor' || id === 'brimstone') {
      if (id === 'viper') {
        // Pressurized venom hiss
        this._noise(0.32, 3400, 0.24, { type: 'highpass', endFreq: 1800 });
        this._tone(210, 120, 0.24, 'sine', 0.14);
      } else if (id === 'harbor') {
        // Crashing water wave
        this._noise(0.34, 820, 0.28, { type: 'lowpass', endFreq: 280 });
        this._tone(180, 95, 0.26, 'sine', 0.18);
      } else {
        // Fire / Orbital blast
        this._noise(0.28, 520, 0.32, { type: 'lowpass', saturate: true });
        this._tone(145, 42, 0.26, 'sawtooth', 0.22);
      }
      return;
    }

    if (id === 'killjoy' || id === 'deadlock' || id === 'tejo' || id === 'gekko' || id === 'veto') {
      if (id === 'gekko') {
        // Playful creature chirp + pop
        this._tone(520, 940, 0.10, 'sine', 0.16);
        this._tone(940, 680, 0.10, 'triangle', 0.14, 0.08);
        this._noise(0.12, 1600, 0.14);
      } else {
        // High-tech lock / ordnance beep + burst
        this._tone(880, 1320, 0.08, 'sine', 0.14);
        this._tone(1320, 660, 0.10, 'triangle', 0.12, 0.06);
        this._noise(0.16, 1800, 0.20, { type: 'bandpass', q: 1.4 });
      }
      return;
    }

    if (id === 'steve') {
      if (slot === 'C') {
        this._noise(0.10, 2600, 0.18, { type: 'bandpass', q: 1.8 });
        this._tone(620, 940, 0.09, 'triangle', 0.14);
      } else if (slot === 'Q') {
        this._tone(240, 120, 0.12, 'square', 0.14);
        this._noise(0.06, 1800, 0.18);
      } else {
        this._chime(523.25, 0.16, 0.15);
        this._chime(783.99, 0.22, 0.16, 0.07);
      }
      return;
    }

    if (id === 'mario') {
      if (slot === 'X') {
        // Cheerful star power arpeggio
        [523, 659, 784, 1046].forEach((f, idx) => this._tone(f, f * 1.02, 0.11, 'square', 0.11, idx * 0.06));
      } else {
        this._tone(360, 920, 0.14, 'sine', 0.18);
        this._tone(540, 320, 0.10, 'triangle', 0.12, 0.06);
      }
      return;
    }

    if (id === 'freddy') {
      // Animatronic power-outage buzz + heavy jumpscare slam
      this._tone(110, 42, 0.34, 'sawtooth', 0.26);
      this._tone(780, 240, 0.24, 'square', 0.14, 0.02);
      this._noise(0.28, 1200, 0.28, { type: 'bandpass', q: 1.1, saturate: true });
      return;
    }

    if (id === 'kirby') {
      // Bouncy pink puffball inhale / star chime
      this._tone(540, 1180, 0.14, 'sine', 0.18);
      this._chime(1046.5, 0.20, 0.14, 0.05);
      return;
    }

    // Generic fallback by kind
    if (kind === 'flash') {
      this._tone(1400, 380, 0.25, 'sine', 0.22);
    } else if (kind === 'heal') {
      this._chime(523.25, 0.20, 0.16);
      this._chime(783.99, 0.28, 0.16, 0.08);
    } else if (kind === 'dash' || kind === 'blink') {
      this._noise(0.14, 1600, 0.22);
      this._tone(280, 560, 0.14, 'sine', 0.15);
    } else if (kind === 'explosion') {
      this._noise(0.32, 320, 0.4, { type: 'lowpass', saturate: true });
      this._tone(120, 32, 0.3, 'sawtooth', 0.3);
    } else if (kind === 'smoke') {
      this._noise(0.28, 900, 0.24);
      this._tone(220, 120, 0.24, 'sine', 0.14);
    } else if (kind === 'wall') {
      this._noise(0.22, 1450, 0.26);
      this._tone(190, 440, 0.24, 'triangle', 0.2);
    } else if (kind === 'recall') {
      this._tone(392, 523, 0.16, 'sine', 0.14);
      this._tone(523, 784, 0.22, 'sine', 0.15, 0.12);
    } else if (kind === 'slash') {
      this.playMelee('sword');
    } else if (kind === 'claw' || kind === 'fist' || kind === 'kirby_orb') {
      this.playMelee(kind);
    } else {
      this._tone(340, 660, 0.18, 'triangle', 0.18);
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
