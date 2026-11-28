class SoundEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.7;
    this._lastWarnAt = 0;
    this._lastHurtAt = 0;
    this._lastJungleHitAt = 0;
    this._monsterAttackBuf = null;
    this._monsterAttackLoading = false;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, Number(v) || 0));
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && !this._noiseBuf) {
      // Flat white noise buffer (shaped per-sound with filters + gain envelopes)
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * 1.0));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this._noiseBuf = buf;
    }
    if (this.ctx && !this._driveCurve) {
      // Mild soft-clipping saturator for crisp, punchy Valorant weapon transients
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
      fetch('./assets/audio/monster_attack.mp3')
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((buf) => (buf && this.ctx ? this.ctx.decodeAudioData(buf) : null))
        .then((decoded) => {
          if (decoded) this._monsterAttackBuf = decoded;
        })
        .catch(() => {});
    }
  }

  _gain(mult = 1) {
    if (!this.ctx || this.volume <= 0.01) return null;
    const g = this.ctx.createGain();
    g.gain.value = this.volume * mult;
    g.connect(this.ctx.destination);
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
    out.gain.setValueAtTime(this.volume * gainAmt, now);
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
    out.gain.setValueAtTime(this.volume * gainAmt, now);
    out.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    osc.connect(out);
    osc.start(now);
    osc.stop(now + dur + 0.015);
  }

  _chime(freq, dur = 0.26, gainAmt = 0.16, delaySec = 0) {
    // Crystalline LoL-style harmonic bell/chime (fundamental + octave + subtle 5th shimmer)
    this._tone(freq, freq * 0.998, dur, 'sine', gainAmt, delaySec);
    this._tone(freq * 2, freq * 1.995, dur * 0.65, 'triangle', gainAmt * 0.36, delaySec);
    this._tone(freq * 3, freq * 2.99, dur * 0.38, 'sine', gainAmt * 0.14, delaySec);
  }

  // ==================== VALORANT WEAPON ACOUSTICS ====================
  playShot(gunId = 'spectre') {
    this.unlock();
    const id = String(gunId || 'spectre').toLowerCase();

    if (id === 'neon_ult') {
      // Neon Overdrive: crisp high-voltage continuous electric beam crackle
      this._noise(0.06, 3600, 0.16, { type: 'bandpass', q: 2.2 });
      this._tone(680, 960, 0.055, 'sawtooth', 0.08);
      this._tone(1320, 880, 0.045, 'triangle', 0.06);
      return;
    }

    if (id === 'chamber_ult' || id === 'operator') {
      // Valorant Operator / Tour de Force: massive booming sniper crack + canyon tail + bolt cycle
      this._tone(128, 28, 0.24, 'sine', 0.44);
      this._noise(0.055, 2200, 0.42, { type: 'bandpass', q: 0.9, endFreq: 750, saturate: true });
      this._noise(0.28, 520, 0.36, { type: 'lowpass', endFreq: 160, saturate: true });
      this._noise(0.32, 3400, 0.16, { type: 'highpass', delaySec: 0.02 });
      // Crisp bolt-action pull & lock
      this._noise(0.04, 2900, 0.12, { type: 'bandpass', q: 2.8, delaySec: 0.26 });
      this._noise(0.045, 3600, 0.14, { type: 'bandpass', q: 2.5, delaySec: 0.38 });
      return;
    }

    if (id === 'vandal' || id === 'chamber_q' || id === 'sheriff') {
      // Valorant Vandal / Headhunter: iconic punchy 7.62mm crisp transient crack + metallic bolt snap
      this._tone(172, 46, 0.095, 'triangle', 0.34);
      this._tone(110, 38, 0.08, 'sine', 0.26);
      this._noise(0.032, 2600, 0.38, { type: 'highpass', saturate: true });
      this._noise(0.11, 1250, 0.34, { type: 'bandpass', q: 1.0, endFreq: 480, saturate: true });
      this._tone(3100, 1450, 0.028, 'triangle', 0.10, 0.012);
      return;
    }

    if (id === 'phantom') {
      // Valorant Phantom: iconic tight rhythmic suppressed rifle thump + silky air snap
      this._tone(198, 62, 0.072, 'sine', 0.28);
      this._noise(0.045, 2450, 0.24, { type: 'bandpass', q: 1.7, endFreq: 1350, saturate: true });
      this._noise(0.075, 4200, 0.12, { type: 'highpass' });
      this._tone(3850, 2100, 0.02, 'triangle', 0.07, 0.014);
      return;
    }

    if (id === 'bucky') {
      // Valorant Bucky: deep thunderous pump shotgun blast + mechanical pump-action chk-chk
      this._tone(142, 34, 0.17, 'sine', 0.42);
      this._noise(0.19, 620, 0.44, { type: 'lowpass', endFreq: 210, saturate: true });
      this._noise(0.09, 1550, 0.32, { type: 'bandpass', q: 0.85, saturate: true });
      // Pump rack chk-chk
      this._noise(0.045, 2400, 0.15, { type: 'bandpass', q: 2.4, delaySec: 0.26 });
      this._tone(520, 310, 0.04, 'triangle', 0.08, 0.26);
      this._noise(0.05, 3100, 0.17, { type: 'bandpass', q: 2.2, delaySec: 0.38 });
      this._tone(420, 680, 0.04, 'triangle', 0.08, 0.38);
      return;
    }

    if (id === 'judge') {
      // Valorant Judge: tight rapid auto-shotgun heavy boom + fast bolt snap
      this._tone(155, 42, 0.13, 'sine', 0.38);
      this._noise(0.14, 720, 0.38, { type: 'lowpass', endFreq: 260, saturate: true });
      this._noise(0.065, 1750, 0.28, { type: 'bandpass', q: 1.0, saturate: true });
      this._noise(0.03, 3200, 0.10, { type: 'bandpass', q: 2.6, delaySec: 0.085 });
      return;
    }

    if (id === 'odin') {
      // Valorant Odin: heavy booming autocannon LMG thud + metallic brass ping
      this._tone(148, 40, 0.11, 'triangle', 0.34);
      this._noise(0.11, 880, 0.34, { type: 'lowpass', endFreq: 320, saturate: true });
      this._noise(0.045, 2100, 0.24, { type: 'bandpass', q: 1.2, saturate: true });
      this._tone(3400, 2600, 0.025, 'sine', 0.06, 0.02);
      return;
    }

    if (id === 'ares') {
      // Valorant Ares: punchy mid-caliber LMG cyclic bark + belt clack
      this._tone(176, 54, 0.088, 'triangle', 0.28);
      this._noise(0.085, 1180, 0.29, { type: 'bandpass', q: 1.0, endFreq: 520, saturate: true });
      this._noise(0.032, 2900, 0.14, { type: 'highpass', delaySec: 0.015 });
      return;
    }

    // Default: Valorant Spectre suppressed SMG (tight rapid pneumatic snap + subtle receiver click)
    this._tone(215, 76, 0.052, 'sine', 0.22);
    this._noise(0.038, 1950, 0.21, { type: 'bandpass', q: 1.8, endFreq: 1100, saturate: true });
    this._noise(0.05, 3900, 0.10, { type: 'highpass' });
    this._tone(4100, 2400, 0.016, 'triangle', 0.055, 0.012);
  }

  // ==================== VALORANT TACTICAL RELOAD ====================
  playReload(gunId = 'spectre') {
    this.unlock();
    const id = String(gunId || 'spectre').toLowerCase();

    if (id === 'bucky') {
      // Shotgun shell clicks + crisp pump rack
      this._noise(0.03, 2800, 0.15, { type: 'bandpass', q: 2.5, delaySec: 0.05 });
      this._tone(640, 420, 0.03, 'triangle', 0.08, 0.05);
      this._noise(0.03, 3000, 0.15, { type: 'bandpass', q: 2.5, delaySec: 0.32 });
      this._tone(680, 460, 0.03, 'triangle', 0.08, 0.32);
      this._noise(0.045, 2300, 0.18, { type: 'bandpass', q: 2.2, delaySec: 0.68 });
      this._noise(0.05, 3200, 0.20, { type: 'bandpass', q: 2.2, delaySec: 0.80 });
      return;
    }

    // Standard Valorant mag-release -> mag-out -> mag-insert thud -> metallic bolt rack
    // 1. Mag latch release + mag slide out
    this._noise(0.025, 3600, 0.14, { type: 'highpass', delaySec: 0.0 });
    this._noise(0.065, 1150, 0.13, { type: 'bandpass', q: 1.6, endFreq: 680, delaySec: 0.04 });

    // 2. Fresh magazine solid thud + lock click
    const inAt = id === 'odin' || id === 'ares' ? 0.56 : 0.42;
    this._tone(148, 62, 0.065, 'sine', 0.22, inAt);
    this._noise(0.045, 580, 0.20, { type: 'lowpass', delaySec: inAt });
    this._noise(0.028, 3200, 0.16, { type: 'highpass', delaySec: inAt + 0.03 });

    // 3. Crisp metallic slide / bolt rack (chk-clack)
    const rackAt = inAt + 0.34;
    this._noise(0.048, 2500, 0.17, { type: 'bandpass', q: 2.4, endFreq: 1800, delaySec: rackAt });
    this._tone(520, 320, 0.04, 'triangle', 0.09, rackAt);
    this._noise(0.045, 3400, 0.20, { type: 'bandpass', q: 2.2, delaySec: rackAt + 0.11 });
    this._tone(440, 210, 0.045, 'triangle', 0.11, rackAt + 0.11);
  }

  // ==================== LEAGUE OF LEGENDS PINGS ====================
  playPing(type = 'default') {
    this.unlock();
    if (type === 'danger') {
      // LoL Red Danger Ping: sharp urgent descending double warning
      this._tone(1046, 740, 0.11, 'sawtooth', 0.14, 0.0);
      this._chime(880, 0.14, 0.12, 0.0);
      this._tone(987, 659, 0.13, 'sawtooth', 0.14, 0.13);
      this._chime(784, 0.18, 0.12, 0.13);
    } else if (type === 'missing') {
      // LoL Question Mark (?) Ping: iconic ascending questioning chime
      this._chime(659.25, 0.14, 0.18, 0.0);
      this._chime(880.0, 0.24, 0.20, 0.09);
      this._tone(1318.5, 1480.0, 0.16, 'sine', 0.10, 0.11);
    } else if (type === 'omw') {
      // LoL On My Way Ping: bright ascending 2-note chime
      this._chime(783.99, 0.15, 0.17, 0.0);
      this._chime(1174.66, 0.28, 0.19, 0.08);
    } else if (type === 'assist') {
      // LoL Assist Me Ping: rhythmic bright double chime
      this._chime(1046.5, 0.14, 0.18, 0.0);
      this._chime(1318.5, 0.26, 0.20, 0.10);
    } else {
      // LoL Classic Blue Alert Ping: crystalline resonant double-bell ping
      this._chime(1318.5, 0.16, 0.20, 0.0);
      this._chime(1975.5, 0.34, 0.16, 0.065);
      this._tone(659.25, 659.25, 0.18, 'sine', 0.09, 0.0);
    }
  }

  // ==================== LEAGUE OF LEGENDS TAKEDOWNS (KILL / ASSIST / MULTIKILL) ====================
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
      // Solemn low LoL "You have been slain" descending chord
      this._tone(293.66, 220.0, 0.34, 'triangle', 0.22, 0.0);
      this._tone(220.0, 146.83, 0.48, 'sawtooth', 0.14, 0.16);
      this._noise(0.22, 320, 0.18, { type: 'lowpass', delaySec: 0.0 });
      return;
    }

    if (firstBlood) {
      // Iconic dramatic LoL First Blood gong + ascending heroic horn chord
      this._tone(146.83, 73.42, 0.42, 'sine', 0.30, 0.0);
      this._noise(0.18, 650, 0.24, { type: 'bandpass', q: 1.1, delaySec: 0.0 });
      this._chime(587.33, 0.26, 0.20, 0.04);
      this._chime(880.0, 0.34, 0.22, 0.14);
      this._chime(1174.66, 0.52, 0.24, 0.25);
      return;
    }

    if (isLocalKiller) {
      // LoL Champion Kill / Multi-Kill escalating resonant chime + punch
      const mk = Math.max(1, Math.min(5, multiKill || 1));
      const baseNotes = [587.33, 659.25, 739.99, 880.0, 1046.5];
      const root = baseNotes[mk - 1];
      this._tone(165, 62, 0.16, 'sine', 0.26, 0.0);
      this._chime(root, 0.22, 0.20, 0.0);
      this._chime(root * 1.5, 0.34, 0.22, 0.10);
      if (mk >= 2 || shutdown) {
        this._chime(root * 2.0, 0.44, 0.22, 0.20);
      }
      if (mk >= 4) {
        this._chime(root * 2.5, 0.58, 0.24, 0.30);
      }
      return;
    }

    if (isLocalAssister) {
      // LoL Assist (Hạ phụ) sparkling dual-chime!
      this._chime(880.0, 0.18, 0.18, 0.0);
      this._chime(1318.5, 0.32, 0.20, 0.09);
      this._tone(440.0, 440.0, 0.22, 'triangle', 0.08, 0.0);
      return;
    }

    if (isAllyVictim) {
      // An ally has been slain — subtle low minor bell
      this._tone(329.63, 261.63, 0.26, 'triangle', 0.14, 0.0);
      this._tone(246.94, 196.0, 0.32, 'sine', 0.14, 0.14);
    } else {
      // An enemy has been slain (by teammate) — subtle crisp positive chime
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
    } else if (this.volume > 0.01) {
      try {
        const a = new Audio('./assets/audio/monster_attack.mp3');
        a.volume = Math.min(1, this.volume * 0.85);
        a.play().catch(() => {});
      } catch (_) {}
    }
  }

  playMelee(mode = 'fist') {
    this.unlock();
    if (mode === 'kirby_orb') {
      // Kirby bright bouncy pink orb pop
      this._tone(480, 980, 0.09, 'sine', 0.2);
      this._tone(980, 660, 0.07, 'triangle', 0.12, 0.04);
      return;
    }
    // Crisp "choeng choeng" metallic sword clash & ringing steel for melee champions
    this._noise(0.065, 3400, 0.24, { type: 'bandpass', q: 2.0, endFreq: 1800, saturate: true });
    this._tone(1480, 1410, 0.19, 'triangle', 0.18, 0.0);
    this._tone(2210, 2140, 0.16, 'sine', 0.14, 0.0);
    this._tone(3140, 2980, 0.13, 'sine', 0.10, 0.012);
    this._tone(4380, 4120, 0.09, 'triangle', 0.07, 0.018);
  }

  playHit(crit = false, headshot = false) {
    this.unlock();
    if (headshot) {
      // Valorant-style crisp dink headshot crunch
      this._noise(0.035, 3400, 0.22, { type: 'bandpass', q: 1.8 });
      this._tone(1680, 2280, 0.065, 'triangle', 0.24);
      this._tone(980, 1320, 0.08, 'sine', 0.14, 0.015);
    } else if (crit) {
      this._noise(0.04, 1800, 0.18, { type: 'bandpass', q: 1.4 });
      this._tone(920, 1380, 0.085, 'triangle', 0.20);
    } else {
      // Crisp subtle body hitmarker tick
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
  }

  playAbility(kind = 'generic') {
    this.unlock();
    if (kind === 'flash') {
      this._tone(1400, 380, 0.25, 'sine', 0.22);
    } else if (kind === 'heal') {
      this._tone(523, 784, 0.24, 'sine', 0.2);
    } else if (kind === 'dash' || kind === 'blink') {
      this._noise(0.14, 1600, 0.22);
      this._tone(280, 560, 0.14, 'sine', 0.15);
    } else if (kind === 'explosion') {
      this._noise(0.32, 320, 0.4, { type: 'lowpass' });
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
    // High-tech sci-fi turret laser cannon chirp + plasma pulse
    this._tone(1680, 340, 0.16, 'sawtooth', 0.16, 0.0);
    this._tone(2450, 620, 0.12, 'triangle', 0.12, 0.0);
    this._tone(140, 52, 0.10, 'sine', 0.20, 0.0);
    this._noise(0.06, 3200, 0.18, { type: 'bandpass', q: 2.0, saturate: true });
  }

  playFireballImpact() {
    this.unlock();
    // Heavy concussive bomb detonation on turret shot impact
    this._tone(118, 22, 0.34, 'sine', 0.42, 0.0);
    this._tone(165, 34, 0.28, 'sawtooth', 0.26, 0.0);
    this._noise(0.36, 340, 0.44, { type: 'lowpass', endFreq: 110, saturate: true });
    this._noise(0.14, 1450, 0.26, { type: 'bandpass', q: 1.0, delaySec: 0.01 });
  }

  playMinecraftPlace() {
    this.unlock();
    this._noise(0.05, 880, 0.26);
    this._tone(190, 95, 0.06, 'square', 0.16);
  }

  playMinecraftBreak() {
    this.unlock();
    this._noise(0.12, 1350, 0.32);
    this._tone(240, 75, 0.10, 'sawtooth', 0.18);
    this._tone(480, 210, 0.07, 'square', 0.10, 0.03);
  }

  playTntHiss() {
    this.unlock();
    this._noise(0.55, 3400, 0.28);
    this._tone(980, 1420, 0.42, 'sine', 0.06);
  }

  playTntBoom() {
    this.unlock();
    this._noise(0.52, 240, 0.55, { type: 'lowpass' });
    this._tone(110, 24, 0.48, 'sawtooth', 0.42);
    this._tone(72, 18, 0.55, 'sine', 0.38);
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
    } else {
      this._tone(392.0, 369.99, 0.24, 'sawtooth', 0.16, 0.0);
      this._tone(349.23, 311.13, 0.28, 'sawtooth', 0.16, 0.22);
      this._tone(261.63, 196.0, 0.52, 'sawtooth', 0.18, 0.46);
    }
  }
}

export const soundEngine = new SoundEngine();
