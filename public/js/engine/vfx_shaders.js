import * as THREE from 'three';

// Shared global clock uniform referenced by all animated VFX shaders.
// Updating VFX_SHARED_TIME.value once per frame animates all active VFX with zero traversal.
export const VFX_SHARED_TIME = { value: 0 };

export function updateVfxSharedTime(dt) {
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
  VFX_SHARED_TIME.value += step;
  return VFX_SHARED_TIME.value;
}

export function setVfxSharedTime(t) {
  VFX_SHARED_TIME.value = Number.isFinite(t) ? t : 0;
  return VFX_SHARED_TIME.value;
}

export function resetVfxSharedTime() {
  VFX_SHARED_TIME.value = 0;
  return 0;
}

const _sharedTexCache = new Map();
const _sharedGeoCache = new Map();

function _hash2D(ix, iy, period) {
  const wx = ((ix % period) + period) % period;
  const wy = ((iy % period) + period) % period;
  let n = (wx * 374761393 + wy * 668265263) | 0;
  n = (n ^ (n >> 13)) * 1274126177;
  n = n ^ (n >> 16);
  return (n >>> 0) / 4294967295;
}

function _valueNoisePeriodic(u, v, period) {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = _hash2D(ix, iy, period);
  const b = _hash2D(ix + 1, iy, period);
  const c = _hash2D(ix, iy + 1, period);
  const d = _hash2D(ix + 1, iy + 1, period);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function _worleyPeriodic(u, v, cells) {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let minD = 9.0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx;
      const cy = iy + dy;
      const jx = _hash2D(cx * 3 + 7, cy * 5 + 11, cells * 7);
      const jy = _hash2D(cx * 13 + 19, cy * 17 + 23, cells * 7);
      const px = cx + 0.15 + 0.7 * jx;
      const py = cy + 0.15 + 0.7 * jy;
      const ddx = px - x;
      const ddy = py - y;
      const d = Math.sqrt(ddx * ddx + ddy * ddy);
      if (d < minD) minD = d;
    }
  }
  return Math.min(1, minD);
}

function _buildSeamlessNoiseTexture(size = 128) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const nLow =
        _valueNoisePeriodic(u, v, 4) * 0.65 +
        _valueNoisePeriodic(u, v, 8) * 0.35;
      const nMid =
        _valueNoisePeriodic(u, v, 8) * 0.55 +
        _valueNoisePeriodic(u, v, 16) * 0.45;
      const nHigh =
        _valueNoisePeriodic(u, v, 16) * 0.55 +
        _valueNoisePeriodic(u, v, 32) * 0.45;
      const cell = _worleyPeriodic(u, v, 6);
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(nLow * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(nMid * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(nHigh * 255)));
      data[idx + 3] = Math.max(0, Math.min(255, Math.round(cell * 255)));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function _makeCanvasTex(size, drawFn, repeatS = false, repeatT = false) {
  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    fallback.needsUpdate = true;
    return fallback;
  }
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = repeatS ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeatT ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return tex;
}

function _createTextureByKey(key) {
  if (key === 'noise') {
    return _buildSeamlessNoiseTexture(128);
  }
  if (key === 'softGlow') {
    return _makeCanvasTex(128, (ctx, s) => {
      const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.28, 'rgba(255,245,220,0.85)');
      g.addColorStop(0.65, 'rgba(255,200,120,0.28)');
      g.addColorStop(1, 'rgba(255,160,80,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
    });
  }
  if (key === 'flame') {
    return _makeCanvasTex(256, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      for (let i = 0; i < 7; i++) {
        const cx = 64 + (i / 6) * 128;
        const h = 155 + (i % 3) * 32;
        const w = 36 + (i % 2) * 16;
        const g = ctx.createRadialGradient(cx, s - 45, 6, cx, s - h * 0.48, h * 0.6);
        g.addColorStop(0, 'rgba(255,255,220,0.98)');
        g.addColorStop(0.35, 'rgba(251,146,60,0.9)');
        g.addColorStop(0.75, 'rgba(220,38,38,0.5)');
        g.addColorStop(1, 'rgba(127,29,29,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(cx - w, s - 12);
        ctx.quadraticCurveTo(cx - w * 0.6, s - h * 0.65, cx + (i - 3) * 7, s - h);
        ctx.quadraticCurveTo(cx + w * 0.6, s - h * 0.65, cx + w, s - 12);
        ctx.closePath();
        ctx.fill();
      }
    });
  }
  if (key === 'frost') {
    return _makeCanvasTex(256, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      ctx.save();
      ctx.translate(s / 2, s / 2);
      const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 118);
      g.addColorStop(0, 'rgba(255,255,255,0.98)');
      g.addColorStop(0.4, 'rgba(103,232,249,0.75)');
      g.addColorStop(1, 'rgba(20,184,166,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 116, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(236,254,255,0.95)';
      ctx.lineWidth = 6;
      for (let k = 0; k < 6; k++) {
        ctx.save();
        ctx.rotate((k * Math.PI) / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -104);
        ctx.moveTo(0, -56);
        ctx.lineTo(-22, -78);
        ctx.moveTo(0, -56);
        ctx.lineTo(22, -78);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    });
  }
  if (key === 'smoke') {
    return _makeCanvasTex(256, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      const blobs = [
        [128, 128, 78], [92, 108, 56], [164, 114, 58], [108, 160, 56], [154, 154, 52],
      ];
      for (const [bx, by, r] of blobs) {
        const g = ctx.createRadialGradient(bx, by, 4, bx, by, r);
        g.addColorStop(0, 'rgba(255,255,255,0.72)');
        g.addColorStop(0.55, 'rgba(230,240,250,0.38)');
        g.addColorStop(1, 'rgba(200,220,240,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
  if (key === 'water' || key === 'caustic') {
    return _makeCanvasTex(256, (ctx, s) => {
      const grad = ctx.createLinearGradient(0, s, 0, 0);
      grad.addColorStop(0, 'rgba(8, 145, 178, 0.92)');
      grad.addColorStop(0.55, 'rgba(34, 211, 238, 0.78)');
      grad.addColorStop(0.88, 'rgba(165, 243, 252, 0.85)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 24; i++) {
        const y = (i / 24) * s;
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(236, 254, 255, 0.45)' : 'rgba(6, 182, 212, 0.55)';
        ctx.lineWidth = 3 + (i % 3) * 2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(80, y + 18, 176, y - 18, s, y);
        ctx.stroke();
      }
    }, true, true);
  }
  if (key === 'lightning') {
    return _makeCanvasTex(256, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(255,255,255,0.96)';
      ctx.lineWidth = 7;
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(128, 10);
      const pts = [[104, 58], [148, 102], [110, 152], [146, 198], [124, 246]];
      for (const [px, py] of pts) ctx.lineTo(px, py);
      ctx.stroke();
    });
  }
  if (key === 'runeRing') {
    return _makeCanvasTex(256, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      ctx.save();
      ctx.translate(s / 2, s / 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, 114, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.setLineDash([14, 10]);
      ctx.beginPath();
      ctx.arc(0, 0, 96, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let k = 0; k < 8; k++) {
        ctx.save();
        ctx.rotate((k * Math.PI) / 4);
        ctx.beginPath();
        ctx.moveTo(0, -96);
        ctx.lineTo(0, -118);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    });
  }
  if (key === 'magmaPool') {
    return _makeCanvasTex(256, (ctx) => {
      ctx.clearRect(0, 0, 256, 256);
      const g = ctx.createRadialGradient(128, 128, 14, 128, 128, 124);
      g.addColorStop(0, 'rgba(254,240,138,0.96)');
      g.addColorStop(0.38, 'rgba(249,115,22,0.88)');
      g.addColorStop(0.76, 'rgba(153,27,27,0.72)');
      g.addColorStop(1, 'rgba(30,10,10,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(128, 128, 124, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,251,215,0.85)';
      ctx.lineWidth = 3;
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(128, 128);
        ctx.lineTo(128 + Math.cos(a + 0.15) * 58, 128 + Math.sin(a + 0.15) * 58);
        ctx.lineTo(128 + Math.cos(a - 0.12) * 106, 128 + Math.sin(a - 0.12) * 106);
        ctx.stroke();
      }
    });
  }
  if (key === 'nightmarePool') {
    return _makeCanvasTex(256, (ctx) => {
      ctx.clearRect(0, 0, 256, 256);
      const g = ctx.createRadialGradient(128, 128, 14, 128, 128, 124);
      g.addColorStop(0, 'rgba(248,113,113,0.96)');
      g.addColorStop(0.36, 'rgba(168,85,247,0.90)');
      g.addColorStop(0.74, 'rgba(185,28,28,0.78)');
      g.addColorStop(1, 'rgba(30,10,36,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(128, 128, 124, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(244,114,182,0.88)';
      ctx.lineWidth = 3;
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(128, 128);
        ctx.lineTo(128 + Math.cos(a + 0.15) * 58, 128 + Math.sin(a + 0.15) * 58);
        ctx.lineTo(128 + Math.cos(a - 0.12) * 106, 128 + Math.sin(a - 0.12) * 106);
        ctx.stroke();
      }
    });
  }
  if (key === 'acidPool') {
    return _makeCanvasTex(256, (ctx) => {
      ctx.clearRect(0, 0, 256, 256);
      const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
      g.addColorStop(0, 'rgba(217,249,157,0.95)');
      g.addColorStop(0.48, 'rgba(74,222,128,0.84)');
      g.addColorStop(0.82, 'rgba(21,128,61,0.62)');
      g.addColorStop(1, 'rgba(5,46,22,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(128, 128, 122, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 16; i++) {
        const a = i * 2.1;
        const r = 22 + ((i * 19) % 78);
        ctx.fillStyle = 'rgba(236,252,203,0.75)';
        ctx.beginPath();
        ctx.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 4 + (i % 5) * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
  if (key === 'iceFloor') {
    return _makeCanvasTex(256, (ctx) => {
      ctx.clearRect(0, 0, 256, 256);
      const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 122);
      g.addColorStop(0, 'rgba(224,242,254,0.92)');
      g.addColorStop(0.55, 'rgba(94,234,212,0.76)');
      g.addColorStop(0.86, 'rgba(13,148,136,0.45)');
      g.addColorStop(1, 'rgba(13,148,136,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(128, 128, 122, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(240,253,250,0.88)';
      ctx.lineWidth = 2.5;
      for (let ring = 38; ring <= 102; ring += 32) {
        ctx.beginPath();
        for (let k = 0; k <= 6; k++) {
          const a = (k * Math.PI) / 3;
          const px = 128 + Math.cos(a) * ring;
          const py = 128 + Math.sin(a) * ring;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    });
  }
  if (key === 'hexGrid') {
    return _makeCanvasTex(256, (ctx, s) => {
      ctx.fillStyle = 'rgba(15, 10, 35, 0.85)';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.85)';
      ctx.lineWidth = 2;
      const r = 24;
      const dx = r * 1.5;
      const dy = r * Math.sqrt(3);
      for (let row = -1; row < 10; row++) {
        for (let col = -1; col < 10; col++) {
          const cx = col * dx;
          const cy = row * dy + (col % 2 === 0 ? 0 : dy * 0.5);
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k * Math.PI) / 3;
            const px = cx + Math.cos(a) * (r - 1.5);
            const py = cy + Math.sin(a) * (r - 1.5);
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        }
      }
    }, true, true);
  }
  if (key === 'starfield') {
    return _makeCanvasTex(256, (ctx, s) => {
      const g = ctx.createLinearGradient(0, 0, s, s);
      g.addColorStop(0, '#1e093b');
      g.addColorStop(0.5, '#3b0764');
      g.addColorStop(1, '#0f0728');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 64; i++) {
        const sx = _hash2D(i, 1, 997) * s;
        const sy = _hash2D(i, 7, 997) * s;
        const rad = 0.8 + _hash2D(i, 13, 997) * 2.2;
        ctx.fillStyle = i % 5 === 0 ? 'rgba(253, 224, 71, 0.92)' : 'rgba(243, 232, 255, 0.85)';
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }, true, true);
  }
  if (key === 'sonic') {
    return _makeCanvasTex(256, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      for (let i = 0; i < 16; i++) {
        const x = i * 16 + 3;
        const h = 48 + Math.abs(Math.sin(i * 0.9)) * 168;
        const g = ctx.createLinearGradient(x, s - h, x, s);
        g.addColorStop(0, 'rgba(74, 222, 128, 0.95)');
        g.addColorStop(0.55, 'rgba(34, 211, 238, 0.88)');
        g.addColorStop(1, 'rgba(8, 145, 178, 0.35)');
        ctx.fillStyle = g;
        ctx.fillRect(x, (s - h) * 0.5, 10, h);
      }
    }, true, true);
  }
  if (key === 'nightmare') {
    return _makeCanvasTex(256, (ctx, s) => {
      ctx.fillStyle = 'rgba(10, 8, 22, 0.94)';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 10; i++) {
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(168, 85, 247, 0.55)' : 'rgba(239, 68, 68, 0.45)';
        ctx.lineWidth = 4 + (i % 3) * 3;
        ctx.beginPath();
        ctx.moveTo(0, (i / 10) * s);
        ctx.bezierCurveTo(s * 0.3, (i / 10) * s - 28, s * 0.7, (i / 10) * s + 28, s, (i / 10) * s);
        ctx.stroke();
      }
    }, true, true);
  }
  if (key === 'goldGeo') {
    return _makeCanvasTex(256, (ctx, s) => {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.lineWidth = 2.5;
      const step = 32;
      for (let y = 0; y <= s; y += step) {
        for (let x = 0; x <= s; x += step) {
          ctx.beginPath();
          ctx.moveTo(x, y - step * 0.5);
          ctx.lineTo(x + step * 0.5, y);
          ctx.lineTo(x, y + step * 0.5);
          ctx.lineTo(x - step * 0.5, y);
          ctx.closePath();
          ctx.stroke();
        }
      }
    }, true, true);
  }
  return getSharedTexture('noise');
}

export function getSharedTexture(key) {
  if (_sharedTexCache.has(key)) return _sharedTexCache.get(key);
  const tex = _createTextureByKey(key);
  _sharedTexCache.set(key, tex);
  return tex;
}

export function getSharedVfxTextures() {
  return {
    noise: getSharedTexture('noise'),
    softGlow: getSharedTexture('softGlow'),
    flame: getSharedTexture('flame'),
    frost: getSharedTexture('frost'),
    smoke: getSharedTexture('smoke'),
    water: getSharedTexture('water'),
    caustic: getSharedTexture('caustic'),
    lightning: getSharedTexture('lightning'),
    runeRing: getSharedTexture('runeRing'),
    magmaPool: getSharedTexture('magmaPool'),
    nightmarePool: getSharedTexture('nightmarePool'),
    acidPool: getSharedTexture('acidPool'),
    iceFloor: getSharedTexture('iceFloor'),
    hexGrid: getSharedTexture('hexGrid'),
    starfield: getSharedTexture('starfield'),
    sonic: getSharedTexture('sonic'),
    nightmare: getSharedTexture('nightmare'),
    goldGeo: getSharedTexture('goldGeo'),
  };
}

export function getSharedAgentWallTexture(agentId, element, color) {
  const id = agentId || element || 'default';
  const key = `agent_wall_${id}_${color || 0}`;
  if (_sharedTexCache.has(key)) return _sharedTexCache.get(key);
  let tex;
  if (id === 'phoenix' || element === 'fire') tex = getSharedTexture('flame');
  else if (id === 'harbor' || element === 'water') tex = getSharedTexture('water');
  else if (id === 'iso' || id === 'iso_arena') tex = getSharedTexture('hexGrid');
  else if (id === 'astra') tex = getSharedTexture('starfield');
  else if (id === 'neon') tex = getSharedTexture('lightning');
  else if (id === 'sage' || element === 'ice') tex = getSharedTexture('frost');
  else tex = getSharedTexture('noise');
  _sharedTexCache.set(key, tex);
  return tex;
}

export function getSharedAgentSmokeTexture(agentId, color) {
  const key = `agent_smoke_${agentId || color || 'default'}`;
  if (_sharedTexCache.has(key)) return _sharedTexCache.get(key);
  const tex = _makeCanvasTex(256, (ctx, S) => {
    if (agentId === 'astra') {
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#3b0764');
      g.addColorStop(0.5, '#6b21a8');
      g.addColorStop(1, '#581c87');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 6; i++) {
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(216,180,254,0.45)' : 'rgba(168,85,247,0.55)';
        ctx.lineWidth = 14 + (i % 3) * 8;
        ctx.beginPath();
        ctx.moveTo(0, 32 + i * 36);
        ctx.bezierCurveTo(85, i * 38, 170, 68 + i * 34, S, 32 + i * 36);
        ctx.stroke();
      }
    } else if (agentId === 'viper') {
      const g = ctx.createRadialGradient(S * 0.5, S * 0.5, 10, S * 0.5, S * 0.5, S * 0.62);
      g.addColorStop(0, '#d9f99d');
      g.addColorStop(0.38, '#84cc16');
      g.addColorStop(0.75, '#16a34a');
      g.addColorStop(1, '#14532d');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    } else if (agentId === 'omen') {
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#09091a');
      g.addColorStop(0.45, '#17153b');
      g.addColorStop(1, '#0c0a24');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    } else if (agentId === 'miks') {
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#083344');
      g.addColorStop(0.5, '#0891b2');
      g.addColorStop(1, '#164e63');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 8; i++) {
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(74,222,128,0.68)' : 'rgba(34,211,238,0.72)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        for (let x = 0; x <= S; x += 8) {
          const y = 24 + i * 28 + Math.sin(x * 0.08 + i) * 10;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (agentId === 'clove') {
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#a5b4fc');
      g.addColorStop(0.5, '#c084fc');
      g.addColorStop(1, '#f472b6');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    } else if (agentId === 'jett') {
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#cbd5e1');
      g.addColorStop(0.55, '#94b8cf');
      g.addColorStop(1, '#7ea5be');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    } else if (agentId === 'harbor') {
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#134e4a');
      g.addColorStop(0.5, '#0f766e');
      g.addColorStop(1, '#083344');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    } else if (agentId === 'brimstone') {
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#d6a56e');
      g.addColorStop(0.45, '#925b2d');
      g.addColorStop(1, '#5c3317');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    } else {
      ctx.fillStyle = `#${new THREE.Color(color || 0x38bdf8).getHexString()}`;
      ctx.fillRect(0, 0, S, S);
    }
  }, true, true);
  _sharedTexCache.set(key, tex);
  return tex;
}

export function getSharedGeometry(key, factory) {
  if (_sharedGeoCache.has(key)) return _sharedGeoCache.get(key);
  const geo = factory();
  _sharedGeoCache.set(key, geo);
  return geo;
}

export function getSharedSubdivPlane(segX = 24, segY = 8) {
  const key = `plane_${segX}_${segY}`;
  return getSharedGeometry(key, () => new THREE.PlaneGeometry(1, 1, segX, segY));
}

export function getSharedVfxGeometries() {
  return {
    unitPlane: getSharedGeometry('unitPlane', () => new THREE.PlaneGeometry(1, 1)),
    plane18x6: getSharedSubdivPlane(18, 6),
    plane24x8: getSharedSubdivPlane(24, 8),
    plane28x8: getSharedSubdivPlane(28, 8),
    plane32x10: getSharedSubdivPlane(32, 10),
    unitRing: getSharedGeometry('unitRing', () => new THREE.RingGeometry(0.82, 1.0, 44)),
    unitRingThin: getSharedGeometry('unitRingThin', () => new THREE.RingGeometry(0.93, 1.0, 48)),
    unitDisc: getSharedGeometry('unitDisc', () => new THREE.CircleGeometry(1.0, 44)),
    unitBox: getSharedGeometry('unitBox', () => new THREE.BoxGeometry(1, 1, 1)),
    unitCylinder: getSharedGeometry('unitCylinder', () => new THREE.CylinderGeometry(1, 1, 1, 14)),
    unitCylinderOpen: getSharedGeometry('unitCylinderOpen', () => new THREE.CylinderGeometry(1, 1, 1, 20, 1, true)),
    unitHexPrism: getSharedGeometry('unitHexPrism', () => new THREE.CylinderGeometry(0.76, 1.0, 1, 6)),
    unitHexBevel: getSharedGeometry('unitHexBevel', () => new THREE.CylinderGeometry(0.32, 0.78, 1, 6)),
    unitOctahedron: getSharedGeometry('unitOctahedron', () => new THREE.OctahedronGeometry(1, 0)),
    unitCone: getSharedGeometry('unitCone', () => new THREE.ConeGeometry(1, 1, 8)),
    unitSphere: getSharedGeometry('unitSphere', () => new THREE.SphereGeometry(1, 14, 10)),
    unitDome: getSharedGeometry('unitDome', () => new THREE.SphereGeometry(1, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5)),
    unitTorus: getSharedGeometry('unitTorus', () => new THREE.TorusGeometry(1, 0.08, 8, 28)),
  };
}

export function markSharedGeometry(obj) {
  if (!obj) return obj;
  if (obj.isObject3D && typeof obj.traverse === 'function') {
    obj.traverse((n) => {
      if (n.geometry) n.userData.sharedGeometry = true;
    });
  } else if (obj.userData) {
    obj.userData.sharedGeometry = true;
  }
  return obj;
}

export function markSharedMaterial(obj) {
  if (!obj) return obj;
  if (obj.isObject3D && typeof obj.traverse === 'function') {
    obj.traverse((n) => {
      if (n.material) n.userData.sharedMaterial = true;
    });
  } else if (obj.userData) {
    obj.userData.sharedMaterial = true;
  }
  return obj;
}

export function markPreserveShared(obj) {
  if (!obj) return obj;
  obj.userData = obj.userData || {};
  obj.userData.preserveSharedAssets = true;
  return obj;
}

export function disposeVfxObject(scene, obj) {
  if (!obj) return;
  if (scene && typeof scene.remove === 'function') {
    scene.remove(obj);
  }
  const disposeRec = (node) => {
    if (!node || node.userData?.preserveSharedAssets) return;
    if (node.geometry && !node.userData?.sharedGeometry && typeof node.geometry.dispose === 'function') {
      node.geometry.dispose();
    }
    if (node.material && !node.userData?.sharedMaterial) {
      if (Array.isArray(node.material)) {
        for (let i = 0; i < node.material.length; i++) {
          if (node.material[i] && typeof node.material[i].dispose === 'function') {
            node.material[i].dispose();
          }
        }
      } else if (typeof node.material.dispose === 'function') {
        node.material.dispose();
      }
    }
    if (node.children && node.children.length) {
      for (let i = 0; i < node.children.length; i++) {
        disposeRec(node.children[i]);
      }
    }
  };
  disposeRec(obj);
}

const SHADER_VERTEX_PRELUDE = `
varying vec2 vVfxUv;
varying vec3 vVfxWorldPos;
uniform float uTime;
uniform vec4 uParams;
uniform vec4 uExtra;
uniform vec2 uWallSize;
`;

const SHADER_FRAGMENT_PRELUDE = `
varying vec2 vVfxUv;
varying vec3 vVfxWorldPos;
uniform float uTime;
uniform sampler2D uNoiseTex;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
uniform vec4 uParams;
uniform vec4 uExtra;
uniform vec2 uWallSize;
`;

const SHADER_DEFS = {
  sage_crystal: {
    standard: true,
    vertexWave: '',
    fragment: `
      float hp = clamp(uExtra.x, 0.0, 1.0);
      float dmg = 1.0 - hp;
      vec2 worldTile = vec2(vVfxUv.x * max(1.0, uWallSize.x * 0.25), vVfxUv.y * max(1.0, uWallSize.y * 0.35));
      vec4 n1 = texture2D(uNoiseTex, worldTile + vec2(0.0, -uTime * 0.08));
      vec4 n2 = texture2D(uNoiseTex, worldTile * 1.9 + vec2(uTime * 0.04, -uTime * 0.14));
      float shimmer = smoothstep(0.35, 0.92, n1.g * 0.55 + n2.b * 0.45);
      float edgeV = smoothstep(0.0, 0.12, vVfxUv.y) * smoothstep(1.0, 0.85, vVfxUv.y);
      float cellCrack = smoothstep(0.18 + dmg * 0.32, 0.03, n1.a);
      float vein = smoothstep(0.62, 0.95, n2.r) * (0.4 + 0.6 * edgeV);
      vec3 baseCol = mix(uColorB, uColorA, 0.42 + 0.45 * shimmer + 0.25 * vein);
      baseCol = mix(baseCol, uColorC, shimmer * 0.38);
      vec3 crackCol = mix(vec3(0.06, 0.14, 0.18), vec3(0.75, 0.98, 1.0), 0.35 + 0.35 * sin(uTime * 6.0));
      baseCol = mix(baseCol, crackCol, dmg * cellCrack * 0.85);
      baseCol *= mix(0.68, 1.05, hp);
      float alpha = clamp(0.84 + shimmer * 0.12 - dmg * cellCrack * 0.18, 0.45, 0.98);
      vec3 vfxEmissive = uColorA * (0.28 + 0.36 * shimmer + 0.28 * vein) * mix(0.4, 1.0, hp) + uColorC * (dmg * cellCrack * 0.42);
      diffuseColor.rgb = baseCol;
      diffuseColor.a *= alpha;
    `,
    emissive: `
      totalEmissiveRadiance += vfxEmissive;
    `,
  },

  phoenix_blaze: {
    standard: false,
    vertexWave: `
      float wAmp = (0.06 + 0.20 * uv.y) * uParams.w;
      float wave = sin(uv.x * max(4.0, uWallSize.x * 0.72) - uTime * 3.6 + uExtra.y) * wAmp;
      wave += cos(uv.x * max(6.0, uWallSize.x * 1.35) + uTime * 4.8 - uv.y * 2.5) * wAmp * 0.42;
      transformed.z += wave;
    `,
    fragment: `
      float sx = max(1.0, uWallSize.x * 0.22);
      vec2 uv1 = vec2(vVfxUv.x * sx, vVfxUv.y * 0.95 - uTime * 1.15 + uExtra.y * 0.1);
      vec2 uv2 = vec2(vVfxUv.x * sx * 1.7 + 0.31, vVfxUv.y * 1.5 - uTime * 1.85);
      vec4 n1 = texture2D(uNoiseTex, uv1);
      vec4 n2 = texture2D(uNoiseTex, uv2);
      float fbm = n1.r * 0.55 + n2.g * 0.3 + n2.b * 0.15;
      float tongues = vVfxUv.y - (fbm * 0.34 + 0.08 * sin(vVfxUv.x * sx * 3.14 + uTime * 5.0));
      float topMask = smoothstep(0.88, 0.48, tongues);
      float botFade = smoothstep(0.0, 0.08, vVfxUv.y);
      float coreHeat = smoothstep(0.58, 0.04, vVfxUv.y + fbm * 0.18);
      vec3 col = mix(uColorC, uColorB, smoothstep(0.18, 0.72, fbm + (1.0 - vVfxUv.y) * 0.45));
      col = mix(col, uColorA, coreHeat * 0.92);
      float alpha = clamp(topMask * botFade * (0.68 + 0.42 * fbm), 0.0, 0.98);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  viper_screen: {
    standard: false,
    vertexWave: `
      float vAmp = (0.08 + 0.18 * uv.y) * uParams.w;
      float vWave = sin(uv.x * max(3.0, uWallSize.x * 0.42) + uTime * 2.1 + uExtra.y) * vAmp;
      vWave += sin(uv.y * 4.5 - uTime * 3.0 + uv.x * 8.0) * vAmp * 0.35;
      transformed.z += vWave;
    `,
    fragment: `
      float sx = max(1.0, uWallSize.x * 0.18);
      vec2 uvA = vec2(vVfxUv.x * sx + uTime * 0.08, vVfxUv.y * 0.9 - uTime * 0.65 + uExtra.y * 0.13);
      vec2 uvB = vec2(vVfxUv.x * sx * 1.8 - uTime * 0.12, vVfxUv.y * 1.4 - uTime * 1.05);
      vec4 nA = texture2D(uNoiseTex, uvA);
      vec4 nB = texture2D(uNoiseTex, uvB);
      float plume = nA.r * 0.52 + nB.g * 0.33 + nB.b * 0.15;
      float edgeTop = smoothstep(0.96, 0.62, vVfxUv.y + (plume - 0.5) * 0.28);
      float ventCols = pow(0.5 + 0.5 * cos(vVfxUv.x * max(6.0, uWallSize.x * 0.9)), 3.0) * smoothstep(0.45, 0.0, vVfxUv.y);
      vec3 col = mix(uColorC, uColorB, smoothstep(0.25, 0.78, plume));
      col = mix(col, uColorA, clamp(ventCols * 0.85 + smoothstep(0.32, 0.02, vVfxUv.y) * 0.55, 0.0, 1.0));
      float alpha = clamp(edgeTop * (0.58 + 0.44 * plume), 0.0, 0.94);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  harbor_tide: {
    standard: false,
    vertexWave: `
      float hAmp = (0.10 + 0.18 * sin(uv.y * 3.14159)) * uParams.w;
      float w1 = sin(uv.x * max(4.0, uWallSize.x * 0.55) - uTime * 2.8 + uExtra.y) * hAmp;
      float w2 = cos(uv.y * 5.2 - uTime * 2.4 + uv.x * 4.0) * hAmp * 0.42;
      transformed.z += w1 + w2;
    `,
    fragment: `
      float sx = max(1.0, uWallSize.x * 0.20);
      vec2 uvW = vec2(vVfxUv.x * sx - uTime * 0.32, vVfxUv.y * 1.1 - uTime * 0.45 + uExtra.y * 0.07);
      vec2 uvC = vec2(vVfxUv.x * sx * 1.6 + uTime * 0.22, vVfxUv.y * 1.8 - uTime * 0.72);
      vec4 nW = texture2D(uNoiseTex, uvW);
      vec4 nC = texture2D(uNoiseTex, uvC);
      float caustic = smoothstep(0.55, 0.12, nC.a) * 0.65 + smoothstep(0.55, 0.88, nW.g) * 0.45;
      float crestLine = 0.84 + 0.07 * sin(vVfxUv.x * sx * 4.2 - uTime * 4.2) + (nW.b - 0.5) * 0.08;
      float topFade = smoothstep(crestLine + 0.14, crestLine - 0.03, vVfxUv.y);
      float foamCrest = smoothstep(crestLine - 0.11, crestLine, vVfxUv.y) * topFade;
      float goldSwirl = smoothstep(0.76, 0.94, sin(vVfxUv.x * sx * 2.2 + nW.r * 5.0 - uTime * 1.6)) * smoothstep(0.15, 0.45, vVfxUv.y) * smoothstep(0.88, 0.5, vVfxUv.y);
      vec3 col = mix(uColorB, uColorA, clamp(caustic * 0.72 + vVfxUv.y * 0.25, 0.0, 1.0));
      col = mix(col, vec3(0.98, 0.78, 0.22), goldSwirl * 0.78);
      col = mix(col, uColorC, clamp(foamCrest * 0.95 + caustic * 0.22, 0.0, 1.0));
      float alpha = clamp(topFade * (0.72 + 0.24 * caustic + 0.25 * foamCrest), 0.0, 0.96);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  neon_lane: {
    standard: false,
    vertexWave: `
      float nWave = sin(uv.x * max(8.0, uWallSize.x * 1.4) - uTime * 9.0 + uExtra.y) * 0.045 * uParams.w;
      transformed.z += nWave;
    `,
    fragment: `
      float sx = max(1.0, uWallSize.x * 0.28);
      vec4 n1 = texture2D(uNoiseTex, vec2(vVfxUv.x * sx - uTime * 1.2, vVfxUv.y * 0.8 - uTime * 1.9));
      vec4 n2 = texture2D(uNoiseTex, vec2(vVfxUv.x * sx * 2.2 + uTime * 0.8, vVfxUv.y * 2.0 - uTime * 2.6));
      float jitter = (n1.g - 0.5) * 0.25 + (n2.b - 0.5) * 0.14;
      float arcGrid = abs(sin((vVfxUv.x * sx * 2.5 + jitter) * 3.14159));
      float bolt = smoothstep(0.14, 0.015, arcGrid);
      float surge = smoothstep(0.65, 1.0, sin(vVfxUv.x * 4.5 - uTime * 7.5 + uExtra.y));
      float baseRail = smoothstep(0.22, 0.0, vVfxUv.y);
      float topFade = smoothstep(1.0, 0.74, vVfxUv.y);
      vec3 col = mix(uColorB, uColorA, 0.45 + 0.4 * n1.r + 0.35 * surge);
      col = mix(col, uColorC, clamp(bolt * 0.85 + baseRail * 0.72, 0.0, 1.0));
      float alpha = clamp(topFade * (0.42 + bolt * 0.48 + baseRail * 0.35 + surge * 0.16), 0.0, 0.96);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  iso_prism: {
    standard: false,
    vertexWave: `
      float hover = sin(uTime * 3.0 + uExtra.y) * 0.03 * uParams.w;
      transformed.y += hover;
    `,
    fragment: `
      vec2 p = vec2(vVfxUv.x * max(2.0, uWallSize.x * 0.65), vVfxUv.y * max(2.0, uWallSize.y * 0.65));
      vec2 r = vec2(1.0, 1.7320508);
      vec2 h = r * 0.5;
      vec2 a = mod(p, r) - h;
      vec2 b = mod(p - h, r) - h;
      vec2 gv = dot(a, a) < dot(b, b) ? a : b;
      float hexDist = max(abs(gv.x), dot(abs(gv), normalize(r)));
      float hexLine = smoothstep(0.42, 0.485, hexDist);
      float scan = 0.72 + 0.28 * sin(vVfxUv.y * 28.0 - uTime * 5.2);
      float sweep = smoothstep(0.18, 0.0, abs(fract(vVfxUv.x * 0.6 - uTime * 0.55) - 0.5));
      float edgeFresnel = smoothstep(0.14, 0.0, min(vVfxUv.x, 1.0 - vVfxUv.x)) + smoothstep(0.12, 0.0, min(vVfxUv.y, 1.0 - vVfxUv.y));
      vec3 col = mix(uColorB, uColorA, 0.38 * scan + 0.45 * hexLine);
      col = mix(col, uColorC, clamp(hexLine * (0.55 + 0.45 * sweep) + edgeFresnel * 0.7, 0.0, 1.0));
      float alpha = clamp(0.46 + hexLine * 0.42 + edgeFresnel * 0.36 + sweep * 0.18, 0.0, 0.96);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  iso_arena_shell: {
    standard: false,
    vertexWave: '',
    fragment: `
      vec2 p = vec2(vVfxUv.x * max(2.0, uWallSize.x * 0.62), vVfxUv.y * max(2.0, uWallSize.y * 0.62));
      vec2 r = vec2(1.0, 1.7320508);
      vec2 h = r * 0.5;
      vec2 a = mod(p, r) - h;
      vec2 b = mod(p - h, r) - h;
      vec2 gv = dot(a, a) < dot(b, b) ? a : b;
      float hexDist = max(abs(gv.x), dot(abs(gv), normalize(r)));
      float hexLine = smoothstep(0.41, 0.485, hexDist);
      float scan = 0.7 + 0.3 * sin(vVfxUv.y * 24.0 - uTime * 4.5);
      float edge = smoothstep(0.12, 0.0, min(vVfxUv.x, 1.0 - vVfxUv.x)) + smoothstep(0.1, 0.0, min(vVfxUv.y, 1.0 - vVfxUv.y));
      vec3 col = mix(uColorB, uColorA, hexLine * 0.75 + 0.25 * scan);
      col = mix(col, uColorC, clamp(edge * 0.8 + hexLine * 0.35, 0.0, 1.0));
      float alpha = clamp(0.28 + hexLine * 0.58 + edge * 0.4, 0.0, 0.94);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  astra_divide: {
    standard: false,
    vertexWave: `
      float aWave = sin(uv.x * 6.0 - uTime * 1.1 + uExtra.y) * 0.14 * uParams.w;
      transformed.z += aWave;
    `,
    fragment: `
      float sx = max(2.0, uWallSize.x * 0.12);
      vec2 uv1 = vec2(vVfxUv.x * sx - uTime * 0.06, vVfxUv.y * 1.1 + uTime * 0.04);
      vec2 uv2 = vec2(vVfxUv.x * sx * 1.9 + uTime * 0.04, vVfxUv.y * 1.8 - uTime * 0.07);
      vec4 n1 = texture2D(uNoiseTex, uv1);
      vec4 n2 = texture2D(uNoiseTex, uv2);
      float neb = n1.r * 0.6 + n2.g * 0.4;
      float stars = pow(smoothstep(0.76, 0.98, n2.b), 2.5) * (0.55 + 0.45 * sin(uTime * 4.5 + n1.r * 18.0));
      float arc = smoothstep(0.08, 0.0, abs(vVfxUv.y - (0.52 + 0.18 * sin(vVfxUv.x * sx * 1.4 + uTime * 0.7))));
      float goldRim = smoothstep(0.06, 0.0, 1.0 - vVfxUv.y) + smoothstep(0.05, 0.0, vVfxUv.y);
      vec3 col = mix(uColorB, uColorA, smoothstep(0.28, 0.82, neb));
      col += uColorC * (stars * 1.1 + arc * 0.45 + goldRim * 0.55);
      float alpha = clamp(0.76 + neb * 0.18 + arc * 0.12, 0.0, 0.96);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  deadlock_mesh: {
    standard: false,
    vertexWave: `
      float dWave = sin(uv.x * 7.0 + uTime * 3.6 + uExtra.y) * sin(uv.y * 3.14159) * 0.07 * uParams.w;
      transformed.z += dWave;
    `,
    fragment: `
      vec2 tile = vec2(vVfxUv.x * max(2.0, uWallSize.x * 0.75), vVfxUv.y * max(2.0, uWallSize.y * 0.75));
      float d1 = abs(fract(tile.x + tile.y) - 0.5);
      float d2 = abs(fract(tile.x - tile.y) - 0.5);
      float lattice = smoothstep(0.08, 0.015, min(d1, d2));
      float diagPulse = smoothstep(0.18, 0.0, abs(fract(vVfxUv.x * 2.0 + vVfxUv.y - uTime * 0.95) - 0.5));
      float diagPulse2 = smoothstep(0.18, 0.0, abs(fract(vVfxUv.x * 2.0 - vVfxUv.y + uTime * 0.85) - 0.5));
      float pulse = max(diagPulse, diagPulse2);
      vec3 col = mix(uColorB, uColorA, lattice * 0.82 + pulse * 0.28);
      col = mix(col, uColorC, lattice * pulse * 0.85);
      float alpha = clamp(0.20 + lattice * 0.56 + pulse * 0.22, 0.0, 0.94);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  mist_ribbon: {
    standard: false,
    vertexWave: '',
    fragment: `
      float sx = max(1.0, uWallSize.x * 0.25);
      vec4 n1 = texture2D(uNoiseTex, vec2(vVfxUv.x * sx - uTime * 0.28, vVfxUv.y * 1.2 + uTime * 0.12));
      vec4 n2 = texture2D(uNoiseTex, vec2(vVfxUv.x * sx * 1.6 + uTime * 0.18, vVfxUv.y * 1.6 - uTime * 0.16));
      float cloud = n1.r * 0.55 + n2.g * 0.45;
      float edgeY = sin(vVfxUv.y * 3.14159);
      float edgeX = smoothstep(0.0, 0.08, vVfxUv.x) * smoothstep(1.0, 0.92, vVfxUv.x);
      vec3 col = mix(uColorB, uColorA, cloud);
      float alpha = clamp(edgeY * edgeX * (0.35 + 0.65 * cloud), 0.0, 0.9);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  smoke_swirl: {
    standard: false,
    vertexWave: '',
    fragment: `
      float mode = uExtra.z;
      vec2 uv1 = vec2(vVfxUv.x * 2.0 - uTime * 0.16, vVfxUv.y * 1.5 + uTime * 0.08);
      vec2 uv2 = vec2(vVfxUv.x * 3.2 + uTime * 0.11, vVfxUv.y * 2.4 - uTime * 0.14);
      vec4 n1 = texture2D(uNoiseTex, uv1);
      vec4 n2 = texture2D(uNoiseTex, uv2);
      float swirl = n1.r * 0.55 + n2.g * 0.45;
      float bands = 0.5 + 0.5 * sin(vVfxUv.y * 16.0 + n1.r * 5.0 - uTime * 2.2);
      vec3 col = mix(uColorB, uColorA, smoothstep(0.25, 0.82, swirl * 0.7 + bands * 0.3));
      if (mode > 1.5 && mode < 2.5) {
        float eq = 0.5 + 0.5 * sin(vVfxUv.x * 28.0 + uTime * 5.0);
        col = mix(col, uColorC, smoothstep(0.65, 0.95, eq * bands) * 0.85);
      } else if (mode >= 2.5) {
        float stars = pow(smoothstep(0.78, 0.98, n2.b), 2.2);
        col += uColorC * stars;
      } else if (mode > 0.5) {
        float caustic = smoothstep(0.5, 0.12, n2.a);
        col = mix(col, uColorC, caustic * 0.55);
      }
      float alpha = clamp(0.68 + 0.28 * swirl, 0.0, 0.96);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  zone_ground: {
    standard: false,
    vertexWave: '',
    fragment: `
      vec2 c = vVfxUv - vec2(0.5);
      float r = length(c) * 2.0;
      float radialMask = smoothstep(1.0, 0.86, r);
      float ang = atan(c.y, c.x);
      vec4 n1 = texture2D(uNoiseTex, vec2(r * 1.4 - uTime * 0.35, ang * 0.3183 + uTime * 0.12));
      vec4 n2 = texture2D(uNoiseTex, vVfxUv * 2.5 + vec2(uTime * 0.14, -uTime * 0.18));
      float rim = smoothstep(0.84, 0.95, r) * smoothstep(1.0, 0.95, r);
      float pat = n1.r * 0.55 + n2.g * 0.45;
      vec3 col = mix(uColorB, uColorA, smoothstep(0.2, 0.85, pat));
      col = mix(col, uColorC, rim * 0.85);
      float alpha = clamp(radialMask * (0.45 + 0.42 * pat + rim * 0.45), 0.0, 0.95);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  beam_flow: {
    standard: false,
    vertexWave: '',
    fragment: `
      vec4 n1 = texture2D(uNoiseTex, vec2(vVfxUv.x * 2.2 - uTime * 2.4, vVfxUv.y * 1.4));
      float core = smoothstep(0.5, 0.06, abs(vVfxUv.y - 0.5));
      float streak = smoothstep(0.35, 0.88, n1.g);
      vec3 col = mix(uColorB, uColorA, streak * 0.65 + core * 0.45);
      col = mix(col, uColorC, pow(core, 2.2) * 0.8);
      float alpha = clamp((0.35 + 0.65 * streak) * smoothstep(0.0, 0.18, sin(vVfxUv.y * 3.14159)), 0.0, 0.96);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  sonic_wave: {
    standard: false,
    vertexWave: `
      float sWave = sin(uv.x * 18.0 - uTime * 11.0 + uExtra.y) * 0.08 * uParams.w;
      transformed.z += sWave;
    `,
    fragment: `
      float bars = abs(sin(vVfxUv.x * 26.0 + uTime * 6.0));
      float eqH = 0.35 + 0.55 * bars;
      float mask = smoothstep(eqH + 0.12, eqH - 0.15, vVfxUv.y);
      float crest = smoothstep(0.08, 0.0, abs(vVfxUv.y - eqH * 0.78));
      vec3 col = mix(uColorB, uColorA, vVfxUv.y * 0.7 + 0.3 * bars);
      col = mix(col, uColorC, crest * 0.9);
      float alpha = clamp(mask * (0.55 + 0.4 * bars), 0.0, 0.96);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  shadow_wraith: {
    standard: false,
    vertexWave: `
      float sw = sin(uv.x * 10.0 - uTime * 6.0 + uExtra.y) * 0.11 * uParams.w;
      transformed.z += sw;
    `,
    fragment: `
      vec4 n1 = texture2D(uNoiseTex, vec2(vVfxUv.x * 2.0 - uTime * 1.4, vVfxUv.y * 1.5));
      vec4 n2 = texture2D(uNoiseTex, vec2(vVfxUv.x * 3.4 + uTime * 0.9, vVfxUv.y * 2.4 - uTime * 1.1));
      float wisp = n1.r * 0.55 + n2.b * 0.45;
      float edge = smoothstep(0.0, 0.25, sin(vVfxUv.y * 3.14159));
      vec3 col = mix(uColorB, uColorA, smoothstep(0.35, 0.85, wisp));
      col += uColorC * pow(smoothstep(0.68, 0.96, wisp), 2.0);
      float alpha = clamp(edge * (0.45 + 0.55 * wisp), 0.0, 0.96);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },

  prism_light: {
    standard: false,
    vertexWave: '',
    fragment: `
      vec4 n1 = texture2D(uNoiseTex, vec2(vVfxUv.x * 2.5 - uTime * 1.6, vVfxUv.y * 2.5));
      float facet = smoothstep(0.45, 0.12, n1.a);
      float scan = 0.65 + 0.35 * sin((vVfxUv.x + vVfxUv.y) * 20.0 - uTime * 5.5);
      vec3 col = mix(uColorB, uColorA, facet * 0.7 + 0.3 * scan);
      col = mix(col, uColorC, pow(facet * scan, 1.5));
      float alpha = clamp(0.42 + facet * 0.45 + 0.15 * scan, 0.0, 0.95);
      diffuseColor.rgb = col;
      diffuseColor.a *= alpha;
    `,
  },
};

export function getWarmupShaderKinds() {
  return Object.keys(SHADER_DEFS);
}

export function createAnimatedShaderMaterial(kind, params = {}) {
  const def = SHADER_DEFS[kind] || SHADER_DEFS.beam_flow;
  const resolvedKind = SHADER_DEFS[kind] ? kind : 'beam_flow';
  const useStandard = params.standard !== undefined ? !!params.standard : !!def.standard;
  const hasVertexWave = Boolean(def.vertexWave) && params.vertexWave !== false;
  const additive = !!params.additive;
  const side = params.side !== undefined ? params.side : THREE.DoubleSide;
  const opacity = params.opacity !== undefined ? params.opacity : 0.92;
  const depthWrite = params.depthWrite !== undefined ? params.depthWrite : false;
  const transparent = params.transparent !== undefined ? params.transparent : true;

  const MatClass = useStandard ? THREE.MeshStandardMaterial : THREE.MeshBasicMaterial;
  const matOpts = {
    color: 0xffffff,
    transparent,
    opacity,
    side,
    depthWrite,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  };
  if (useStandard) {
    matOpts.roughness = params.roughness !== undefined ? params.roughness : 0.16;
    matOpts.metalness = params.metalness !== undefined ? params.metalness : 0.2;
    matOpts.emissive = new THREE.Color(0x000000);
    matOpts.emissiveIntensity = params.emissiveIntensity !== undefined ? params.emissiveIntensity : 1.0;
  }

  const mat = new MatClass(matOpts);

  const uColorA = { value: new THREE.Color(params.colorA !== undefined ? params.colorA : (params.color !== undefined ? params.color : 0x38bdf8)) };
  const uColorB = { value: new THREE.Color(params.colorB !== undefined ? params.colorB : 0x0f172a) };
  const uColorC = { value: new THREE.Color(params.colorC !== undefined ? params.colorC : 0xffffff) };
  const uParams = {
    value: new THREE.Vector4(
      params.speed !== undefined ? params.speed : 1.0,
      params.scaleX !== undefined ? params.scaleX : 1.0,
      params.scaleY !== undefined ? params.scaleY : 1.0,
      params.waveAmp !== undefined ? params.waveAmp : 1.0
    ),
  };
  const uExtra = {
    value: new THREE.Vector4(
      params.hpRatio !== undefined ? params.hpRatio : 1.0,
      params.phase !== undefined ? params.phase : 0.0,
      params.styleMode !== undefined ? params.styleMode : 0.0,
      params.extra !== undefined ? params.extra : 0.0
    ),
  };
  const uWallSize = {
    value: new THREE.Vector2(
      params.width !== undefined ? params.width : 10.0,
      params.height !== undefined ? params.height : 5.0
    ),
  };

  mat.userData._uColorA = uColorA;
  mat.userData._uColorB = uColorB;
  mat.userData._uColorC = uColorC;
  mat.userData._uParams = uParams;
  mat.userData._uExtra = uExtra;
  mat.userData._uWallSize = uWallSize;
  mat.userData.shaderKind = resolvedKind;

  const cacheKey = `vfx_${resolvedKind}_${useStandard ? 'std' : 'bas'}_${hasVertexWave ? 'vw' : 'nv'}`;
  mat.customProgramCacheKey = () => cacheKey;

  const noiseTex = getSharedTexture('noise');

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = VFX_SHARED_TIME;
    shader.uniforms.uNoiseTex = { value: noiseTex };
    shader.uniforms.uColorA = uColorA;
    shader.uniforms.uColorB = uColorB;
    shader.uniforms.uColorC = uColorC;
    shader.uniforms.uParams = uParams;
    shader.uniforms.uExtra = uExtra;
    shader.uniforms.uWallSize = uWallSize;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SHADER_VERTEX_PRELUDE}`)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvVfxUv = uv;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvVfxWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );

    if (hasVertexWave) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\n${def.vertexWave}`
      );
    }

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SHADER_FRAGMENT_PRELUDE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${def.fragment}`);

    if (useStandard && def.emissive) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>\n${def.emissive}`
      );
    }
  };

  return mat;
}

export function setShaderExtra(mat, x, y, z, w) {
  const vec = mat?.userData?._uExtra?.value;
  if (!vec) return;
  if (x !== undefined) vec.x = x;
  if (y !== undefined) vec.y = y;
  if (z !== undefined) vec.z = z;
  if (w !== undefined) vec.w = w;
}

export function warmupVfxShaders(renderer, scene, camera, targetGroup = null) {
  if (!renderer || !scene || !camera) return;
  const grp = targetGroup || new THREE.Group();
  const ahead = new THREE.Vector3(0, 0, -3.0).applyQuaternion(camera.quaternion).add(camera.position);
  grp.position.copy(ahead);
  const unitGeo = getSharedGeometry('unitPlane', () => new THREE.PlaneGeometry(1, 1));
  const kinds = getWarmupShaderKinds();
  const tempMats = [];
  const seenKeys = new Set();
  const variants = [
    { opacity: 0.002 },
    { opacity: 0.002, standard: false, vertexWave: false },
    { opacity: 0.002, standard: false },
  ];
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    for (let v = 0; v < variants.length; v++) {
      const mat = createAnimatedShaderMaterial(kind, variants[v]);
      const cacheKey = typeof mat.customProgramCacheKey === 'function' ? mat.customProgramCacheKey() : `${kind}_${v}`;
      if (seenKeys.has(cacheKey)) {
        mat.dispose();
        continue;
      }
      seenKeys.add(cacheKey);
      const mesh = new THREE.Mesh(unitGeo, mat);
      mesh.scale.set(0.001, 0.001, 0.001);
      mesh.frustumCulled = false;
      mesh.userData.sharedGeometry = true;
      grp.add(mesh);
      tempMats.push(mat);
    }
  }
  const shouldRemove = !targetGroup;
  if (shouldRemove) scene.add(grp);
  try {
    if (typeof renderer.compile === 'function') {
      renderer.compile(scene, camera);
    }
    if (typeof renderer.render === 'function') {
      renderer.render(scene, camera);
    }
  } finally {
    if (shouldRemove) {
      scene.remove(grp);
      for (let i = 0; i < tempMats.length; i++) {
        tempMats[i].dispose();
      }
    }
  }
}
