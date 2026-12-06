import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  NAV_GRID_SIZE,
  NAV_CELL_SIZE,
  NAV_HALF,
  isNavCellSolid,
  isWorldPointSolid,
  resolveNavGridCollision,
  raycastNavWalls,
} from './map_nav.js';

export const MAP_HALF = 120; // -120..+120 (240m x 240m Summoner's Rift)
export const WATER_Y = -0.14;
export const raycastMapWalls = raycastNavWalls;

export function isPointInRiver(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const s = (x + z) * Math.SQRT1_2;
  const d = (x - z) * Math.SQRT1_2;
  if (Math.abs(s) > 104.0 || Math.abs(d) > 12.2) return false;
  if (s > -12.2 && s < 14.4) return false;
  return !isWorldPointSolid(x, z);
}

const riftGltfLoader = new GLTFLoader();
let riftPromiseCache = null;
let riftResolvedCache = null;
let _cachedMinimapImg = null;
let _cachedGroundAndMini = null;
const RIFT_CACHE_NAME = 'lov-map-cache-v3';
const RIFT_GLB_URL = './assets/models/summoners_rift.glb?v=3';
const RIFT_MINIMAP_URL = './assets/models/summoners_rift_minimap.jpg';
const _foliageTexCache = {};
let _terrainTexCache = null;

function _hash2D(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function _periodicValueNoise(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;
  const v00 = _hash2D(ix0, iy0, seed);
  const v10 = _hash2D(ix1, iy0, seed);
  const v01 = _hash2D(ix0, iy1, seed);
  const v11 = _hash2D(ix1, iy1, seed);
  const a = v00 + (v10 - v00) * sx;
  const b = v01 + (v11 - v01) * sx;
  return a + (b - a) * sy;
}

function _periodicFbm(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += _periodicValueNoise(u, v, p, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function _periodicStonePattern(u, v, cols, rows, seed) {
  const gx = u * cols;
  const gy = v * rows;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  let bestD = 9;
  let secondD = 9;
  let cellId = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = ix + ox;
      const cy = iy + oy;
      const wx = ((cx % cols) + cols) % cols;
      const wy = ((cy % rows) + rows) % rows;
      const jx = cx + 0.22 + _hash2D(wx, wy, seed) * 0.56;
      const jy = cy + 0.22 + _hash2D(wx, wy, seed + 31) * 0.56;
      const dx = gx - jx;
      const dy = gy - jy;
      const dist = Math.hypot(dx, dy);
      if (dist < bestD) {
        secondD = bestD;
        bestD = dist;
        cellId = _hash2D(wx, wy, seed + 73);
      } else if (dist < secondD) {
        secondD = dist;
      }
    }
  }
  const edge = Math.min(1, Math.max(0, (secondD - bestD) * 4.2));
  return { edge, cellId };
}

function getTerrainDetailTextures(anisotropy = 8) {
  if (_terrainTexCache) {
    _terrainTexCache.groundDetail.anisotropy = anisotropy;
    _terrainTexCache.groundNormal.anisotropy = anisotropy;
    _terrainTexCache.groundRough.anisotropy = anisotropy;
    _terrainTexCache.cliffDetail.anisotropy = anisotropy;
    _terrainTexCache.cliffNormal.anisotropy = anisotropy;
    _terrainTexCache.cliffRough.anisotropy = anisotropy;
    return _terrainTexCache;
  }

  const S = 512;
  const gHeight = new Float32Array(S * S);
  const cHeight = new Float32Array(S * S);

  const gAlbData = new Uint8ClampedArray(S * S * 4);
  const gNrmData = new Uint8ClampedArray(S * S * 4);
  const gRghData = new Uint8ClampedArray(S * S * 4);

  const cAlbData = new Uint8ClampedArray(S * S * 4);
  const cNrmData = new Uint8ClampedArray(S * S * 4);
  const cRghData = new Uint8ClampedArray(S * S * 4);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const idx = y * S + x;

      // Ground: organic soil/pebble fBm + subtle worn cobblestone flagstone joints
      const fbmLow = _periodicFbm(u, v, 8, 4, 1301);
      const fbmHigh = _periodicFbm(u, v, 32, 3, 4729);
      const grit = _hash2D(x, y, 9103);
      const stone = _periodicStonePattern(u, v, 8, 8, 2213);
      const pebble = Math.pow(Math.max(0, _periodicValueNoise(u, v, 48, 6113) - 0.52) * 2.08, 1.4);
      const h =
        fbmLow * 0.40 +
        fbmHigh * 0.28 +
        stone.edge * 0.18 +
        stone.cellId * 0.06 +
        pebble * 0.14 +
        (grit - 0.5) * 0.06;
      gHeight[idx] = h;

      // Albedo detail centered around ~218..248 for clean GLB color multiplication
      const seamDark = 0.84 + 0.16 * stone.edge;
      const microTone = (0.86 + fbmLow * 0.16 + (fbmHigh - 0.5) * 0.14 + pebble * 0.10 + (grit - 0.5) * 0.08) * seamDark;
      const rVal = Math.max(140, Math.min(255, Math.round(microTone * 234)));
      const gVal = Math.max(140, Math.min(255, Math.round(microTone * 236)));
      const bVal = Math.max(140, Math.min(255, Math.round(microTone * 230)));
      const p4 = idx * 4;
      gAlbData[p4] = rVal;
      gAlbData[p4 + 1] = gVal;
      gAlbData[p4 + 2] = bVal;
      gAlbData[p4 + 3] = 255;

      // Ground roughness variance encoded in 0..255 (mapped to 0.58..0.96 in shader)
      const rghNorm = Math.max(0.05, Math.min(0.98, 0.72 - stone.edge * 0.28 + (1.0 - fbmHigh) * 0.34 - pebble * 0.22 + (grit - 0.5) * 0.10));
      const rghByte = Math.round(rghNorm * 255);
      gRghData[p4] = rghByte;
      gRghData[p4 + 1] = rghByte;
      gRghData[p4 + 2] = rghByte;
      gRghData[p4 + 3] = 255;

      // Cliff rock: fractured layered slate strata + sharp scree ridges
      const strata = Math.sin((v * 6.0 + _periodicFbm(u, v, 6, 3, 8117) * 1.45) * Math.PI * 2.0) * 0.5 + 0.5;
      const crack = _periodicStonePattern(u, v, 6, 10, 5501);
      const scree = _periodicFbm(u, v, 24, 3, 7331);
      const ch = strata * 0.26 + crack.edge * 0.36 + scree * 0.32 + (grit - 0.5) * 0.06;
      cHeight[idx] = ch;

      const cTone = (0.76 + 0.24 * crack.edge) * (0.88 + strata * 0.14 + (scree - 0.5) * 0.18 + (grit - 0.5) * 0.08);
      cAlbData[p4] = Math.max(125, Math.min(255, Math.round(cTone * 228)));
      cAlbData[p4 + 1] = Math.max(125, Math.min(255, Math.round(cTone * 232)));
      cAlbData[p4 + 2] = Math.max(125, Math.min(255, Math.round(cTone * 235)));
      cAlbData[p4 + 3] = 255;

      const cRgh = Math.max(0.08, Math.min(0.98, 0.80 - crack.edge * 0.26 + (1.0 - scree) * 0.28));
      const cRghByte = Math.round(cRgh * 255);
      cRghData[p4] = cRghByte;
      cRghData[p4 + 1] = cRghByte;
      cRghData[p4 + 2] = cRghByte;
      cRghData[p4 + 3] = 255;
    }
  }

  // Compute periodic tangent-space normal maps via central differences
  const fillNormalData = (heightArr, outData, strength) => {
    for (let y = 0; y < S; y++) {
      const ym = (y - 1 + S) & (S - 1);
      const yp = (y + 1) & (S - 1);
      for (let x = 0; x < S; x++) {
        const xm = (x - 1 + S) & (S - 1);
        const xp = (x + 1) & (S - 1);
        const dx = (heightArr[y * S + xp] - heightArr[y * S + xm]) * strength;
        const dy = (heightArr[yp * S + x] - heightArr[ym * S + x]) * strength;
        const inv = 1.0 / Math.hypot(dx, dy, 1.0);
        const nx = -dx * inv;
        const ny = -dy * inv;
        const nz = inv;
        const p4 = (y * S + x) * 4;
        outData[p4] = Math.round((nx * 0.5 + 0.5) * 255);
        outData[p4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        outData[p4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        outData[p4 + 3] = 255;
      }
    }
  };

  fillNormalData(gHeight, gNrmData, 5.2);
  fillNormalData(cHeight, cNrmData, 6.8);

  const makeDataTex = (data, isSRGB) => {
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    return tex;
  };

  _terrainTexCache = {
    groundDetail: makeDataTex(gAlbData, true),
    groundNormal: makeDataTex(gNrmData, false),
    groundRough: makeDataTex(gRghData, false),
    cliffDetail: makeDataTex(cAlbData, true),
    cliffNormal: makeDataTex(cNrmData, false),
    cliffRough: makeDataTex(cRghData, false),
  };
  return _terrainTexCache;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getFoliageTextures() {
  if (_foliageTexCache.grass) return _foliageTexCache;

  // 1. Dark-Fantasy Shadowed Olive-Emerald Tall Reed/Grass Blades
  const gc = document.createElement('canvas');
  gc.width = 512;
  gc.height = 512;
  const gctx = gc.getContext('2d');
  gctx.clearRect(0, 0, 512, 512);
  const grng = mulberry32(104729);
  for (let i = 0; i < 104; i++) {
    const bx = 16 + (i / 103) * 480 + (grng() - 0.5) * 14;
    const h = 315 + grng() * 190;
    const w = 8.5 + grng() * 9.5;
    const lean = (bx - 256) * 0.28 + (grng() - 0.5) * 95;
    const topY = 512 - h;
    const tipX = bx + lean;
    const midY = 512 - h * 0.58;
    const ctrlX = bx + lean * 0.28;

    const grad = gctx.createLinearGradient(bx, 512, tipX, topY);
    grad.addColorStop(0, '#040905');
    grad.addColorStop(0.30, i % 3 === 0 ? '#0e1e11' : '#132717');
    grad.addColorStop(0.70, i % 2 === 0 ? '#1f3e21' : '#2c4f28');
    grad.addColorStop(1, i % 4 === 0 ? '#5c7f43' : '#476b35');

    gctx.fillStyle = grad;
    gctx.beginPath();
    gctx.moveTo(bx - w * 0.55, 512);
    gctx.quadraticCurveTo(ctrlX - w * 0.28, midY, tipX, topY);
    gctx.quadraticCurveTo(ctrlX + w * 0.28, midY, bx + w * 0.55, 512);
    gctx.closePath();
    gctx.fill();

    // Crisp dark silhouette contour + subtle arcane-moss vein
    gctx.strokeStyle = 'rgba(6, 12, 8, 0.52)';
    gctx.lineWidth = 1.25;
    gctx.stroke();
    gctx.strokeStyle = i % 5 === 0 ? 'rgba(94, 168, 128, 0.18)' : 'rgba(110, 146, 86, 0.20)';
    gctx.lineWidth = 1.0;
    gctx.beginPath();
    gctx.moveTo(bx, 512);
    gctx.quadraticCurveTo(ctrlX, midY, tipX, topY + 14);
    gctx.stroke();
  }
  const grassTex = new THREE.CanvasTexture(gc);
  grassTex.colorSpace = THREE.SRGBColorSpace;
  grassTex.anisotropy = 4;

  // 2. Dark-Fantasy Gnarled Bark Texture (256x256)
  const bc = document.createElement('canvas');
  bc.width = 256;
  bc.height = 256;
  const bctx = bc.getContext('2d');
  bctx.fillStyle = '#2b1f18';
  bctx.fillRect(0, 0, 256, 256);
  const brng = mulberry32(44921);
  for (let i = 0; i < 95; i++) {
    bctx.fillStyle = i % 2 === 0 ? 'rgba(18, 12, 9, 0.65)' : 'rgba(72, 53, 40, 0.42)';
    bctx.fillRect(brng() * 256, brng() * 256, 3 + brng() * 8, 28 + brng() * 72);
  }
  const mossGrad = bctx.createLinearGradient(0, 256, 0, 140);
  mossGrad.addColorStop(0, 'rgba(30, 74, 40, 0.90)');
  mossGrad.addColorStop(1, 'rgba(30, 74, 40, 0)');
  bctx.fillStyle = mossGrad;
  bctx.fillRect(0, 140, 256, 116);
  const barkTex = new THREE.CanvasTexture(bc);
  barkTex.colorSpace = THREE.SRGBColorSpace;

  // 3. Dark-Fantasy Shadowed Pine/Moss Canopy Texture (512x512)
  const cc = document.createElement('canvas');
  cc.width = 512;
  cc.height = 512;
  const cctx = cc.getContext('2d');
  cctx.fillStyle = '#1b3622';
  cctx.fillRect(0, 0, 512, 512);
  const crng = mulberry32(88317);
  const shades = ['#122618', '#1a3521', '#23442a', '#2e5534', '#39623d'];
  for (let i = 0; i < 240; i++) {
    cctx.fillStyle = shades[Math.floor(crng() * shades.length)];
    cctx.globalAlpha = 0.72;
    cctx.beginPath();
    cctx.arc(crng() * 512, crng() * 512, 16 + crng() * 34, 0, Math.PI * 2);
    cctx.fill();
  }
  cctx.globalAlpha = 1;
  const canopyTex = new THREE.CanvasTexture(cc);
  canopyTex.colorSpace = THREE.SRGBColorSpace;

  // 4. Dark-Fantasy Obsidian-Teal River Water Texture with Subtle Arcane Mist Shimmer
  const rc = document.createElement('canvas');
  rc.width = 512;
  rc.height = 512;
  const rctx = rc.getContext('2d');
  const rBase = rctx.createLinearGradient(0, 0, 0, 512);
  rBase.addColorStop(0, '#061517');
  rBase.addColorStop(0.32, '#0b2a2d');
  rBase.addColorStop(0.68, '#092328');
  rBase.addColorStop(1, '#051315');
  rctx.fillStyle = rBase;
  rctx.fillRect(0, 0, 512, 512);
  const rrng = mulberry32(77312);
  // Deep submerged obsidian stones & arcane teal currents
  for (let i = 0; i < 34; i++) {
    const px = rrng() * 512;
    const py = rrng() * 512;
    const rx = 24 + rrng() * 56;
    const ry = 12 + rrng() * 26;
    const g = rctx.createRadialGradient(px, py, 2, px, py, rx);
    g.addColorStop(0, i % 3 === 0 ? 'rgba(32, 118, 122, 0.34)' : i % 2 === 0 ? 'rgba(18, 72, 74, 0.36)' : 'rgba(6, 18, 18, 0.52)');
    g.addColorStop(1, 'rgba(6, 21, 23, 0)');
    rctx.fillStyle = g;
    rctx.beginPath();
    rctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    rctx.fill();
  }
  // Smooth flowing arcane mist streaks & cool twilight highlights
  for (let i = 0; i < 72; i++) {
    const y = rrng() * 512;
    rctx.strokeStyle = i % 5 === 0
      ? 'rgba(125, 211, 218, 0.24)'
      : i % 2 === 0
        ? 'rgba(26, 98, 102, 0.32)'
        : 'rgba(8, 36, 40, 0.48)';
    rctx.lineWidth = 1.5 + rrng() * 5.5;
    rctx.beginPath();
    rctx.moveTo(0, y);
    rctx.bezierCurveTo(170, y + (rrng() - 0.5) * 28, 340, y + (rrng() - 0.5) * 28, 512, y);
    rctx.stroke();
  }
  const riverTex = new THREE.CanvasTexture(rc);
  riverTex.colorSpace = THREE.SRGBColorSpace;
  riverTex.wrapS = THREE.RepeatWrapping;
  riverTex.wrapT = THREE.RepeatWrapping;
  riverTex.repeat.set(14, 1.5);

  // 5. Dark-Fantasy Weathered Slate-Obsidian Cliff Rock Texture (256x256, mid-slate values for Three.js color multiplication)
  const oc = document.createElement('canvas');
  oc.width = 256;
  oc.height = 256;
  const octx = oc.getContext('2d');
  octx.fillStyle = '#53625b';
  octx.fillRect(0, 0, 256, 256);
  const orng = mulberry32(61291);
  for (let i = 0; i < 120; i++) {
    octx.fillStyle = i % 3 === 0 ? 'rgba(94, 112, 102, 0.45)' : i % 2 === 0 ? 'rgba(42, 52, 47, 0.50)' : 'rgba(62, 88, 68, 0.35)';
    octx.beginPath();
    octx.arc(orng() * 256, orng() * 256, 6 + orng() * 22, 0, Math.PI * 2);
    octx.fill();
  }
  for (let i = 0; i < 42; i++) {
    const sx = orng() * 256;
    const sy = orng() * 256;
    octx.strokeStyle = i % 3 === 0 ? 'rgba(104, 128, 112, 0.36)' : 'rgba(26, 36, 31, 0.55)';
    octx.lineWidth = 1 + orng() * 2.5;
    octx.beginPath();
    octx.moveTo(sx, sy);
    octx.lineTo(sx + (orng() - 0.5) * 56, sy + 12 + orng() * 44);
    octx.stroke();
  }
  const obsidianTex = new THREE.CanvasTexture(oc);
  obsidianTex.colorSpace = THREE.SRGBColorSpace;
  obsidianTex.wrapS = THREE.RepeatWrapping;
  obsidianTex.wrapT = THREE.RepeatWrapping;

  // 6. Dark-Fantasy Weathered Carved Sanctuary Ashlar Stone & Moss Texture (512x512, mid-bright for GLB harmony)
  const mc = document.createElement('canvas');
  mc.width = 512;
  mc.height = 512;
  const mctx = mc.getContext('2d');
  mctx.fillStyle = '#5c695d';
  mctx.fillRect(0, 0, 512, 512);
  const mrng = mulberry32(93107);
  const rows = 8;
  const rowH = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 4;
    const colW = 512 / cols;
    const xOff = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const bx = c * colW + xOff;
      const by = r * rowH;
      const shade = 92 + Math.floor(mrng() * 36);
      mctx.fillStyle = `rgb(${shade}, ${shade + 11}, ${shade + 3})`;
      mctx.fillRect(bx + 3, by + 3, colW - 6, rowH - 6);
      // Top bevel highlight & bottom shadow mortar groove
      mctx.fillStyle = 'rgba(176, 196, 174, 0.22)';
      mctx.fillRect(bx + 4, by + 4, colW - 8, 4);
      mctx.fillStyle = 'rgba(26, 36, 30, 0.62)';
      mctx.fillRect(bx + 3, by + rowH - 6, colW - 6, 4);
      if (mrng() > 0.55) {
        mctx.fillStyle = 'rgba(68, 114, 62, 0.36)';
        mctx.fillRect(bx + 6, by + 5, 18 + mrng() * 44, 8 + mrng() * 16);
      }
    }
  }
  for (let i = 0; i < 120; i++) {
    mctx.fillStyle = i % 2 === 0 ? 'rgba(32, 42, 36, 0.28)' : 'rgba(148, 168, 144, 0.20)';
    mctx.beginPath();
    mctx.arc(mrng() * 512, mrng() * 512, 4 + mrng() * 18, 0, Math.PI * 2);
    mctx.fill();
  }
  const masonryTex = new THREE.CanvasTexture(mc);
  masonryTex.colorSpace = THREE.SRGBColorSpace;
  masonryTex.wrapS = THREE.RepeatWrapping;
  masonryTex.wrapT = THREE.RepeatWrapping;
  masonryTex.repeat.set(2, 2);

  _foliageTexCache.grass = grassTex;
  _foliageTexCache.bark = barkTex;
  _foliageTexCache.canopy = canopyTex;
  _foliageTexCache.river = riverTex;
  _foliageTexCache.obsidian = obsidianTex;
  _foliageTexCache.masonry = masonryTex;
  return _foliageTexCache;
}

function createCrossedBillboardGeo(width, height, planes = 3) {
  const pos = [];
  const norm = [];
  const uv = [];
  const hw = width * 0.5;
  for (let p = 0; p < planes; p++) {
    const ang = (p / planes) * Math.PI;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const x0 = -hw * c, z0 = -hw * s;
    const x1 = hw * c, z1 = hw * s;
    // Two triangles per double-sided quad
    pos.push(
      x0, 0, z0, x1, 0, z1, x1, height, z1,
      x0, 0, z0, x1, height, z1, x0, height, z0
    );
    for (let k = 0; k < 6; k++) norm.push(0, 1, 0);
    uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}

async function fetchRiftBufferCached(onProgress) {
  // 1. Try browser Cache API first (instant disk hit on repeat visits — zero network wait!)
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(RIFT_CACHE_NAME);
      const cachedResp = await cache.match(RIFT_GLB_URL);
      if (cachedResp && cachedResp.ok) {
        const buf = await cachedResp.arrayBuffer();
        if (buf && buf.byteLength > 1000000) {
          if (onProgress) onProgress({ loaded: buf.byteLength, total: buf.byteLength, fromCache: true });
          return buf;
        }
      }
    } catch {}
  }

  // 2. Network fetch with live progress + persist into browser Cache API
  const resp = await fetch(RIFT_GLB_URL);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} loading Summoner's Rift`);
  const total = Number(resp.headers.get('content-length') || 0);
  let buf;
  if (resp.body && resp.body.getReader && total > 0 && onProgress) {
    const reader = resp.body.getReader();
    const chunks = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      onProgress({ loaded, total });
    }
    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    buf = merged.buffer;
  } else {
    buf = await resp.arrayBuffer();
  }

  if (typeof caches !== 'undefined' && buf && buf.byteLength > 1000000) {
    try {
      const cache = await caches.open(RIFT_CACHE_NAME);
      await cache.put(
        RIFT_GLB_URL,
        new Response(buf.slice(0), {
          headers: { 'Content-Type': 'model/gltf-binary', 'Content-Length': String(buf.byteLength) },
        })
      );
    } catch {}
  }
  return buf;
}

function _enhanceTerrainMaterial(mat, kind, terrainTex) {
  const isCliff = kind === 'cliff';
  const cacheKey = isCliff
    ? 'rift-cliff-detail-v1'
    : kind === 'shore'
      ? 'rift-jungle-shore-v1'
      : 'rift-ground-detail-v1';

  const uDetail = isCliff ? terrainTex.cliffDetail : terrainTex.groundDetail;
  const uNormal = isCliff ? terrainTex.cliffNormal : terrainTex.groundNormal;
  const uRough = isCliff ? terrainTex.cliffRough : terrainTex.groundRough;

  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailMap = { value: uDetail };
    shader.uniforms.uDetailNormal = { value: uNormal };
    shader.uniforms.uDetailRough = { value: uRough };
    shader.uniforms.uWaterY = { value: WATER_Y };
    shader.uniforms.uIsCliff = { value: isCliff ? 1.0 : 0.0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uDetailMap;
uniform sampler2D uDetailNormal;
uniform sampler2D uDetailRough;
uniform float uWaterY;
uniform float uIsCliff;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;

float riftWetShoreFactor(vec3 wp) {
  float s = (wp.x + wp.z) * 0.70710678;
  float d = (wp.x - wp.z) * 0.70710678;
  float bridgeCut = smoothstep(-15.4, -11.4, s) * (1.0 - smoothstep(13.8, 14.8, s));
  float inCorridor = (1.0 - smoothstep(13.2, 18.5, abs(d))) * (1.0 - smoothstep(103.0, 112.0, abs(s))) * (1.0 - bridgeCut);
  float edgeJit = sin(s * 0.45 + d * 0.35) * 0.014;
  float wetH = smoothstep(uWaterY + 0.068 + edgeJit, uWaterY - 0.018 + edgeJit, wp.y);
  return clamp(wetH * inCorridor, 0.0, 1.0);
}
`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
float wetShore = riftWetShoreFactor(vWorldPos);
vec2 uvMid = vWorldPos.xz * 0.36;
vec2 uvMicro = vec2(vWorldPos.x * 0.8660254 - vWorldPos.z * 0.5, vWorldPos.x * 0.5 + vWorldPos.z * 0.8660254) * 1.42;
vec3 detailCol = vec3(1.0);
if (uIsCliff > 0.5) {
  vec3 wTri = pow(abs(vWorldNorm), vec3(4.0));
  wTri /= max(0.001, wTri.x + wTri.y + wTri.z);
  vec3 cx1 = texture2D(uDetailMap, vWorldPos.yz * 0.24).rgb;
  vec3 cy1 = texture2D(uDetailMap, vWorldPos.xz * 0.24).rgb;
  vec3 cz1 = texture2D(uDetailMap, vWorldPos.xy * 0.24).rgb;
  vec3 cx2 = texture2D(uDetailMap, vWorldPos.yz * 0.88).rgb;
  vec3 cy2 = texture2D(uDetailMap, vWorldPos.xz * 0.88).rgb;
  vec3 cz2 = texture2D(uDetailMap, vWorldPos.xy * 0.88).rgb;
  vec3 cBlend = (cx1 * wTri.x + cy1 * wTri.y + cz1 * wTri.z) * 0.52 + (cx2 * wTri.x + cy2 * wTri.y + cz2 * wTri.z) * 0.48;
  detailCol = clamp(cBlend * 1.18, 0.62, 1.24);
} else {
  vec3 dMacro = texture2D(uDetailMap, vWorldPos.xz * 0.12).rgb;
  vec3 dMid = texture2D(uDetailMap, uvMid).rgb;
  vec3 dMic = texture2D(uDetailMap, uvMicro).rgb;
  vec3 combined = dMacro * 0.28 + dMid * 0.38 + dMic * 0.34;
  float greenBias = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * 4.5, 0.0, 1.0);
  vec3 sharp = mix(combined * 1.14, combined * 1.10 + vec3(-0.02, 0.03, -0.02), greenBias);
  detailCol = clamp(sharp, 0.68, 1.22);
}
diffuseColor.rgb *= detailCol;
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.48, 0.56, 0.60), wetShore * 0.88);
`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float procRghSample = 0.5;
if (uIsCliff > 0.5) {
  vec3 wTriR = pow(abs(vWorldNorm), vec3(4.0));
  wTriR /= max(0.001, wTriR.x + wTriR.y + wTriR.z);
  procRghSample = texture2D(uDetailRough, vWorldPos.yz * 0.34).g * wTriR.x
                + texture2D(uDetailRough, vWorldPos.xz * 0.34).g * wTriR.y
                + texture2D(uDetailRough, vWorldPos.xy * 0.34).g * wTriR.z;
} else {
  float rA = texture2D(uDetailRough, vWorldPos.xz * 0.36).g;
  float rB = texture2D(uDetailRough, vec2(vWorldPos.x * 0.8660254 - vWorldPos.z * 0.5, vWorldPos.x * 0.5 + vWorldPos.z * 0.8660254) * 1.42).g;
  procRghSample = rA * 0.55 + rB * 0.45;
}
float procRough = mix(0.58, 0.96, clamp(procRghSample, 0.0, 1.0));
roughnessFactor = clamp(mix(roughnessFactor, procRough, 0.88), 0.58, 0.96);
roughnessFactor = mix(roughnessFactor, 0.21, wetShore);
`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
vec2 nTapA = vec2(0.0);
vec2 nTapB = vec2(0.0);
if (uIsCliff > 0.5) {
  vec3 wTriN = pow(abs(vWorldNorm), vec3(4.0));
  wTriN /= max(0.001, wTriN.x + wTriN.y + wTriN.z);
  nTapA = (texture2D(uDetailNormal, vWorldPos.yz * 0.28).xy * wTriN.x
         + texture2D(uDetailNormal, vWorldPos.xz * 0.28).xy * wTriN.y
         + texture2D(uDetailNormal, vWorldPos.xy * 0.28).xy * wTriN.z) * 2.0 - 1.0;
  nTapB = (texture2D(uDetailNormal, vWorldPos.yz * 0.92).xy * wTriN.x
         + texture2D(uDetailNormal, vWorldPos.xz * 0.92).xy * wTriN.y
         + texture2D(uDetailNormal, vWorldPos.xy * 0.92).xy * wTriN.z) * 2.0 - 1.0;
} else {
  nTapA = texture2D(uDetailNormal, vWorldPos.xz * 0.36).xy * 2.0 - 1.0;
  nTapB = texture2D(uDetailNormal, vec2(vWorldPos.x * 0.8660254 - vWorldPos.z * 0.5, vWorldPos.x * 0.5 + vWorldPos.z * 0.8660254) * 1.42).xy * 2.0 - 1.0;
}
vec2 nComb = nTapA * 0.56 + nTapB * 0.44;
float nStrength = (uIsCliff > 0.5 ? 0.52 : 0.42) * (1.0 - wetShore * 0.62);
vec3 wNrm = normalize(vWorldNorm);
vec3 tRef = abs(wNrm.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
vec3 tAxis1 = normalize(cross(tRef, wNrm));
vec3 tAxis2 = cross(wNrm, tAxis1);
vec3 worldPerturb = (tAxis1 * nComb.x + tAxis2 * nComb.y) * nStrength;
vec3 viewPerturb = (viewMatrix * vec4(worldPerturb, 0.0)).xyz;
normal = normalize(normal + viewPerturb);
`
      );
  };
}

function _prepareRiftRoot(gltf, graphicsQuality = 'medium') {
  const riftRoot = gltf.scene.clone();
  const aniso = graphicsQuality === 'high' ? 8 : 4;
  const terrainTex = getTerrainDetailTextures(aniso);
  const convertedMats = new Map();
  riftRoot.traverse((child) => {
    child.matrixAutoUpdate = false;
    child.updateMatrix();
    if (!child.isMesh) return;
    if (child.geometry && !child.geometry.attributes.normal) {
      child.geometry.computeVertexNormals();
    }
    const upgradeMat = (srcMat) => {
      if (!srcMat) return srcMat;
      if (convertedMats.has(srcMat)) return convertedMats.get(srcMat);
      const mName = srcMat.name || '';
      const isAlphaShore = Boolean(srcMat.alphaMap || srcMat.alphaTest > 0 || mName.includes('chunk_jungle'));
      const kind = mName.includes('Merged_cliff_rock')
        ? 'cliff'
        : isAlphaShore
          ? 'shore'
          : 'ground';
      let outMat;
      if (srcMat.isMeshStandardMaterial) {
        outMat = srcMat.clone();
      } else {
        outMat = new THREE.MeshStandardMaterial({
          name: mName,
          map: srcMat.map || null,
          alphaMap: srcMat.alphaMap || null,
        });
      }
      outMat.transparent = false;
      outMat.depthWrite = true;
      if (isAlphaShore) {
        outMat.alphaTest = 0.5;
      }
      outMat.fog = true;
      outMat.side = THREE.DoubleSide;
      outMat.flatShading = false;
      outMat.color.setRGB(0.86, 0.91, 0.89);
      outMat.metalness = 0.04;
      outMat.roughness = 0.84;
      outMat.envMapIntensity = 0.72;
      if (outMat.map) {
        outMat.map.anisotropy = aniso;
        outMat.map.needsUpdate = true;
      }
      _enhanceTerrainMaterial(outMat, kind, terrainTex);
      outMat.needsUpdate = true;
      convertedMats.set(srcMat, outMat);
      return outMat;
    };
    if (Array.isArray(child.material)) {
      child.material = child.material.map(upgradeMat);
    } else {
      child.material = upgradeMat(child.material);
    }
    child.receiveShadow = graphicsQuality !== 'low';
  });
  riftRoot.matrixAutoUpdate = false;
  riftRoot.updateMatrix();
  return riftRoot;
}

function loadRiftGLB(onProgress) {
  if (riftPromiseCache) return riftPromiseCache;
  riftPromiseCache = fetchRiftBufferCached(onProgress)
    .then(
      (buf) =>
        new Promise((resolve, reject) => {
          riftGltfLoader.parse(buf, './assets/models/', (gltf) => {
            riftResolvedCache = gltf;
            resolve(gltf);
          }, reject);
        })
    )
    .catch((err) => {
      riftPromiseCache = null;
      throw err;
    });
  return riftPromiseCache;
}

function preloadMinimapImage() {
  if (_cachedMinimapImg) return _cachedMinimapImg;
  const img = new Image();
  img.src = RIFT_MINIMAP_URL;
  _cachedMinimapImg = img;
  return img;
}

// Background preload called immediately on Home/Lobby so entering a match is instant!
export function preloadRiftGLB(onProgress = null) {
  preloadMinimapImage();
  return loadRiftGLB(onProgress).catch(() => null);
}

export const LANE_WAYPOINTS = {
  top: [
    { x: -93.5, z: 92.5 }, { x: -91, z: 91 }, { x: -98, z: 76 }, { x: -100, z: 60 }, { x: -105, z: 36 },
    { x: -105, z: -35 }, { x: -100, z: -96 }, { x: -35, z: -105 }, { x: 9, z: -108 },
    { x: 58, z: -100 }, { x: 76, z: -98 }, { x: 91.5, z: -91.5 }, { x: 93.5, z: -93.5 },
  ],
  mid: [
    { x: -93.5, z: 92.5 }, { x: -91, z: 91 }, { x: -82, z: 82 }, { x: -66, z: 75 }, { x: -48, z: 44 },
    { x: -20, z: 20 }, { x: 0, z: 0 }, { x: 20, z: -20 }, { x: 48, z: -44 },
    { x: 75, z: -66 }, { x: 82, z: -82 }, { x: 91.5, z: -91.5 }, { x: 93.5, z: -93.5 },
  ],
  bot: [
    { x: -93.5, z: 92.5 }, { x: -91, z: 91 }, { x: -76, z: 98 }, { x: -58, z: 100 }, { x: -9, z: 107 },
    { x: 38, z: 105 }, { x: 78, z: 100 }, { x: 100, z: 78 }, { x: 105, z: 38 },
    { x: 105, z: -36 }, { x: 100, z: -60 }, { x: 89, z: -78 }, { x: 91.5, z: -91.5 }, { x: 93.5, z: -93.5 },
  ],
};

// LoL 2026 Summoner's Rift Brush (Bụi cỏ) layout: Top/Bot alcoves, Tri-bushes, Mid river pixel + side-river brushes, Jungle & Pit brushes
export const BRUSH_ZONES = [
  { id: 'top_corner_1', x: -105, z: -80, rx: 4.5, rz: 6.0 },
  { id: 'top_corner_2', x: -81, z: -102, rx: 6.0, rz: 4.0 },
  { id: 'top_alcove', x: -104, z: -104, rx: 4.2, rz: 4.2 },
  { id: 'top_tri_blue', x: -72, z: -56, rx: 5.0, rz: 4.5 },
  { id: 'top_tri_red', x: -56, z: -81, rx: 5.0, rz: 4.5 },
  { id: 'baron_bush', x: -46, z: -26, rx: 4.5, rz: 4.5 },

  { id: 'mid_top_river', x: -18, z: -16, rx: 4.8, rz: 4.2 },
  { id: 'mid_bot_river', x: 18, z: 16, rx: 4.8, rz: 4.2 },
  { id: 'mid_top_lane', x: -11, z: -19, rx: 4.0, rz: 4.0 },
  { id: 'mid_bot_lane', x: 11, z: 19, rx: 4.0, rz: 4.0 },
  { id: 'mid_blue_wraith', x: -29, z: 22, rx: 4.5, rz: 4.0 },
  { id: 'mid_red_wraith', x: 29, z: -22, rx: 4.5, rz: 4.0 },

  { id: 'bot_corner_1', x: 80, z: 98, rx: 5.5, rz: 4.0 },
  { id: 'bot_corner_2', x: 98, z: 80, rx: 4.0, rz: 5.5 },
  { id: 'bot_alcove', x: 104, z: 104, rx: 4.2, rz: 4.2 },
  { id: 'bot_tri_blue', x: 56, z: 84, rx: 5.0, rz: 4.5 },
  { id: 'bot_tri_red', x: 72, z: 56, rx: 5.0, rz: 4.5 },
  { id: 'drake_bush', x: 46, z: 26, rx: 4.5, rz: 4.5 },

  { id: 'blue_blue_bush', x: -59, z: -9, rx: 4.5, rz: 4.0 },
  { id: 'blue_red_bush', x: 3, z: 65, rx: 4.5, rz: 3.8 },
  { id: 'red_blue_bush', x: 59, z: 9, rx: 4.5, rz: 4.0 },
  { id: 'red_red_bush', x: -3, z: -65, rx: 4.5, rz: 3.8 },
  { id: 'blue_gromp_bush', x: -80, z: -16, rx: 4.5, rz: 4.0 },
  { id: 'red_gromp_bush', x: 80, z: 16, rx: 4.5, rz: 4.0 },
];

export const WALL_BOXES = [
  // Blue Top jungle blocks
  { x: -78, z: 24, w: 18, d: 28 },
  { x: -48, z: -18, w: 16, d: 20 },
  { x: -78, z: -38, w: 18, d: 18 },
  { x: -44, z: -64, w: 22, d: 16 },
  // Blue Bot jungle blocks
  { x: -24, z: 78, w: 28, d: 18 },
  { x: 18, z: 48, w: 20, d: 16 },
  { x: 38, z: 78, w: 18, d: 18 },
  { x: 64, z: 44, w: 16, d: 22 },
  // Red Top jungle blocks
  { x: -18, z: -48, w: 20, d: 16 },
  { x: -38, z: -78, w: 18, d: 18 },
  { x: 24, z: -78, w: 28, d: 18 },
  // Red Bot jungle blocks
  { x: 48, z: 18, w: 16, d: 20 },
  { x: 78, z: 38, w: 18, d: 18 },
  { x: 78, z: -24, w: 18, d: 28 },
  // River pit rims (Drake & Baron backs)
  { x: 42, z: 34, w: 12, d: 10 },
  { x: -42, z: -34, w: 12, d: 10 },
];

export const JUNGLE_CAMP_DEFS = [
  { id: 'blue_blue', name: 'Bùa Xanh (Xanh)', type: 'blue', x: -66, z: -8, homeYaw: -2.65, leashRadius: 15, hp: 1850, ad: 52, armor: 22, gold: 100, xp: 180, respawn: 110, buff: 'blue' },
  { id: 'blue_gromp', name: 'Cóc Thành Tinh', type: 'gromp', x: -88.5, z: -22.5, homeYaw: 0.87, leashRadius: 15, hp: 1400, ad: 42, armor: 18, gold: 80, xp: 140, respawn: 85 },
  { id: 'blue_wolves', name: 'Bầy Sói Hắc Ám', type: 'wolf', x: -64.5, z: 15.0, homeYaw: -1.57, leashRadius: 15, hp: 1150, ad: 38, armor: 15, gold: 75, xp: 130, respawn: 85 },
  { id: 'blue_raptors', name: 'Chim Biến Dị', type: 'raptor', x: -7, z: 33, homeYaw: 0.04, leashRadius: 14, hp: 1100, ad: 38, armor: 15, gold: 75, xp: 130, respawn: 85 },
  { id: 'blue_red', name: 'Bùa Đỏ (Xanh)', type: 'red', x: 6, z: 54, homeYaw: -0.05, leashRadius: 15, hp: 1900, ad: 58, armor: 22, gold: 100, xp: 180, respawn: 110, buff: 'red' },
  { id: 'blue_krugs', name: 'Người Đá Cổ Đại', type: 'krug', x: 22.0, z: 80.5, homeYaw: 0.25, leashRadius: 15, hp: 1300, ad: 40, armor: 24, gold: 85, xp: 135, respawn: 85 },

  { id: 'red_blue', name: 'Bùa Xanh (Đỏ)', type: 'blue', x: 66, z: 8, homeYaw: 0.49, leashRadius: 15, hp: 1850, ad: 52, armor: 22, gold: 100, xp: 180, respawn: 110, buff: 'blue' },
  { id: 'red_gromp', name: 'Cóc Thành Tinh', type: 'gromp', x: 88.5, z: 22.5, homeYaw: -2.27, leashRadius: 15, hp: 1400, ad: 42, armor: 18, gold: 80, xp: 140, respawn: 85 },
  { id: 'red_wolves', name: 'Bầy Sói Hắc Ám', type: 'wolf', x: 64.5, z: -15.0, homeYaw: 1.57, leashRadius: 15, hp: 1150, ad: 38, armor: 15, gold: 75, xp: 130, respawn: 85 },
  { id: 'red_raptors', name: 'Chim Biến Dị', type: 'raptor', x: 6, z: -34, homeYaw: 2.85, leashRadius: 14, hp: 1100, ad: 38, armor: 15, gold: 75, xp: 130, respawn: 85 },
  { id: 'red_red', name: 'Bùa Đỏ (Đỏ)', type: 'red', x: -7, z: -56, homeYaw: 2.95, leashRadius: 15, hp: 1900, ad: 58, armor: 22, gold: 100, xp: 180, respawn: 110, buff: 'red' },
  { id: 'red_krugs', name: 'Người Đá Cổ Đại', type: 'krug', x: -22.5, z: -84.2, homeYaw: -2.95, leashRadius: 15, hp: 1300, ad: 40, armor: 24, gold: 85, xp: 135, respawn: 85 },

  { id: 'drake', name: 'Rồng Nguyên Tố', type: 'drake', x: 43, z: 53, homeYaw: -2.36, leashRadius: 17, hp: 4800, ad: 95, armor: 35, gold: 200, xp: 320, respawn: 180, buff: 'drake' },
  { id: 'baron', name: 'Baron Nashor', type: 'baron', x: -43, z: -53, homeYaw: 0.79, leashRadius: 20, hp: 9200, ad: 145, armor: 55, gold: 350, xp: 520, respawn: 300, buff: 'baron' },
];

export const ISO_ARENA_Y = -60.0;
export const ISO_ARENA_RADIUS = 35.0;

// Exact 22 League of Legends Summoner's Rift Turret Pedestals (centered on summoners_rift.glb sockets)
export const TURRET_DEFS = [
  { id: 'b_top_1', team: 'blue', lane: 'top', tier: 1, x: -109.6, z: -51.4, hp: 3500, req: null },
  { id: 'b_top_2', team: 'blue', lane: 'top', tier: 2, x: -100.9, z: 14.1, hp: 3500, req: 'b_top_1' },
  { id: 'b_top_3', team: 'blue', lane: 'top', tier: 3, x: -106.4, z: 53.3, hp: 3500, req: 'b_top_2' },
  { id: 'b_mid_1', team: 'blue', lane: 'mid', tier: 1, x: -26.85, z: 17.3, hp: 3500, req: null },
  { id: 'b_mid_2', team: 'blue', lane: 'mid', tier: 2, x: -40.5, z: 44.2, hp: 3500, req: 'b_mid_1' },
  { id: 'b_mid_3', team: 'blue', lane: 'mid', tier: 3, x: -64.1, z: 63.3, hp: 3500, req: 'b_mid_2' },
  { id: 'b_bot_1', team: 'blue', lane: 'bot', tier: 1, x: 52.7, z: 110.4, hp: 3500, req: null },
  { id: 'b_bot_2', team: 'blue', lane: 'bot', tier: 2, x: -8.7, z: 100.9, hp: 3500, req: 'b_bot_1' },
  { id: 'b_bot_3', team: 'blue', lane: 'bot', tier: 3, x: -52.2, z: 105.1, hp: 3500, req: 'b_bot_2' },
  { id: 'b_nex_1', team: 'blue', lane: 'nexus', tier: 4, x: -96.2, z: 88.9, hp: 3500, reqAllOuterTurrets: 'blue' },
  { id: 'b_nex_2', team: 'blue', lane: 'nexus', tier: 4, x: -88.6, z: 97.0, hp: 3500, reqAllOuterTurrets: 'blue' },

  { id: 'r_top_1', team: 'red', lane: 'top', tier: 1, x: -52.7, z: -110.4, hp: 3500, req: null },
  { id: 'r_top_2', team: 'red', lane: 'top', tier: 2, x: 9.15, z: -102.0, hp: 3500, req: 'r_top_1' },
  { id: 'r_top_3', team: 'red', lane: 'top', tier: 3, x: 52.35, z: -106.6, hp: 3500, req: 'r_top_2' },
  { id: 'r_mid_1', team: 'red', lane: 'mid', tier: 1, x: 26.4, z: -19.0, hp: 3500, req: null },
  { id: 'r_mid_2', team: 'red', lane: 'mid', tier: 2, x: 40.2, z: -46.15, hp: 3500, req: 'r_mid_1' },
  { id: 'r_mid_3', team: 'red', lane: 'mid', tier: 3, x: 63.4, z: -65.0, hp: 3500, req: 'r_mid_2' },
  { id: 'r_bot_1', team: 'red', lane: 'bot', tier: 1, x: 110.0, z: 49.5, hp: 3500, req: null },
  { id: 'r_bot_2', team: 'red', lane: 'bot', tier: 2, x: 100.9, z: -14.1, hp: 3500, req: 'r_bot_1' },
  { id: 'r_bot_3', team: 'red', lane: 'bot', tier: 3, x: 105.9, z: -54.1, hp: 3500, req: 'r_bot_2' },
  { id: 'r_nex_1', team: 'red', lane: 'nexus', tier: 4, x: 88.65, z: -97.0, hp: 3500, reqAllOuterTurrets: 'red' },
  { id: 'r_nex_2', team: 'red', lane: 'nexus', tier: 4, x: 96.2, z: -88.9, hp: 3500, reqAllOuterTurrets: 'red' },
];

export const INHIB_DEFS = [
  { id: 'b_in_top', team: 'blue', lane: 'top', x: -106.4, z: 65.1, req: 'b_top_3' },
  { id: 'b_in_mid', team: 'blue', lane: 'mid', x: -71.8, z: 71.3, req: 'b_mid_3' },
  { id: 'b_in_bot', team: 'blue', lane: 'bot', x: -67.15, z: 105.1, req: 'b_bot_3' },
  { id: 'r_in_top', team: 'red', lane: 'top', x: 65.6, z: -106.7, req: 'r_top_3' },
  { id: 'r_in_mid', team: 'red', lane: 'mid', x: 70.9, z: -73.0, req: 'r_mid_3' },
  { id: 'r_in_bot', team: 'red', lane: 'bot', x: 105.8, z: -66.45, req: 'r_bot_3' },
];

export const NEXUS_DEFS = [
  { id: 'blue_nexus', team: 'blue', x: -100.0, z: 97.9, hp: 5500 },
  { id: 'red_nexus', team: 'red', x: 99.4, z: -99.4, hp: 5500 },
];

export const FOUNTAIN_POS = {
  blue: { x: -116.2, z: 116.2 },
  red: { x: 116.2, z: -116.2 },
};

// Exact 0.5m (37x37) ground height grids sampled directly from summoners_rift.glb around Blue (-123..-105, 105..123) and Red (105..123, -123..-105) fountains
const FOUNTAIN_H_GRID_N = 37;
const BLUE_H_B64 = 'dnFtaGRfWlRLPS8hEwUAAQEBAQEBAQEBAAAAAAAAAAAAAAAAAIB7d3JuaWNVRzksHhEEAAABAQEBAQEBAQEBAAAAAAAAAAAAAAB6dnJvb29lV0k8LyIUCQgHAgABAQEBAQEBAQEAAAAAAAAAAAAAdnZ1dXV1a1xOQDIkFg0MCwoJBgEBAQEBAQEBAQAAAAAAAAAAAHx8fHx7e3JoX1ZNQTMlFQ4NDQwLCwEBAQEBAQEBAAAAAAAAAACCgoKCgoF3bGFWTUQ7ODY1JhQNDAsLAwEBAQEBAQEBAAAAAAAAhoaGhYWEgHxzX1BFPDo4NzU0MiQMCwsGAAEBAQEBAQEAAAAAAIeHhoWFg397eHNva2dWOjk4NjQzLgwLCwgAAQEBAQEBAAAAAACIh4aFhIN/e3dzb2tnZ2ZlUzg3NTMxEQwLCQAAAQEBAQEAAAAAh4aGhYWGhoaBfHdyaGdmZWVkXDc1MzEaDAsKAgABAQEBAQAAAJCQkZGVl5SQjpCRkpGIbWhnZmVkODY0MScMCwoAAQEBAQEBAACcnZ+jp6iloZ6al5iWlJGPeWhnZmVFNzUyLgwKBgABAQEBAQAAqKyws7S1tbe6vL+7p5qXlZKOaGhnZlM4NTIgCwoDAAEBAQEBALi6u72+v7+/v8DDxMXDtaGYlZFzaGdnWzc0MBIKCQABAQEBAQG6vL7A29zd3tza18nIyMfFr5qXlIJoZ2ZLNjMvCgkIAAEBAQEBssvb3Nzc3d7f4OHh4dzRyse9nJmWjWhnZjs0MS4JCAQBAQEBAdvc3Nzc3d7f4OHh4eHh4drLyMSnmpWAZ2ZlNjMwIQgHAAEBAQHc3d3d3d3e3+Dh4eHh4eHh4czJxaeYk3NnZlo0MS4IBwMBAQEB3d3d3d3d3t/g4eHh4eHh4eHh08jCm5aRaGdlSTIvGQgHAAEBAd7e3t7e3t7f4OHh4eHh4eHh4eHMxb+ZlI5oZmQzLywJBwABAQHe3t7e3t7f4OHh4eHh4eHh4eHh4MnDs5eSeGdlNTAsCwgFAAEB39/f39/f3+Dh4eHh4eHh4eHh4eHVx8CjlY9nZksyLQ4JBwABAd/f39/f39/g4eHh4eHh4eHh4eHh4czEtZeRaGZkNC4nCwgCAAHg4ODg4ODg4eHh4eHh4eHh4eHh4eHVx7+Yk21nZTYwKw0KBQAB4ODg4ODg4OHh4eHh4eHh4eHh4eHh28jCmZWHZ2ZGMiwOCwYBAeDg4OHh4eDh4eHh4eHh4eHh4eHh4eHKxKCWkmhnSjMuDwsGAQHg4OHh4eHh4eHh4eHh4eHh4eHh4eHhy8WulpJpaE41LxAMBwEB4OHh4eHh4eHh4eHh4eHh4eHh4eHh4cvGtJeTaWpRNjARDQcBAeHh4eHh4eHh4eHh4eHh4eHh4eHh4eHJx7aXlGlrUzgxEk0+Ulrh4eHh4eHh4eHh4eHh4eHh4eHh4eHhyMe3l5Rpa1VfaXNzeoeP4eHh4eHh4eHh4eHh4eHh4eHh4eHh4cbGuJeVZ2hOWWNueLO8xOHh4eHh4eHh4eHh4eHh4eHh4eHh4eHExLubmGdjQ1JdaHPo20jh4eHh4eHh4eHh4eHh4eHh4eHh4eHhwsC9oJNoXkRDSlJe49VA4eHh4eHh4eHh4eHh4eHh4eHh4eHhxr+8uKSNac5FO5wzTtrP6eHh4eHh4eHh4eHh4eHh4eHh4eHh4b66t7SjiOtURz3nJtDf5erU3uHh4eHh4eHh4eHh4eHh4eHh4eG/urWwnJrpVEc9fdOxydje4dDa4eHh4eHh4eHh4eHh4eHh4eHIw7eqnoic6U9FRcHck7DC0g==';
const RED_H_B64 = 'VlZaY2djXVu2XV9gALS0tLS1tLS0tLS0tLS0tLS1tbSuoJSGtHJzc3h5dXZ3eHl5ubW0tLS0tLS0tLS0tLS0tLS0tbS0tLSnoqaNjo6Pj5CRkpKTkwC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tbm6pqampaeoqaqqq6yWtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLW5ur29vby+v8DBwwAAtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1uLkAAAAAAE5aZnF9ibS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tbi4FiIuOkVRXGhzf4q0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLW3txUhLTlFUV1pdYKktLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS1trbDICw4RFBcaHS3jrS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLW1Ex8rN0NPW2eflY60tLS0tLS0tLS0tLS0tLS1tbW1tbS0tLS0tRIeKqCIfXlxdYGOtLS0tLS0tLS0tLS0tLS0tba2tra2tbW0tLRyXFhUUlBbZ3OBjbS0tLS0tLS0tLS0tLS0tLW2t7e3t7e2tbS0MiolKzZBTV1ofYm0tLS0tLS0tLS0tLS0tLS1tre4uLi3t7a1tA0MFB8rNEBcXnCFqrS0tLS0tLS0tLS0tLS0tba3uLm5uLe3trUIDBEWHykyXF5fgou0tLS0tLS0tLS0tLS0tba3uLm5ubm4t7e2CgwQFRoiK0RdWn2JtLS0tLS0tLS0tLS0tLW2tre4ubm5ubi3tgoMDhMWKC0yW1hUf4u0tLS0tLS0tLS0tLS0tba3uLi5ubm5uLcIDAgRESQxMjxYVGyCjbS0tLS0tLS0tLS0tLW1tre4uLi5ubm4Ag0IDwwJMTExWFZUe4WYtLS0tLS0tLS0tLS0tba3t7e4uLm5twENBwIOCxIyMjFYV1R+h5W0tLS0tLS0tLS0tLS1tra3t7i4uKoBAgoFCQwJMDIyMVhWWH6HjrS0tLS0tLS0tLS0tbW2tra3taeaAQEJCQMOCwc0MjE9WFZTfIOKp7S0tLS0tLS0tLS1tbW2saGQjAEBAQ4IAg0LCDY0MkhXVFJ5f4aKja60tLS0tLS0tKqmqJaFgoEBAQEBDAcBDgwJNzUyOlZUVGN8f4KFiY2MjIyLiYWIiot5d3Z1AQEBAQYMBgEPDQo3NDEwV1dXV1ZueXx/f39/fnp3c3BubGtqaQEBAQEBCAwGAhANCTQyLy9AWVlXVVRSUVVcZVtUV1pdX19fXl0BAQEBAQEKDAYBDwsIMjEwMC88TlhXVVRSUVBPTkxMT1FRUVFRAAEBAQEBAQsNBwIOCgcKMjIyMC4rKTxGSk1QS0M7PUBERERERAAAAQEBAQEBBw0IAg0KCAcQMTIwLiwqKikoKCYoLC8zNjc3NzgAAAABAQEBAQEBDgkDBw0LCggGCx0wLi4tLS0rKSgmJikqKiorAAAAAAEBAQEBAQEOCgcDBQ8NCwkGBAMCAgICBAkOEhccHBweIQAAAAAAAQEBAQEBAQMNCgYDAQUKCwkHBwYGBQUGBwgJDhASFRgAAAAAAAABAQEBAQEBAQMMCAcGBAMBAwMDBAUFBAUGBwgICQwPAAAAAAAAAAABAQEBAQEBAQIGCQgGBAMDAgIBAQEBAgMEBASNBgAAAAAAAAAAAAEBAQEBAQEBAQEBAgQFBAMCAgEBAQEBAQGYlYsAAAAAAAAAAAAAAAEBAQEBAQEBAQEBAQAAAAAAAFhPRjyboJyOAAAAAAAAAAAAAAAAAAEBAQEBAQEBAQAAAAAAaWEAAKybl52ckg==';

const _decodeB64Bytes = (b64) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const BLUE_H_BYTES = _decodeB64Bytes(BLUE_H_B64);
const RED_H_BYTES = _decodeB64Bytes(RED_H_B64);

function sampleFountainHeightGrid(grid, x0, z0, x, z) {
  const fx = Math.max(0, Math.min(FOUNTAIN_H_GRID_N - 1.0001, (x - x0) * 2));
  const fz = Math.max(0, Math.min(FOUNTAIN_H_GRID_N - 1.0001, (z - z0) * 2));
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const i00 = iz * FOUNTAIN_H_GRID_N + ix;
  const h00 = grid[i00];
  const h10 = grid[i00 + 1];
  const h01 = grid[i00 + FOUNTAIN_H_GRID_N];
  const h11 = grid[i00 + FOUNTAIN_H_GRID_N + 1];
  const hx0 = h00 + (h10 - h00) * tx;
  const hx1 = h01 + (h11 - h01) * tx;
  return (hx0 + (hx1 - hx0) * tz) * 0.01;
}

// Solid structure colliders (Turrets, Inhibs, Nexuses act as impassable solid walls!)
let _solidStructures = [];
export function setSolidStructures(list) {
  _solidStructures = Array.isArray(list) ? list : [];
}

export function raycastSolidStructures(origin, dir, maxRange, skipTeamForEnemyTarget = null) {
  let bestT = maxRange;
  let hitStruct = null;
  for (const st of _solidStructures) {
    if (!st.alive) continue;
    // Allow enemy target raycast in game.js to handle damageable enemy structures separately
    if (skipTeamForEnemyTarget && st.team !== skipTeamForEnemyTarget) continue;
    const rad = st.solidRadius || st.radius || 2.45;
    const height = st.isTurret ? 10.5 : st.isNexus ? 6.5 : 4.0;
    const ox = origin.x - st.pos.x;
    const oz = origin.z - st.pos.z;
    const a = dir.x * dir.x + dir.z * dir.z;
    if (a < 1e-6) continue;
    const b = 2 * (ox * dir.x + oz * dir.z);
    const c = ox * ox + oz * oz - rad * rad;
    const disc = b * b - 4 * a * c;
    if (disc < 0) continue;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t > 0.05 && t < bestT) {
      const hy = origin.y + dir.y * t;
      if (hy >= -0.2 && hy <= height) {
        bestT = t;
        hitStruct = st;
      }
    }
  }
  return hitStruct ? bestT : null;
}

export function getGroundHeight(x, z) {
  if (x >= -123.0 && x <= -105.0 && z >= 105.0 && z <= 123.0) {
    return sampleFountainHeightGrid(BLUE_H_BYTES, -123.0, 105.0, x, z);
  }
  if (x >= 105.0 && x <= 123.0 && z >= -123.0 && z <= -105.0) {
    return sampleFountainHeightGrid(RED_H_BYTES, 105.0, -123.0, x, z);
  }
  return 0;
}

function getFountainAlcoveTeam(x, z) {
  if (x < -110.5 && z > 110.5) {
    const d = (-x + z) * 0.5;
    const p = (x + z) * 0.5;
    const cx = -116.8;
    const cz = 116.8;
    const inFrontCorridor = d >= 113.5 && d <= 116.2 && Math.abs(p) <= 2.60;
    const inDaisCircle = d >= 114.2 && Math.hypot(x - cx, z - cz) <= 4.8;
    if (inFrontCorridor || inDaisCircle) return { team: 'blue', d, p, cx, cz };
  }
  if (x > 110.5 && z < -110.5) {
    const d = (x - z) * 0.5;
    const p = (x + z) * 0.5;
    const cx = 116.8;
    const cz = -116.8;
    const inFrontCorridor = d >= 113.5 && d <= 116.2 && Math.abs(p) <= 2.60;
    const inDaisCircle = d >= 114.2 && Math.hypot(x - cx, z - cz) <= 4.8;
    if (inFrontCorridor || inDaisCircle) return { team: 'red', d, p, cx, cz };
  }
  return null;
}

function resolveFountainAlcoveCollision(pos, radius = 0.75) {
  const alc = getFountainAlcoveTeam(pos.x, pos.z);
  if (!alc) return false;
  const maxDaisR = Math.max(0.8, 4.15 - radius);
  // Open front entry connecting stairs seamlessly onto the upper dais
  if (alc.d < 115.8 && Math.abs(alc.p) <= 2.60) {
    return true;
  }
  const dx = pos.x - alc.cx;
  const dz = pos.z - alc.cz;
  const dist = Math.hypot(dx, dz);
  if (dist > maxDaisR) {
    pos.x = alc.cx + (dx / dist) * maxDaisR;
    pos.z = alc.cz + (dz / dist) * maxDaisR;
  }
  return true;
}

export function getBrushIdAt(x, z) {
  for (const b of BRUSH_ZONES) {
    if (Math.abs(x - b.x) <= b.rx && Math.abs(z - b.z) <= b.rz) {
      return b.id;
    }
  }
  return null;
}

export function worldToWallLocal(dx, dz, yaw = 0) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    lx: dx * c - dz * s,
    lz: dx * s + dz * c,
  };
}

export function wallLocalToWorld(lx, lz, yaw = 0) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    dx: lx * c + lz * s,
    dz: -lx * s + lz * c,
  };
}

export function isPointInsideWall(x, z, radius = 0.7, dynamicWalls = [], y = 0) {
  if (Math.abs(x) > MAP_HALF - radius || Math.abs(z) > MAP_HALF - radius) return true;
  if (y < 3.2) {
    const alc = getFountainAlcoveTeam(x, z);
    if (alc) {
      const maxDaisR = Math.max(0.8, 4.15 - radius);
      if (!(alc.d < 115.8 && Math.abs(alc.p) <= 2.60) && Math.hypot(x - alc.cx, z - alc.cz) > maxDaisR) {
        return true;
      }
    } else if (
      isWorldPointSolid(x, z) ||
      isWorldPointSolid(x + radius * 0.7, z) ||
      isWorldPointSolid(x - radius * 0.7, z) ||
      isWorldPointSolid(x, z + radius * 0.7) ||
      isWorldPointSolid(x, z - radius * 0.7)
    ) {
      return true;
    }
  }
  for (const st of _solidStructures) {
    if (!st.alive) continue;
    const stH = st.isTurret ? 10.5 : st.isNexus ? 6.5 : 4.0;
    if (y >= stH) continue;
    const minD = (st.solidRadius || st.radius || 2.45) + radius;
    const dx = x - st.pos.x;
    const dz = z - st.pos.z;
    if (dx * dx + dz * dz < minD * minD) return true;
  }
  for (const dw of dynamicWalls) {
    if (!dw || !dw.solid) continue;
    const wallH = dw.height ?? 5.0;
    if (y >= wallH) continue;
    const { lx, lz } = worldToWallLocal(x - dw.x, z - dw.z, dw.yaw || 0);
    const hw = (dw.width || 0) * 0.5;
    const hd = dw.halfDepth ?? (dw.solid ? 0.95 : 0.65);
    if (Math.abs(lx) < hw + radius && Math.abs(lz) < hd + radius) {
      return true;
    }
  }
  return false;
}

export function resolveCircleCollisions(pos, radius = 0.75, dynamicWalls = [], prevPos = null) {
  const py = pos.y || 0;
  const isUnderground = py < -5.0;
  const inFountainAlcove = !isUnderground && py < 3.2 && resolveFountainAlcoveCollision(pos, radius);
  if (!inFountainAlcove && !isUnderground) {
    const mapBound = 117.6 - radius;
    pos.x = Math.max(-mapBound, Math.min(mapBound, pos.x));
    pos.z = Math.max(-mapBound, Math.min(mapBound, pos.z));
  }

  if (!isUnderground && py < 3.2) {
    if (!inFountainAlcove) {
      resolveNavGridCollision(pos, radius);
    }

    // Solid cylindrical wall collision for all alive Turrets, Inhibs & Nexuses (impossible to walk through!)
    for (const st of _solidStructures) {
      if (!st.alive) continue;
      const minD = (st.solidRadius || st.radius || 2.45) + radius;
      const dx = pos.x - st.pos.x;
      const dz = pos.z - st.pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD) {
        const d = Math.sqrt(dSq);
        if (d > 1e-4) {
          pos.x = st.pos.x + (dx / d) * minD;
          pos.z = st.pos.z + (dz / d) * minD;
        } else {
          pos.x = st.pos.x + minD;
        }
      }
    }
  }

  for (const dw of dynamicWalls) {
    if (!dw || !dw.solid) continue;
    const minY = dw.baseY ?? 0;
    const wallH = dw.height ?? 5.0;
    if (py < minY - 0.1 || py >= minY + wallH) continue;
    const yaw = dw.yaw || 0;
    const local = worldToWallLocal(pos.x - dw.x, pos.z - dw.z, yaw);
    let lx = local.lx;
    let lz = local.lz;
    const hw = (dw.width || 0) * 0.5;
    const hd = dw.halfDepth ?? 0.95;
    const extX = hw + radius;
    const extZ = hd + radius;
    const penX = extX - Math.abs(lx);
    const penZ = extZ - Math.abs(lz);

    let prevLocal = null;
    let crossedCenterPlane = false;
    if (prevPos) {
      prevLocal = worldToWallLocal(prevPos.x - dw.x, prevPos.z - dw.z, yaw);
      if (
        prevLocal.lz * lz <= 0 &&
        Math.abs(lx) < extX &&
        Math.abs(prevLocal.lx) < extX
      ) {
        crossedCenterPlane = true;
      }
    }

    if (penX > 0 && penZ > 0) {
      if (crossedCenterPlane) {
        const sideSign = prevLocal.lz !== 0 ? Math.sign(prevLocal.lz) : (lz < 0 ? -1 : 1);
        lz = sideSign * extZ;
      } else if (penX < penZ) {
        lx = (lx >= 0 ? 1 : -1) * extX;
      } else {
        lz = (lz >= 0 ? 1 : -1) * extZ;
      }
      const wOff = wallLocalToWorld(lx, lz, yaw);
      pos.x = dw.x + wOff.dx;
      pos.z = dw.z + wOff.dz;
    } else if (crossedCenterPlane) {
      const sideSign = prevLocal.lz !== 0 ? Math.sign(prevLocal.lz) : (lz < 0 ? -1 : 1);
      lz = sideSign * extZ;
      const wOff = wallLocalToWorld(lx, lz, yaw);
      pos.x = dw.x + wOff.dx;
      pos.z = dw.z + wOff.dz;
    }
  }

  pos.x = Math.max(-MAP_HALF + radius, Math.min(MAP_HALF - radius, pos.x));
  pos.z = Math.max(-MAP_HALF + radius, Math.min(MAP_HALF - radius, pos.z));
}

export function resolveSweptWallCollisions(prevX, prevZ, pos, radius = 0.75, dynamicWalls = []) {
  if (!pos) return { hitSolidWall: false };
  const targetX = pos.x;
  const targetZ = pos.z;
  const py = pos.y || 0;
  const totalDx = targetX - prevX;
  const totalDz = targetZ - prevZ;
  const dist = Math.hypot(totalDx, totalDz);
  if (!Number.isFinite(dist)) {
    pos.x = prevX;
    pos.z = prevZ;
    return { hitSolidWall: false };
  }

  const maxStep = 0.35;
  const steps = Math.min(240, Math.max(1, Math.ceil(dist / maxStep)));
  const stepDx = totalDx / steps;
  const stepDz = totalDz / steps;

  let curX = prevX;
  let curZ = prevZ;
  let hitSolidWall = false;

  for (let i = 0; i < steps; i++) {
    const nextX = curX + stepDx;
    const nextZ = curZ + stepDz;
    // Use a fresh plain step object per iteration to prevent V8 JIT store-load aliasing on THREE.Vector3
    const stepPos = { x: nextX, y: py, z: nextZ };
    const prevStep = { x: curX, z: curZ };
    resolveCircleCollisions(stepPos, radius, dynamicWalls, prevStep);
    const corrSq = (stepPos.x - nextX) * (stepPos.x - nextX) + (stepPos.z - nextZ) * (stepPos.z - nextZ);
    if (corrSq > 1e-6) {
      hitSolidWall = true;
    }
    curX = stepPos.x;
    curZ = stepPos.z;
  }

  pos.x = curX;
  pos.z = curZ;
  return { hitSolidWall };
}

export function buildGroundTextureAndMinimap() {
  if (_cachedGroundAndMini) return _cachedGroundAndMini;
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  const toPx = (v) => ((v + MAP_HALF) / (MAP_HALF * 2)) * size;
  const toSc = (v) => (v / (MAP_HALF * 2)) * size;

  ctx.fillStyle = '#244128';
  ctx.fillRect(0, 0, size, size);

  const gRng = mulberry32(60413);
  for (let i = 0; i < 680; i++) {
    ctx.fillStyle = i % 3 === 0 ? 'rgba(24,50,30,0.38)' : i % 2 === 0 ? 'rgba(56,88,43,0.30)' : 'rgba(72,102,52,0.20)';
    ctx.beginPath();
    ctx.arc(gRng() * size, gRng() * size, 6 + gRng() * 22, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(18,32,20,0.28)' : 'rgba(98,128,74,0.20)';
    ctx.fillRect(gRng() * size, gRng() * size, 1.5 + gRng() * 2.5, 1.5 + gRng() * 2.5);
  }

  // Diagonal River (Top-Left Baron -> Bottom-Right Dragon in true North-up coords!)
  ctx.strokeStyle = '#144459';
  ctx.lineWidth = toSc(25);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(toPx(-115), toPx(-115));
  ctx.lineTo(toPx(115), toPx(115));
  ctx.stroke();

  ctx.strokeStyle = '#1e5e78';
  ctx.lineWidth = toSc(15);
  ctx.beginPath();
  ctx.moveTo(toPx(-115), toPx(-115));
  ctx.lineTo(toPx(115), toPx(115));
  ctx.stroke();

  // Lanes (Blue bottom-left (-102,+102) -> Red top-right (+102,-102))
  ctx.strokeStyle = '#5a513e';
  ctx.lineWidth = toSc(16);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(toPx(-102), toPx(102));
  ctx.lineTo(toPx(-102), toPx(-102));
  ctx.lineTo(toPx(102), toPx(-102));
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(toPx(-102), toPx(102));
  ctx.lineTo(toPx(102), toPx(102));
  ctx.lineTo(toPx(102), toPx(-102));
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(toPx(-102), toPx(102));
  ctx.lineTo(toPx(102), toPx(-102));
  ctx.stroke();

  ctx.strokeStyle = 'rgba(136,124,102,0.34)';
  ctx.lineWidth = toSc(10);
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(toPx(-102), toPx(102));
  ctx.lineTo(toPx(102), toPx(-102));
  ctx.stroke();
  ctx.setLineDash([]);

  // Base Stone Plazas (Blue bottom-left, Red top-right)
  ctx.fillStyle = '#2f3d52';
  ctx.beginPath();
  ctx.arc(toPx(-100), toPx(100), toSc(30), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3f2c39';
  ctx.beginPath();
  ctx.arc(toPx(100), toPx(-100), toSc(30), 0, Math.PI * 2);
  ctx.fill();

  // Brush floor darkening
  ctx.fillStyle = '#1a4c21';
  for (const b of BRUSH_ZONES) {
    ctx.fillRect(toPx(b.x - b.rx), toPx(b.z - b.rz), toSc(b.rx * 2), toSc(b.rz * 2));
  }

  const mini = document.createElement('canvas');
  mini.width = 210;
  mini.height = 210;
  const mctx = mini.getContext('2d');
  // True North-up (NO vertical mirror!)
  mctx.drawImage(c, 0, 0, 210, 210);
  mctx.fillStyle = '#142218';
  for (const w of WALL_BOXES) {
    const mx = ((w.x - w.w / 2 + MAP_HALF) / (MAP_HALF * 2)) * 210;
    const mz = ((w.z - w.d / 2 + MAP_HALF) / (MAP_HALF * 2)) * 210;
    mctx.fillRect(mx, mz, (w.w / (MAP_HALF * 2)) * 210, (w.d / (MAP_HALF * 2)) * 210);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _cachedGroundAndMini = { groundTex: tex, minimapBase: mini };
  return _cachedGroundAndMini;
}

function buildBaseArch(parent, cx, cz, rotY, stoneColor, accentColor) {
  const grp = new THREE.Group();
  const stoneMat = new THREE.MeshLambertMaterial({ color: stoneColor });
  const accMat = new THREE.MeshBasicMaterial({ color: accentColor });

  const pillarL = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8.0, 2.6), stoneMat);
  pillarL.position.set(-4.8, 4.0, 0);
  const pillarR = pillarL.clone();
  pillarR.position.x = 4.8;
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(12.6, 1.8, 2.8), stoneMat);
  lintel.position.set(0, 8.6, 0);
  const rune = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.45, 3.0), accMat);
  rune.position.set(0, 8.6, 0);

  grp.add(pillarL, pillarR, lintel, rune);
  grp.position.set(cx, 0, cz);
  grp.rotation.y = rotY;
  parent.add(grp);
}

export function createRiftEnvironmentMap(renderer) {
  if (!renderer) return null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();

    // Sunlit atmospheric sky sphere for rich PBR IBL metallic reflections!
    const geo = new THREE.SphereGeometry(40, 24, 16);
    const pos = geo.attributes.position;
    const cols = [];
    const skyTop = new THREE.Color(0x1f5c96);
    const skyHor = new THREE.Color(0xbce2f5);
    const groundCol = new THREE.Color(0x28472e);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 40;
      const c = y >= 0
        ? skyHor.clone().lerp(skyTop, Math.pow(y, 0.65))
        : skyHor.clone().lerp(groundCol, Math.min(1, Math.pow(-y, 0.45) * 1.2));
      cols.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    envScene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

    // Bright warm sun specular hotspot + cool cyan bounce hotspot
    const sunBulb = new THREE.Mesh(new THREE.SphereGeometry(5.5, 14, 12), new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
    sunBulb.position.set(16, 26, -12);
    const rimBulb = new THREE.Mesh(new THREE.SphereGeometry(4.5, 12, 10), new THREE.MeshBasicMaterial({ color: 0x67e8f9 }));
    rimBulb.position.set(-18, 12, 16);
    envScene.add(sunBulb, rimBulb);

    const rt = pmrem.fromScene(envScene, 0.035);
    pmrem.dispose();
    return rt.texture;
  } catch {
    return null;
  }
}

function isSafeSolidIslandSpot(x, z, clearance = 1.6) {
  if (Math.abs(x) >= 113.5 || Math.abs(z) >= 113.5) return false;
  if (!isWorldPointSolid(x, z)) return false;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    if (!isWorldPointSolid(x + ca * clearance, z + sa * clearance)) return false;
    if (!isWorldPointSolid(x + ca * clearance * 0.5, z + sa * clearance * 0.5)) return false;
  }
  for (const b of BRUSH_ZONES) {
    if (Math.abs(x - b.x) <= b.rx + 1.5 && Math.abs(z - b.z) <= b.rz + 1.5) return false;
  }
  for (const c of JUNGLE_CAMP_DEFS) {
    if (Math.hypot(x - c.x, z - c.z) < 8.5) return false;
  }
  for (const t of TURRET_DEFS) {
    if (Math.hypot(x - t.x, z - t.z) < 6.5) return false;
  }
  for (const inh of INHIB_DEFS) {
    if (Math.hypot(x - inh.x, z - inh.z) < 6.5) return false;
  }
  for (const nx of NEXUS_DEFS) {
    if (Math.hypot(x - nx.x, z - nx.z) < 9.0) return false;
  }
  for (const fp of Object.values(FOUNTAIN_POS)) {
    if (Math.hypot(x - fp.x, z - fp.z) < 12.5) return false;
  }
  return true;
}

function buildHollowWallPatches(scene, fTex, graphicsQuality) {
  const N = NAV_GRID_SIZE;
  const deep1 = new Uint8Array(N * N);
  const deep2 = new Uint8Array(N * N);
  const buttresses = [];

  for (let iz = 2; iz <= N - 3; iz++) {
    for (let ix = 2; ix <= N - 3; ix++) {
      if (!isNavCellSolid(ix, iz)) continue;
      let allSolid = true;
      for (let dz = -1; dz <= 1 && allSolid; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!isNavCellSolid(ix + dx, iz + dz)) {
            allSolid = false;
            break;
          }
        }
      }
      if (allSolid) {
        deep1[iz * N + ix] = 1;
      } else {
        let pw = isNavCellSolid(ix - 1, iz) ? 0 : 0.52;
        let pe = isNavCellSolid(ix + 1, iz) ? 0 : 0.52;
        let pn = isNavCellSolid(ix, iz - 1) ? 0 : 0.52;
        let ps = isNavCellSolid(ix, iz + 1) ? 0 : 0.52;
        if (!isNavCellSolid(ix - 1, iz - 1)) { pw = Math.max(pw, 0.35); pn = Math.max(pn, 0.35); }
        if (!isNavCellSolid(ix + 1, iz - 1)) { pe = Math.max(pe, 0.35); pn = Math.max(pn, 0.35); }
        if (!isNavCellSolid(ix - 1, iz + 1)) { pw = Math.max(pw, 0.35); ps = Math.max(ps, 0.35); }
        if (!isNavCellSolid(ix + 1, iz + 1)) { pe = Math.max(pe, 0.35); ps = Math.max(ps, 0.35); }
        const w = 1 - pw - pe;
        const d = 1 - pn - ps;
        if (w >= 0.14 && d >= 0.14) {
          buttresses.push({
            cx: -NAV_HALF + ix + pw + w * 0.5,
            cz: -NAV_HALF + iz + pn + d * 0.5,
            w,
            d,
          });
        }
      }
    }
  }

  // Deep inner ring (>= 2 cells inside solid terrain) fills up to y = 3.0; outer ring (1 cell inside) steps at y = 1.9
  for (let iz = 3; iz <= N - 4; iz++) {
    for (let ix = 3; ix <= N - 4; ix++) {
      if (!deep1[iz * N + ix]) continue;
      let allDeep1 = true;
      for (let dz = -1; dz <= 1 && allDeep1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!deep1[(iz + dz) * N + (ix + dx)]) {
            allDeep1 = false;
            break;
          }
        }
      }
      if (allDeep1) deep2[iz * N + ix] = 1;
    }
  }

  const buildGreedyBoxes = (mask, yMin, yTop) => {
    const visited = new Uint8Array(N * N);
    const geos = [];
    const height = yTop - yMin;
    const yCenter = (yMin + yTop) * 0.5;
    for (let iz = 2; iz <= N - 3; iz++) {
      for (let ix = 2; ix <= N - 3; ix++) {
        const idx = iz * N + ix;
        if (!mask[idx] || visited[idx]) continue;
        let w = 1;
        while (ix + w <= N - 3 && mask[iz * N + ix + w] && !visited[iz * N + ix + w]) {
          w++;
        }
        let h = 1;
        outer: while (iz + h <= N - 3) {
          const rowOff = (iz + h) * N;
          for (let dx = 0; dx < w; dx++) {
            if (!mask[rowOff + ix + dx] || visited[rowOff + ix + dx]) break outer;
          }
          h++;
        }
        for (let dz = 0; dz < h; dz++) {
          const rowOff = (iz + dz) * N;
          for (let dx = 0; dx < w; dx++) {
            visited[rowOff + ix + dx] = 1;
          }
        }
        const box = new THREE.BoxGeometry(w, height, h);
        box.translate(-NAV_HALF + ix + w * 0.5, yCenter, -NAV_HALF + iz + h * 0.5);
        geos.push(box);
      }
    }
    return geos;
  };

  // 1. Stepped interior obsidian-slate rock cores (Ring 1 y=-1.2..1.9, Ring 2 deep y=-1.2..3.0)
  const coreGeos = [
    ...buildGreedyBoxes(deep1, -1.2, 1.9),
    ...buildGreedyBoxes(deep2, -1.2, 3.0),
  ];

  const obsidianMat = new THREE.MeshStandardMaterial({
    map: fTex.obsidian,
    color: 0x9eb2a7,
    roughness: 0.90,
    metalness: 0.06,
  });

  if (coreGeos.length > 0) {
    const mergedCoreGeo = mergeGeometries(coreGeos, false);
    for (const g of coreGeos) g.dispose();
    if (mergedCoreGeo) {
      const coreMesh = new THREE.Mesh(mergedCoreGeo, obsidianMat);
      coreMesh.receiveShadow = graphicsQuality !== 'low';
      coreMesh.matrixAutoUpdate = false;
      coreMesh.updateMatrix();
      scene.add(coreMesh);
    }
  }

  // 2. Stepped/tapered dark-slate cliff-skirt buttresses (y = -1.0 .. 1.25, >= 0.52m inset from walkable cells)
  if (buttresses.length > 0) {
    const rawButtress = new THREE.CylinderGeometry(0.36, Math.SQRT1_2, 2.25, 4, 1);
    rawButtress.rotateY(Math.PI / 4);
    const buttressGeo = rawButtress.toNonIndexed();
    rawButtress.dispose();
    buttressGeo.computeVertexNormals();

    const buttressMat = new THREE.MeshStandardMaterial({
      map: fTex.obsidian,
      color: 0xa6bbb0,
      roughness: 0.88,
      metalness: 0.06,
    });
    const buttressInst = new THREE.InstancedMesh(buttressGeo, buttressMat, buttresses.length);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    const bRng = mulberry32(41779);
    for (let i = 0; i < buttresses.length; i++) {
      const b = buttresses[i];
      dummy.position.set(b.cx, 0.125, b.cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w, 1, b.d);
      dummy.updateMatrix();
      buttressInst.setMatrixAt(i, dummy.matrix);
      const shade = 0.86 + bRng() * 0.24;
      tint.setRGB(shade, shade * 1.03, shade * 0.98);
      buttressInst.setColorAt(i, tint);
    }
    buttressInst.instanceMatrix.needsUpdate = true;
    if (buttressInst.instanceColor) buttressInst.instanceColor.needsUpdate = true;
    buttressInst.receiveShadow = graphicsQuality !== 'low';
    buttressInst.matrixAutoUpdate = false;
    buttressInst.updateMatrix();
    scene.add(buttressInst);
  }

  // 3. Dark-fantasy stone border cliffs around |x|, |z| >= 117.8 (carved clear of Blue (-x,+z) & Red (+x,-z) Fountain Alcoves)
  const borderCliffGeos = [];
  for (const [bx, bz, bw, bd] of [
    [-9.6, -121.0, 229.2, 6.4],  // North: x = -124.2 .. +105.0 (clears Red Fountain)
    [9.6, 121.0, 229.2, 6.4],    // South: x = -105.0 .. +124.2 (clears Blue Fountain)
    [-121.0, -9.6, 6.4, 229.2],  // West:  z = -124.2 .. +105.0 (clears Blue Fountain)
    [121.0, 9.6, 6.4, 229.2],    // East:  z = -105.0 .. +124.2 (clears Red Fountain)
  ]) {
    const cg = new THREE.BoxGeometry(bw, 4.4, bd);
    cg.translate(bx, 1.0, bz);
    borderCliffGeos.push(cg);
  }
  const mergedBorderGeo = mergeGeometries(borderCliffGeos, false);
  for (const g of borderCliffGeos) g.dispose();
  if (mergedBorderGeo) {
    const borderCliffMesh = new THREE.Mesh(mergedBorderGeo, obsidianMat);
    borderCliffMesh.receiveShadow = graphicsQuality !== 'low';
    borderCliffMesh.matrixAutoUpdate = false;
    borderCliffMesh.updateMatrix();
    scene.add(borderCliffMesh);
  }

  // Sculpted jagged border cliff crags tucked cleanly outside walkable perimeter (excluding Fountain Alcoves)
  const cragCoords = [];
  for (let d = -114; d <= 114; d += 8) {
    for (const [cx, cz] of [[d, -120.2], [d, 120.2], [-120.2, d], [120.2, d]]) {
      if ((cx < -103 && cz > 103) || (cx > 103 && cz < -103)) continue;
      cragCoords.push([cx, cz]);
    }
  }
  const cragGeoRaw = new THREE.CylinderGeometry(1.0, 2.2, 5.0, 5, 1);
  const cragGeo = cragGeoRaw.toNonIndexed();
  cragGeoRaw.dispose();
  cragGeo.computeVertexNormals();
  const cragInst = new THREE.InstancedMesh(cragGeo, obsidianMat, cragCoords.length);
  const cDummy = new THREE.Object3D();
  const cRng = mulberry32(55213);
  for (let i = 0; i < cragCoords.length; i++) {
    const [cx, cz] = cragCoords[i];
    const hScale = 0.78 + cRng() * 0.45;
    const xzScale = 0.65 + cRng() * 0.20;
    cDummy.position.set(cx + (cRng() - 0.5) * 0.5, -1.0 + 2.5 * hScale, cz + (cRng() - 0.5) * 0.5);
    cDummy.rotation.set(0, cRng() * Math.PI * 2, 0);
    cDummy.scale.set(xzScale, hScale, xzScale);
    cDummy.updateMatrix();
    cragInst.setMatrixAt(i, cDummy.matrix);
  }
  cragInst.instanceMatrix.needsUpdate = true;
  cragInst.matrixAutoUpdate = false;
  cragInst.updateMatrix();
  scene.add(cragInst);
}

function buildDarkFantasyCliffProps(scene, fTex, graphicsQuality) {
  const rng = mulberry32(71339);
  const treeSpots = [];
  const rootSpots = [];
  const brazierSpots = [];

  for (let gx = -108; gx <= 108; gx += 10) {
    for (let gz = -108; gz <= 108; gz += 10) {
      const x = gx + (rng() - 0.5) * 4.5;
      const z = gz + (rng() - 0.5) * 4.5;
      if (isSafeSolidIslandSpot(x, z, 1.85)) {
        treeSpots.push({ x, z, scale: 0.85 + rng() * 0.42, rot: rng() * Math.PI * 2, tilt: (rng() - 0.5) * 0.14 });
      } else if (isSafeSolidIslandSpot(x, z, 1.65) && rootSpots.length < 36) {
        rootSpots.push({ x, z, scale: 0.65 + rng() * 0.30, rot: rng() * Math.PI * 2 });
      }
    }
  }

  // Pick solid cliff island overlooks for flickering iron rune-braziers
  for (let gx = -104; gx <= 104; gx += 14) {
    for (let gz = -104; gz <= 104; gz += 14) {
      const x = gx + (rng() - 0.5) * 3.0;
      const z = gz + (rng() - 0.5) * 3.0;
      if (!isSafeSolidIslandSpot(x, z, 1.45)) continue;
      // Prefer cliff edges near walkable corridors
      const nearEdge =
        !isWorldPointSolid(x + 4.2, z) ||
        !isWorldPointSolid(x - 4.2, z) ||
        !isWorldPointSolid(x, z + 4.2) ||
        !isWorldPointSolid(x, z - 4.2);
      if (!nearEdge) continue;
      if (brazierSpots.some((b) => Math.hypot(b.x - x, b.z - z) < 16)) continue;
      brazierSpots.push({ x, z, phase: rng() * Math.PI * 2, blueSide: x - z < 0 });
      if (brazierSpots.length >= 18) break;
    }
    if (brazierSpots.length >= 18) break;
  }

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  // 1. Twisted Dark-Fantasy Trees (Instanced trunks + layered shadowed-pine canopies)
  if (treeSpots.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.74, 5.4, 7);
    const trunkMat = new THREE.MeshStandardMaterial({
      map: fTex.bark,
      color: 0xa89282,
      roughness: 0.92,
      metalness: 0.04,
    });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);

    const canopyLowerGeo = new THREE.ConeGeometry(2.45, 3.6, 7);
    const canopyUpperGeo = new THREE.ConeGeometry(1.75, 3.1, 7);
    const canopyMat = new THREE.MeshStandardMaterial({
      map: fTex.canopy,
      color: 0x8ea894,
      roughness: 0.86,
      metalness: 0.04,
    });
    const canopyLowerInst = new THREE.InstancedMesh(canopyLowerGeo, canopyMat, treeSpots.length);
    const canopyUpperInst = new THREE.InstancedMesh(canopyUpperGeo, canopyMat, treeSpots.length);

    for (let i = 0; i < treeSpots.length; i++) {
      const t = treeSpots[i];
      dummy.position.set(t.x, 2.0 + 2.5 * t.scale, t.z);
      dummy.rotation.set(t.tilt, t.rot, -t.tilt * 0.7);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(t.x, 2.0 + 4.8 * t.scale, t.z);
      dummy.rotation.set(t.tilt * 0.5, t.rot + 0.4, 0);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      canopyLowerInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(t.x, 2.0 + 6.7 * t.scale, t.z);
      dummy.rotation.set(t.tilt * 0.4, t.rot + 1.1, 0);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      canopyUpperInst.setMatrixAt(i, dummy.matrix);

      const shade = 0.76 + rng() * 0.34;
      tint.setRGB(shade * 0.92, shade * 1.04, shade * 0.95);
      canopyLowerInst.setColorAt(i, tint);
      canopyUpperInst.setColorAt(i, tint);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    canopyLowerInst.instanceMatrix.needsUpdate = true;
    canopyUpperInst.instanceMatrix.needsUpdate = true;
    if (canopyLowerInst.instanceColor) canopyLowerInst.instanceColor.needsUpdate = true;
    if (canopyUpperInst.instanceColor) canopyUpperInst.instanceColor.needsUpdate = true;
    if (graphicsQuality !== 'low') {
      trunkInst.castShadow = true;
      canopyLowerInst.castShadow = true;
      canopyLowerInst.receiveShadow = true;
    }
    scene.add(trunkInst, canopyLowerInst, canopyUpperInst);
  }

  // 2. Gnarled Dark-Fantasy Root Spurs on cliff islands
  if (rootSpots.length > 0) {
    const rootGeo = new THREE.CylinderGeometry(0.14, 0.52, 2.8, 5);
    const rootMat = new THREE.MeshStandardMaterial({
      map: fTex.bark,
      color: 0x8b7768,
      roughness: 0.94,
      metalness: 0.04,
    });
    const rootInst = new THREE.InstancedMesh(rootGeo, rootMat, rootSpots.length);
    for (let i = 0; i < rootSpots.length; i++) {
      const r = rootSpots[i];
      dummy.position.set(r.x, 2.65, r.z);
      dummy.rotation.set(0.28, r.rot, 0.16);
      dummy.scale.set(r.scale, r.scale, r.scale);
      dummy.updateMatrix();
      rootInst.setMatrixAt(i, dummy.matrix);
    }
    rootInst.instanceMatrix.needsUpdate = true;
    scene.add(rootInst);
  }

  // 3. Flickering Iron Rune-Braziers on cliff overlooks
  let brazierAnim = null;
  if (brazierSpots.length > 0) {
    const standGeo = new THREE.CylinderGeometry(0.48, 0.30, 3.0, 6);
    const standMat = new THREE.MeshStandardMaterial({
      color: 0x1e242c,
      roughness: 0.48,
      metalness: 0.72,
    });
    const standInst = new THREE.InstancedMesh(standGeo, standMat, brazierSpots.length);

    const flameGeo = new THREE.OctahedronGeometry(0.42, 0);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.90,
    });
    const flameInst = new THREE.InstancedMesh(flameGeo, flameMat, brazierSpots.length);

    for (let i = 0; i < brazierSpots.length; i++) {
      const b = brazierSpots[i];
      dummy.position.set(b.x, 3.3, b.z);
      dummy.rotation.set(0, b.phase, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      standInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(b.x, 5.1, b.z);
      dummy.rotation.set(0, b.phase, 0);
      dummy.scale.set(1, 1.35, 1);
      dummy.updateMatrix();
      flameInst.setMatrixAt(i, dummy.matrix);

      tint.setHex(b.blueSide ? 0x38bdf8 : 0xf97316);
      flameInst.setColorAt(i, tint);
    }
    standInst.instanceMatrix.needsUpdate = true;
    flameInst.instanceMatrix.needsUpdate = true;
    if (flameInst.instanceColor) flameInst.instanceColor.needsUpdate = true;
    scene.add(standInst, flameInst);
    brazierAnim = { flameInst, flameMat, spots: brazierSpots, dummy };
  }

  return brazierAnim;
}

export function buildSummonersRiftScene(scene, graphicsQuality = 'medium') {
  const { groundTex, minimapBase } = buildGroundTextureAndMinimap();

  // Upgrade minimap canvas in-place once real Summoner's Rift top-down render loads (cached across sessions)
  const miniImg = preloadMinimapImage();
  const applyMiniImg = () => {
    const mctx = minimapBase.getContext('2d');
    if (mctx && miniImg.complete && miniImg.naturalWidth > 0) {
      mctx.clearRect(0, 0, minimapBase.width, minimapBase.height);
      mctx.drawImage(miniImg, 0, 0, minimapBase.width, minimapBase.height);
    }
  };
  if (miniImg.complete && miniImg.naturalWidth > 0) {
    applyMiniImg();
  } else {
    miniImg.addEventListener('load', applyMiniImg, { once: true });
  }

  // Dark-Fantasy Overcast Twilight Sky Dome & Atmospheric Mist (crisp champion/VFX readability)
  scene.background = new THREE.Color(0x6b8294);
  scene.fog = new THREE.FogExp2(0x5d7485, graphicsQuality === 'low' ? 0.0038 : 0.0024);

  const skyGeo = new THREE.SphereGeometry(102, 24, 16);
  const posAttr = skyGeo.attributes.position;
  const skyColors = [];
  const topCol = new THREE.Color(0x364a5e);
  const horCol = new THREE.Color(0x7d95a6);
  for (let i = 0; i < posAttr.count; i++) {
    const t = Math.max(0, Math.min(1, posAttr.getY(i) / 102));
    const col = horCol.clone().lerp(topCol, Math.pow(t, 0.72));
    skyColors.push(col.r, col.g, col.b);
  }
  skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyColors, 3));
  const skyDome = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  scene.add(skyDome);

  // Permanent dark-slate under-skirt (#141d17) so no outer void/white gap can ever appear
  const underSkirt = new THREE.Mesh(
    new THREE.PlaneGeometry(760, 760),
    new THREE.MeshBasicMaterial({ color: 0x141d17 })
  );
  underSkirt.rotation.x = -Math.PI / 2;
  underSkirt.position.y = -0.72;
  scene.add(underSkirt);

  // Fallback Procedural Environment Group (hidden automatically once real Summoner's Rift GLB loads)
  const fallbackEnvGroup = new THREE.Group();
  scene.add(fallbackEnvGroup);

  // Distant Mountain Ridge Ring (radius ~175m, fallback only)
  const mtMat = new THREE.MeshLambertMaterial({ color: 0x1b2b27 });
  for (let i = 0; i < 28; i++) {
    const ang = (i / 28) * Math.PI * 2;
    const rad = 165 + (i % 3) * 14;
    const h = 24 + (i % 5) * 8;
    const peak = new THREE.Mesh(new THREE.ConeGeometry(22, h, 5), mtMat);
    peak.position.set(Math.cos(ang) * rad, h * 0.45, Math.sin(ang) * rad);
    peak.rotation.y = ang;
    fallbackEnvGroup.add(peak);
  }

  // Lighting (Moody Dark-Fantasy twilight sky fill + softened directional sun + cool arcane rim)
  const hemi = new THREE.HemisphereLight(0x8ba8bc, 0x111c15, 0.86);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xd2e0ec, 1.28);
  sun.position.set(68, 118, -46);
  if (graphicsQuality !== 'low') {
    sun.castShadow = true;
    const sSize = graphicsQuality === 'high' ? 2048 : 1536;
    sun.shadow.mapSize.set(sSize, sSize);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 280;
    sun.shadow.camera.left = -130;
    sun.shadow.camera.right = 130;
    sun.shadow.camera.top = 130;
    sun.shadow.camera.bottom = -130;
  }
  scene.add(sun);

  const rimFill = new THREE.DirectionalLight(0x3b6e8c, 0.48);
  rimFill.position.set(-70, 52, 65);
  scene.add(rimFill);

  // Soft overcast twilight sun/moon halo (clouds removed)
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(6, 14, 10),
    new THREE.MeshBasicMaterial({ color: 0xcbdbe6, transparent: true, opacity: 0.34, fog: false })
  );
  sunDisc.position.set(55, 76, -38);
  scene.add(sunDisc);
  const cloudsGroup = null;

  // Ambient Floating Summoner's Rift Fireflies & Jungle Magic Spores
  const sporeCount = graphicsQuality === 'low' ? 60 : 160;
  const sporePos = new Float32Array(sporeCount * 3);
  const sRng = mulberry32(31907);
  for (let i = 0; i < sporeCount; i++) {
    sporePos[i * 3] = (sRng() * 2 - 1) * 105;
    sporePos[i * 3 + 1] = 0.8 + sRng() * 6.5;
    sporePos[i * 3 + 2] = (sRng() * 2 - 1) * 105;
  }
  const sporeGeo = new THREE.BufferGeometry();
  sporeGeo.setAttribute('position', new THREE.BufferAttribute(sporePos, 3));
  const spores = new THREE.Points(
    sporeGeo,
    new THREE.PointsMaterial({
      color: 0xa7f3d0,
      size: 0.32,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  scene.add(spores);

  const fTex = getFoliageTextures();

  // Patch hollow cliff interiors & build dark-fantasy border cliffs (strictly inside solid nav cells)
  buildHollowWallPatches(scene, fTex, graphicsQuality);
  const brazierAnim = buildDarkFantasyCliffProps(scene, fTex, graphicsQuality);

  // Fallback Ground Mesh (while GLB streams)
  const groundGeo = new THREE.PlaneGeometry(MAP_HALF * 2, MAP_HALF * 2);
  groundGeo.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, new THREE.MeshLambertMaterial({ map: groundTex }));
  ground.position.y = -0.04;
  ground.receiveShadow = true;
  fallbackEnvGroup.add(ground);

  // Animated Flowing Dark-Fantasy Obsidian-Teal River Water Ribbon + Seamless Banks & Wake Ripples
  const riverWakeUniform = {
    value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, -999, 0)),
  };
  const riverTimeUniform = { value: 0 };

  const riverMat = new THREE.MeshStandardMaterial({
    map: fTex.river,
    color: 0xffffff,
    emissive: 0x06161c,
    emissiveIntensity: 0.16,
    roughness: 0.18,
    metalness: 0.24,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  riverMat.customProgramCacheKey = () => 'rift-river-v2';
  riverMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = riverTimeUniform;
    shader.uniforms.uWakePoints = riverWakeUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWorldPos;
`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform vec4 uWakePoints[12];
varying vec3 vWorldPos;

float riverHash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float riverNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = riverHash2(i);
  float b = riverHash2(i + vec2(1.0, 0.0));
  float c = riverHash2(i + vec2(0.0, 1.0));
  float d = riverHash2(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float riverFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * riverNoise(p);
    p = mat2(0.80, -0.60, 0.60, 0.80) * p * 2.03;
    a *= 0.5;
  }
  return v;
}

float riverWaveHeight(vec2 xz, float t) {
  vec2 warp = vec2(
    riverNoise(xz * 0.13 + vec2(t * 0.09, -t * 0.07)),
    riverNoise(xz * 0.13 + vec2(5.3 - t * 0.08, 2.1 + t * 0.08))
  ) * 1.8;
  vec2 p = xz + warp;
  float w1 = sin(dot(p, vec2(0.833, 0.553)) * 0.82 - t * 1.05) * 0.32;
  float w2 = cos(dot(p, vec2(0.391, 0.920)) * 1.31 - t * 1.38) * 0.24;
  float w3 = sin(dot(p, vec2(0.951, -0.309)) * 2.17 - t * 1.75) * 0.15;
  float w4 = cos(dot(p, vec2(-0.274, 0.962)) * 3.43 + t * 2.05) * 0.09;
  float w5 = (riverNoise(xz * 0.52 - vec2(t * 0.16, t * 0.14)) - 0.5) * 0.34;
  return w1 + w2 + w3 + w4 + w5;
}
`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
float rS = (vWorldPos.x + vWorldPos.z) * 0.70710678;
float rD = (vWorldPos.x - vWorldPos.z) * 0.70710678;
float bankJit = (riverNoise(vec2(rS * 0.18, 1.7)) - 0.5) * 1.65;
float dAbs = abs(rD + bankJit * 0.55);
float bridgeCut = smoothstep(-15.6, -11.6, rS) * (1.0 - smoothstep(13.9, 14.7, rS));
float endFade = 1.0 - smoothstep(106.0, 118.0, abs(rS));
float bankFade = 1.0 - smoothstep(11.4, 15.5, dAbs);
float waterMask = (1.0 - bridgeCut) * endFade * bankFade;
if (waterMask < 0.005) discard;

float eps = 0.18;
float h0 = riverWaveHeight(vWorldPos.xz, uTime);
float hX = riverWaveHeight(vWorldPos.xz + vec2(eps, 0.0), uTime);
float hZ = riverWaveHeight(vWorldPos.xz + vec2(0.0, eps), uTime);
vec2 gradXZ = vec2((hX - h0) / eps, (hZ - h0) / eps) * 0.095;

float wakeCrest = 0.0;
for (int i = 0; i < 12; i++) {
  vec4 wp = uWakePoints[i];
  float age = uTime - wp.z;
  if (wp.w > 0.001 && age >= 0.0 && age < 1.45) {
    vec2 delta = vWorldPos.xz - wp.xy;
    float dist = length(delta);
    float life = 1.0 - age / 1.45;
    float env = wp.w * life * life * smoothstep(0.0, 0.06, age);
    float r1 = 0.18 + age * 2.25;
    float r2 = 0.08 + age * 1.42;
    float d1 = (dist - r1) * 3.8;
    float d2 = (dist - r2) * 4.5;
    float g1 = exp(-(d1 * d1));
    float g2 = exp(-(d2 * d2));
    float b1 = g1 * sin((dist - r1) * 15.0);
    float b2 = g2 * sin((dist - r2) * 17.0) * 0.65;
    vec2 dirW = delta / max(dist, 0.001);
    gradXZ += dirW * (b1 + b2) * env * 0.48;
    wakeCrest += (g1 * (0.45 + 0.55 * max(0.0, cos((dist - r1) * 15.0))) + g2 * 0.45) * env;
  }
}

float depthT = smoothstep(13.2, 3.0, dAbs);
vec3 shallowCol = vec3(0.090, 0.216, 0.259);
vec3 deepCol = vec3(0.039, 0.114, 0.149);
vec3 baseWater = mix(shallowCol, deepCol, depthT);

float flowSwirl = riverFbm(vWorldPos.xz * 0.18 - vec2(uTime * 0.08, uTime * 0.08));
float subtleCaustic = riverFbm(vWorldPos.xz * 0.42 - vec2(uTime * 0.14, uTime * 0.11));
float bankBand = (1.0 - smoothstep(9.2, 12.8, dAbs)) * smoothstep(7.4, 10.4, dAbs);
float shoreFoam = bankBand * smoothstep(0.46, 0.78, subtleCaustic);

vec3 wNorm = normalize(vec3(-gradXZ.x, 1.0, -gradXZ.y));
vec3 viewDirW = normalize(cameraPosition - vWorldPos);
float fresnel = pow(1.0 - clamp(dot(viewDirW, wNorm), 0.0, 1.0), 4.0);
vec3 skyRefl = vec3(0.28, 0.44, 0.52);

vec3 waterRgb = mix(baseWater * 0.88, baseWater * 1.18 + vec3(0.012, 0.035, 0.045), flowSwirl);
waterRgb += vec3(0.035, 0.085, 0.105) * smoothstep(0.48, 0.82, subtleCaustic) * (1.0 - depthT * 0.75);
waterRgb = mix(waterRgb, vec3(0.32, 0.52, 0.56), shoreFoam * 0.28);
waterRgb = mix(waterRgb, skyRefl, fresnel * 0.24);
waterRgb = mix(waterRgb, vec3(0.56, 0.82, 0.88), clamp(wakeCrest * 0.34, 0.0, 0.32));

diffuseColor.rgb = waterRgb;
diffuseColor.a = clamp(mix(0.48, 0.90, depthT) * waterMask + wakeCrest * 0.10 * waterMask, 0.0, 0.94);
`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(0.18 + abs(gradXZ.x) * 0.12 + abs(gradXZ.y) * 0.12 - clamp(wakeCrest * 0.05, 0.0, 0.06), 0.12, 0.28);
`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
vec3 waterViewPerturb = (viewMatrix * vec4(-gradXZ.x * 0.72, 0.0, -gradXZ.y * 0.72, 0.0)).xyz;
normal = normalize(normal + waterViewPerturb);
`
      );
  };

  const riverRibbon = new THREE.Mesh(new THREE.PlaneGeometry(310, 38, 124, 16), riverMat);
  riverRibbon.rotation.x = -Math.PI / 2;
  riverRibbon.rotation.z = -Math.PI / 4;
  riverRibbon.position.set(0, WATER_Y, 0);
  scene.add(riverRibbon);

  const riverMistMat = new THREE.MeshBasicMaterial({
    color: 0x2dd4bf,
    transparent: true,
    opacity: 0.055,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  riverMistMat.customProgramCacheKey = () => 'rift-river-mist-v1';
  riverMistMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWorldPos;
`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWorldPos;
`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
float mS = (vWorldPos.x + vWorldPos.z) * 0.70710678;
float mD = (vWorldPos.x - vWorldPos.z) * 0.70710678;
float mBridge = smoothstep(-15.6, -11.6, mS) * (1.0 - smoothstep(13.9, 14.7, mS));
float mEnd = 1.0 - smoothstep(102.0, 114.0, abs(mS));
float mBank = 1.0 - smoothstep(6.5, 11.5, abs(mD));
diffuseColor.a *= (1.0 - mBridge) * mEnd * mBank;
`
      );
  };
  const riverMist = new THREE.Mesh(new THREE.PlaneGeometry(300, 20, 60, 4), riverMistMat);
  riverMist.rotation.x = -Math.PI / 2;
  riverMist.rotation.z = -Math.PI / 4;
  riverMist.position.set(0, -0.115, 0);
  scene.add(riverMist);

  // Drake Pit, Baron Pit & 4 Buff Pit Runes with Dark Mossy Stone Trim (True North-up, centered cleanly inside pits!)
  const pitTrimMat = new THREE.MeshStandardMaterial({ color: 0x232d26, roughness: 0.92, metalness: 0.08 });
  const drakeTrim = new THREE.Mesh(new THREE.RingGeometry(7.0, 8.7, 28), pitTrimMat);
  drakeTrim.rotation.x = -Math.PI / 2;
  drakeTrim.position.set(43, 0.03, 53);
  scene.add(drakeTrim);

  const drakeRune = new THREE.Mesh(
    new THREE.RingGeometry(7.2, 8.4, 28),
    new THREE.MeshBasicMaterial({ color: 0xea580c, side: THREE.DoubleSide, transparent: true, opacity: 0.34, depthWrite: false })
  );
  drakeRune.rotation.x = -Math.PI / 2;
  drakeRune.position.set(43, 0.05, 53);
  scene.add(drakeRune);

  const baronTrim = new THREE.Mesh(new THREE.RingGeometry(7.8, 9.8, 28), pitTrimMat);
  baronTrim.rotation.x = -Math.PI / 2;
  baronTrim.position.set(-43, 0.03, -53);
  scene.add(baronTrim);

  const baronRune = new THREE.Mesh(
    new THREE.RingGeometry(8.0, 9.5, 28),
    new THREE.MeshBasicMaterial({ color: 0x9333ea, side: THREE.DoubleSide, transparent: true, opacity: 0.40, depthWrite: false })
  );
  baronRune.rotation.x = -Math.PI / 2;
  baronRune.position.set(-43, 0.05, -53);
  scene.add(baronRune);

  const buffRunes = [];
  for (const camp of JUNGLE_CAMP_DEFS) {
    if (camp.type !== 'blue' && camp.type !== 'red') continue;
    const trim = new THREE.Mesh(new THREE.RingGeometry(4.0, 5.1, 24), pitTrimMat);
    trim.rotation.x = -Math.PI / 2;
    trim.position.set(camp.x, 0.025, camp.z);
    scene.add(trim);

    const rune = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 4.9, 24),
      new THREE.MeshBasicMaterial({
        color: camp.type === 'blue' ? 0x0ea5e9 : 0xea580c,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.30,
        depthWrite: false,
      })
    );
    rune.rotation.x = -Math.PI / 2;
    rune.position.set(camp.x, 0.04, camp.z);
    scene.add(rune);
    buffRunes.push(rune);
  }

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 1.3 + 0.6;
    const dPil = new THREE.Mesh(new THREE.ConeGeometry(1.1, 4.4, 5), new THREE.MeshLambertMaterial({ color: 0x7c2d12 }));
    dPil.position.set(34 + Math.cos(a) * 9.5, 2.2, -34 - Math.sin(a) * 9.5);
    fallbackEnvGroup.add(dPil);

    const bCry = new THREE.Mesh(new THREE.OctahedronGeometry(1.3, 0), new THREE.MeshBasicMaterial({ color: 0x9333ea }));
    bCry.position.set(-34 - Math.cos(a) * 10.5, 2.0, 34 + Math.sin(a) * 10.5);
    fallbackEnvGroup.add(bCry);
  }

  // Fallback Base Arched Gates
  buildBaseArch(fallbackEnvGroup, -75, -75, Math.PI * 0.25, 0x334155, 0x0ac8b9);
  buildBaseArch(fallbackEnvGroup, 75, 75, Math.PI * 0.25, 0x3f2e3a, 0xe84057);

  // Fallback Perimeter Cliffs
  const cliffMat = new THREE.MeshLambertMaterial({ color: 0x1e2e24 });
  const borderDefs = [
    [0, -MAP_HALF - 4, MAP_HALF * 2 + 16, 8],
    [0, MAP_HALF + 4, MAP_HALF * 2 + 16, 8],
    [-MAP_HALF - 4, 0, 8, MAP_HALF * 2],
    [MAP_HALF + 4, 0, 8, MAP_HALF * 2],
  ];
  for (const [bx, bz, bw, bd] of borderDefs) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, 10, bd), cliffMat);
    m.position.set(bx, 5, bz);
    fallbackEnvGroup.add(m);
  }

  // Fallback Jungle Rock/Tree Walls
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x3b4840 });
  const mossMat = new THREE.MeshLambertMaterial({ color: 0x294b2d });
  const pineMat = new THREE.MeshLambertMaterial({ color: 0x1c4523 });
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4a3423 });

  for (const w of WALL_BOXES) {
    const h = 4.8;
    const base = new THREE.Mesh(new THREE.BoxGeometry(w.w, h, w.d), rockMat);
    base.position.set(w.x, h / 2, w.z);
    base.castShadow = graphicsQuality !== 'low';
    base.receiveShadow = true;
    fallbackEnvGroup.add(base);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(w.w + 0.4, 0.7, w.d + 0.4), mossMat);
    cap.position.set(w.x, h + 0.25, w.z);
    fallbackEnvGroup.add(cap);

    const treeCount = Math.max(2, Math.floor((w.w * w.d) / 110));
    for (let i = 0; i < treeCount; i++) {
      const tx = w.x + ((i * 37 % 100) / 100 - 0.5) * (w.w * 0.7);
      const tz = w.z + ((i * 73 % 100) / 100 - 0.5) * (w.d * 0.7);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 2.2, 6), trunkMat);
      trunk.position.set(tx, h + 1.1, tz);
      fallbackEnvGroup.add(trunk);
      const cone1 = new THREE.Mesh(new THREE.ConeGeometry(2.6, 5.2, 6), pineMat);
      cone1.position.set(tx, h + 4.4, tz);
      cone1.castShadow = graphicsQuality !== 'low';
      fallbackEnvGroup.add(cone1);
      const cone2 = new THREE.Mesh(new THREE.ConeGeometry(1.9, 4.0, 6), pineMat);
      cone2.position.set(tx, h + 6.8, tz);
      fallbackEnvGroup.add(cone2);
    }
  }

  // Load real completed Summoner's Rift 3D GLB (synchronously if already cached!) and swap out fallback procedural terrain
  const loadingPill = document.getElementById('map-loading-pill');
  if (riftResolvedCache) {
    const riftRoot = _prepareRiftRoot(riftResolvedCache, graphicsQuality);
    scene.add(riftRoot);
    fallbackEnvGroup.visible = false;
    if (loadingPill) loadingPill.classList.add('hidden');
  } else {
    if (loadingPill) {
      loadingPill.textContent = "Đang tải bản đồ Summoner's Rift 3D...";
      loadingPill.classList.remove('hidden');
    }

    loadRiftGLB((xhr) => {
      if (loadingPill && xhr && xhr.total > 0) {
        const pct = Math.min(99, Math.round((xhr.loaded / xhr.total) * 100));
        loadingPill.textContent = `Đang tải bản đồ Summoner's Rift 3D... ${pct}%`;
      }
    })
      .then((gltf) => {
        const riftRoot = _prepareRiftRoot(gltf, graphicsQuality);
        scene.add(riftRoot);
        fallbackEnvGroup.visible = false;
        if (loadingPill) loadingPill.classList.add('hidden');
        window.dispatchEvent(new CustomEvent('lov-asset-attached'));
      })
      .catch((err) => {
        console.warn('Summoner Rift GLB fallback active:', err);
        fallbackEnvGroup.visible = true;
        if (loadingPill) loadingPill.classList.add('hidden');
      });
  }

  // 1. Tall 1.5x Dark-Fantasy Stealth Grass Bushes (1.86m tall, InstancedMesh batched, exact BRUSH_ZONES)
  const grassMeshes = [];
  const bushTuftGeo = createCrossedBillboardGeo(2.55, 1.86, 3);
  const bushFloorMat = new THREE.MeshBasicMaterial({ color: 0x061008, transparent: true, opacity: 0.72, depthWrite: false });
  const bushRng = mulberry32(99173);
  const _dummy = new THREE.Object3D();

  const fireflyCount = graphicsQuality === 'low' ? BRUSH_ZONES.length * 2 : BRUSH_ZONES.length * 4;
  const fireflyPos = new Float32Array(fireflyCount * 3);
  let ffIdx = 0;

  for (const b of BRUSH_ZONES) {
    const group = new THREE.Group();
    group.position.set(b.x, 0, b.z);

    const floorDisc = new THREE.Mesh(new THREE.CircleGeometry(Math.max(b.rx, b.rz) * 0.92, 16), bushFloorMat);
    floorDisc.rotation.x = -Math.PI / 2;
    floorDisc.scale.set(b.rx / Math.max(b.rx, b.rz), b.rz / Math.max(b.rx, b.rz), 1);
    floorDisc.position.y = 0.03;
    floorDisc.matrixAutoUpdate = false;
    floorDisc.updateMatrix();
    group.add(floorDisc);

    const mat = new THREE.MeshLambertMaterial({
      map: fTex.grass,
      alphaTest: 0.32,
      transparent: true,
      opacity: 1.0,
      side: THREE.DoubleSide,
    });
    const tufts = Math.max(28, Math.min(48, Math.floor(b.rx * b.rz * 1.1)));
    const inst = new THREE.InstancedMesh(bushTuftGeo, mat, tufts);
    for (let i = 0; i < tufts; i++) {
      const gx = (bushRng() * 2 - 1) * b.rx * 0.78;
      const gz = (bushRng() * 2 - 1) * b.rz * 0.78;
      const sc = 0.90 + bushRng() * 0.16;
      _dummy.position.set(gx, 0, gz);
      _dummy.rotation.set((bushRng() - 0.5) * 0.08, bushRng() * Math.PI, 0);
      _dummy.scale.set(sc, sc, sc);
      _dummy.updateMatrix();
      inst.setMatrixAt(i, _dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.frustumCulled = true;
    group.add(inst);
    group.userData = { brushId: b.id, mat };
    scene.add(group);
    grassMeshes.push(group);

    const motesPerBrush = graphicsQuality === 'low' ? 2 : 4;
    for (let k = 0; k < motesPerBrush && ffIdx < fireflyCount; k++) {
      fireflyPos[ffIdx * 3] = b.x + (bushRng() * 2 - 1) * b.rx * 0.72;
      fireflyPos[ffIdx * 3 + 1] = 0.55 + bushRng() * 1.25;
      fireflyPos[ffIdx * 3 + 2] = b.z + (bushRng() * 2 - 1) * b.rz * 0.72;
      ffIdx++;
    }
  }

  const fireflyGeo = new THREE.BufferGeometry();
  fireflyGeo.setAttribute('position', new THREE.BufferAttribute(fireflyPos, 3));
  const brushFireflies = new THREE.Points(
    fireflyGeo,
    new THREE.PointsMaterial({
      color: 0xbef264,
      size: 0.24,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  scene.add(brushFireflies);

  // 2. Complete the Original GLB Fountains & Rear Guardian Statues / Gothic Arches (Blue & Red)
  // Note: No procedural fountain platform is spawned over the GLB dais — champions stand directly on the GLB dais!
  const freezeStatic = (obj) => {
    obj.matrixAutoUpdate = false;
    obj.updateMatrix();
  };
  const sanctuaryAnimRefs = [];

  for (const team of ['blue', 'red']) {
    const isBlue = team === 'blue';
    const anchor = isBlue ? { x: -116.5, z: 116.5 } : { x: 116.5, z: -116.5 };
    const deckY = isBlue ? 2.25 : 1.80;
    const accentHex = isBlue ? 0x0ac8b9 : 0xe84057;
    const glowHex = isBlue ? 0x38bdf8 : 0xfb7185;
    const flameHex = isBlue ? 0x38bdf8 : 0xf97316;

    // Materials harmonized to summoners_rift.glb weathered stone, slate armor, moss & antique bronze-gold
    const stoneMat = new THREE.MeshStandardMaterial({
      map: fTex.masonry,
      color: isBlue ? 0x7e8e80 : 0x7e817b,
      roughness: 0.88,
      metalness: 0.06,
    });
    const stoneDarkMat = new THREE.MeshStandardMaterial({
      map: fTex.obsidian,
      color: isBlue ? 0x57665c : 0x595354,
      roughness: 0.90,
      metalness: 0.08,
    });
    const armorMat = new THREE.MeshStandardMaterial({
      map: fTex.masonry,
      color: isBlue ? 0x4b5c62 : 0x524c48,
      roughness: 0.52,
      metalness: 0.42,
    });
    const capeMat = new THREE.MeshStandardMaterial({
      map: fTex.obsidian,
      color: isBlue ? 0x2c424d : 0x612d35,
      roughness: 0.78,
      metalness: 0.12,
    });
    const bronzeMat = new THREE.MeshStandardMaterial({
      color: isBlue ? 0xa38b4e : 0xab8644,
      roughness: 0.38,
      metalness: 0.62,
    });
    const glowMat = new THREE.MeshStandardMaterial({
      color: glowHex,
      emissive: accentHex,
      emissiveIntensity: 1.5,
      roughness: 0.22,
    });
    const flameMat = new THREE.MeshBasicMaterial({
      color: flameHex,
      transparent: true,
      opacity: 0.92,
    });
    const cliffFoliageMat = new THREE.MeshStandardMaterial({
      map: fTex.canopy,
      color: 0x6f8d72,
      roughness: 0.88,
      metalness: 0.02,
    });

    const sGrp = new THREE.Group();
    sGrp.position.set(anchor.x, 0, anchor.z);
    sGrp.rotation.y = Math.atan2(-anchor.x, -anchor.z);

    const addPart = (geo, mat, px, py, pz, rx = 0, ry = 0, rz = 0, cast = false) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      if (rx || ry || rz) m.rotation.set(rx, ry, rz);
      m.receiveShadow = graphicsQuality !== 'low';
      if (cast && graphicsQuality !== 'low') m.castShadow = true;
      freezeStatic(m);
      sGrp.add(m);
      return m;
    };

    const addGothicArch = (cx, cz, rotY, halfSpan, springY, apexY, thick, depth) => {
      const aGrp = new THREE.Group();
      aGrp.position.set(cx, 0, cz);
      aGrp.rotation.y = rotY;
      const addA = (geo, mat, px, py, pz, rx = 0, ry = 0, rz = 0) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(px, py, pz);
        if (rx || ry || rz) m.rotation.set(rx, ry, rz);
        m.receiveShadow = graphicsQuality !== 'low';
        if (graphicsQuality !== 'low') m.castShadow = true;
        freezeStatic(m);
        aGrp.add(m);
        return m;
      };

      const pierH = springY - 1.2;
      for (const side of [-1, 1]) {
        const px = side * halfSpan;
        addA(new THREE.BoxGeometry(thick * 1.38, 2.0, depth * 1.30), stoneDarkMat, px, 2.0, 0);
        addA(new THREE.BoxGeometry(thick * 1.15, pierH, depth), stoneMat, px, 1.4 + pierH * 0.5, 0);
        addA(new THREE.BoxGeometry(thick * 1.32, 0.72, depth * 1.22), stoneDarkMat, px, springY + 0.12, 0);
        addA(new THREE.BoxGeometry(thick * 1.38, 0.24, depth * 1.26), bronzeMat, px, springY - 0.34, 0);
        // Vertical gothic pilaster rib on front & back faces of piers
        addA(new THREE.BoxGeometry(thick * 0.38, pierH * 0.92, depth * 1.14), stoneDarkMat, px, 1.4 + pierH * 0.5, 0);

        const segs = 7;
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs;
          const t1 = (i + 1) / segs;
          const x0 = side * halfSpan * Math.cos(t0 * Math.PI * 0.5);
          const y0 = springY + (apexY - springY) * Math.sin(t0 * Math.PI * 0.5);
          const x1 = side * halfSpan * Math.cos(t1 * Math.PI * 0.5);
          const y1 = springY + (apexY - springY) * Math.sin(t1 * Math.PI * 0.5);
          const mx = (x0 + x1) * 0.5;
          const my = (y0 + y1) * 0.5;
          const len = Math.hypot(x1 - x0, y1 - y0) + 0.26;
          const ang = Math.atan2(y1 - y0, x1 - x0);
          addA(new THREE.BoxGeometry(len, thick * 0.96, depth * 0.96), stoneMat, mx, my, 0, 0, 0, ang);
          addA(new THREE.BoxGeometry(len * 0.98, thick * 0.26, depth * 1.08), stoneDarkMat, mx, my + thick * 0.36, 0, 0, 0, ang);
        }
      }
      // Carved Gothic Keystone & Bronze Crest on both front & rear apex
      addA(new THREE.CylinderGeometry(thick * 0.68, thick * 0.48, thick * 1.45, 6), stoneDarkMat, 0, apexY + 0.18, 0);
      addA(new THREE.BoxGeometry(thick * 0.42, thick * 0.85, depth * 1.12), bronzeMat, 0, apexY + 0.12, 0);

      sGrp.add(aGrp);
    };

    // --- A. BLUE FOUNTAIN PLATFORM, ARCHES & FULL 360° GUARDIAN STATUE ---
    if (isBlue) {
      // 1. Solid Sanctuary Terrace & Foundation sealing rear/side void gaps under/around the dais (below y=2.25)
      addPart(new THREE.BoxGeometry(33.0, 4.2, 21.5), stoneDarkMat, 0, -0.02, -12.0);
      addPart(new THREE.BoxGeometry(28.0, 0.32, 16.5), stoneMat, 0, 1.98, -11.4);

      // Flanking angled/beveled stone retaining terraces & coping curbs (framing dais cleanly without stark slabs)
      addPart(new THREE.BoxGeometry(4.4, 2.25, 16.0), stoneMat, -8.0, 0.98, -5.2);
      addPart(new THREE.BoxGeometry(4.7, 0.32, 16.4), stoneDarkMat, -8.0, 2.18, -5.2);
      addPart(new THREE.BoxGeometry(4.4, 2.25, 10.2), stoneMat, 8.0, 0.98, -13.2);
      addPart(new THREE.BoxGeometry(4.7, 0.32, 10.6), stoneDarkMat, 8.0, 2.18, -13.2);
      // Stepped stone terrace apron under Blue Shopkeeper barrels (+lx = 6..13.8, lz = +3..-9)
      addPart(new THREE.BoxGeometry(8.6, 2.18, 13.6), stoneMat, 9.8, 0.95, -2.8);
      addPart(new THREE.BoxGeometry(8.9, 0.24, 13.9), stoneDarkMat, 9.8, 2.08, -2.8);

      // 2. Complete Pointed Gothic Arches enclosing/completing the GLB broken arches (including the right broken stub)
      addGothicArch(0, -19.2, 0, 4.15, 10.6, 21.2, 1.35, 3.2);
      addGothicArch(-7.1, -17.3, 0.28, 3.10, 8.6, 16.6, 1.18, 2.8);
      addGothicArch(7.6, -16.9, -0.30, 3.30, 8.6, 17.0, 1.22, 3.1);

      // Outer Flanking Buttress Piers with carved Gothic tiered stone pinnacles (enclosing GLB outer ruins cleanly)
      for (const [ox, oz, rad] of [[-10.7, -15.6, 1.65], [12.5, -17.0, 2.05]]) {
        addPart(new THREE.CylinderGeometry(rad * 0.85, rad, 14.6, 8), stoneMat, ox, 7.3, oz, 0, 0, 0, true);
        addPart(new THREE.CylinderGeometry(rad * 1.06, rad * 0.88, 0.90, 8), stoneDarkMat, ox, 14.8, oz);
        addPart(new THREE.CylinderGeometry(rad * 0.92, rad * 0.92, 0.30, 8), bronzeMat, ox, 14.0, oz);
        addPart(new THREE.ConeGeometry(rad * 0.82, 2.9, 8), stoneDarkMat, ox, 16.6, oz);
      }

      // Solid Curved Stone Apse Wall & Exterior Buttress Ribs sealing the central arch back (360° solid, enclosing GLB back shards)
      for (let i = -4; i <= 4; i++) {
        const ang = i * 0.17;
        const ax = Math.sin(ang) * 9.0;
        const az = -21.8 - (Math.cos(ang) - 1) * 4.5;
        addPart(new THREE.BoxGeometry(2.65, 19.8, 3.0), stoneDarkMat, ax, 9.9, az, 0, -ang, 0, true);
        addPart(new THREE.BoxGeometry(0.60, 19.0, 3.35), stoneMat, ax + Math.cos(ang) * 1.15, 9.7, az, 0, -ang, 0);
      }

      // 3. Full-Scale 360° Sculpted Dark-Fantasy Guardian Statue matching Red's heroic proportions!
      const stGrp = new THREE.Group();
      stGrp.position.set(0, deckY, -12.3);
      const addS = (geo, mat, px, py, pz, rx = 0, ry = 0, rz = 0) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(px, py, pz);
        if (rx || ry || rz) m.rotation.set(rx, ry, rz);
        m.receiveShadow = graphicsQuality !== 'low';
        if (graphicsQuality !== 'low') m.castShadow = true;
        freezeStatic(m);
        stGrp.add(m);
        return m;
      };

      // Multi-Tiered Octagonal Pedestal Plinth + Carved Shield Cartouches + Rune Collar
      addS(new THREE.CylinderGeometry(2.35, 2.68, 0.72, 8), stoneDarkMat, 0, 0.34, 0);
      addS(new THREE.CylinderGeometry(2.02, 2.28, 0.92, 8), stoneMat, 0, 1.12, 0);
      addS(new THREE.CylinderGeometry(2.06, 2.06, 0.16, 8), bronzeMat, 0, 1.56, 0);
      addS(new THREE.CylinderGeometry(2.04, 2.04, 0.16, 8), glowMat, 0, 1.12, 0);
      for (const ang of [0, Math.PI * 0.5, -Math.PI * 0.5, Math.PI]) {
        const sx = Math.sin(ang) * 2.12;
        const sz = Math.cos(ang) * 2.12;
        addS(new THREE.BoxGeometry(0.95, 1.15, 0.34), stoneDarkMat, sx, 0.98, sz, 0, ang, 0);
        addS(new THREE.BoxGeometry(0.62, 0.84, 0.40), bronzeMat, sx, 0.98, sz, 0, ang, 0);
      }

      // Sculpted Draped Lower Robe, Vertical Stone Folds & Full 360° Pleated Rear Cloak
      addS(new THREE.CylinderGeometry(1.38, 1.98, 4.0, 10), stoneMat, 0, 3.62, 0);
      addS(new THREE.CylinderGeometry(1.18, 1.66, 3.9, 10), armorMat, 0, 3.65, 0.16);
      addS(new THREE.BoxGeometry(0.46, 3.4, 0.34), bronzeMat, 0, 3.55, 1.48);
      // Pleated 3D rear cloak panels & shoulder mantle sweeping cleanly onto the pedestal
      for (let ci = -2; ci <= 2; ci++) {
        const cx = ci * 0.52;
        const cAng = ci * 0.16;
        const cDepth = -1.05 - Math.cos(cAng) * 0.28;
        addS(new THREE.CylinderGeometry(0.38, 0.58, 5.4, 6), capeMat, cx, 4.15, cDepth, 0.15, cAng, 0);
      }
      addS(new THREE.CylinderGeometry(1.65, 2.05, 1.2, 8), capeMat, 0, 6.85, -0.45, 0.12, 0, 0);

      // Sculpted Cuirass, Waist Tassets, Dorsal Spine & Arcane Chest Core
      addS(new THREE.CylinderGeometry(1.78, 1.32, 3.05, 8), armorMat, 0, 6.95, 0);
      addS(new THREE.CylinderGeometry(1.42, 1.18, 2.45, 8), stoneMat, 0, 6.95, 0.25);
      addS(new THREE.BoxGeometry(2.15, 0.36, 1.85), bronzeMat, 0, 5.65, 0.05);
      addS(new THREE.BoxGeometry(1.85, 0.36, 1.72), bronzeMat, 0, 8.22, 0.12);
      addS(new THREE.OctahedronGeometry(0.42, 0), glowMat, 0, 7.18, 1.28);
      addS(new THREE.BoxGeometry(0.44, 1.85, 0.26), bronzeMat, 0, 6.95, 1.18);
      // Dorsal back armor plate & spine crest
      addS(new THREE.CylinderGeometry(1.22, 0.96, 2.75, 6), armorMat, 0, 7.05, -0.55);
      addS(new THREE.BoxGeometry(0.42, 2.6, 0.52), bronzeMat, 0, 7.10, -1.25);

      // Massive Layered Gothic Pauldrons (3 sculpted tiers per side, solid front & back!)
      for (const side of [-1, 1]) {
        // Inner shoulder armor dome
        addS(new THREE.SphereGeometry(1.18, 8, 6), armorMat, side * 1.92, 7.72, 0.02);
        // Sweeping main upper pauldron plate
        addS(new THREE.CylinderGeometry(1.18, 1.62, 1.85, 6), stoneMat, side * 2.12, 7.95, 0.06, 0, 0, side * -0.42);
        addS(new THREE.CylinderGeometry(0.96, 1.36, 1.45, 6), bronzeMat, side * 2.28, 8.52, 0.08, 0, 0, side * -0.52);
        // Outer sweeping wing-flange + rear pauldron seal plate (no hollow gaps!)
        addS(new THREE.CylinderGeometry(0.68, 1.05, 2.15, 6), armorMat, side * 2.65, 7.65, 0.0, 0, 0, side * -0.28);
        addS(new THREE.CylinderGeometry(0.92, 1.28, 1.75, 6), stoneDarkMat, side * 2.05, 7.75, -0.48, -0.18, 0, side * -0.36);
      }

      // Sculpted Pointed Sentinel Hood/Cowl, Gorget, Crest & Glowing Visor Eyes
      addS(new THREE.CylinderGeometry(1.12, 1.42, 0.65, 8), armorMat, 0, 8.52, 0.06);
      addS(new THREE.ConeGeometry(1.38, 2.75, 6), stoneMat, 0, 9.75, -0.08, -0.10, Math.PI / 6, 0);
      addS(new THREE.ConeGeometry(1.22, 2.45, 6), stoneDarkMat, 0, 9.55, -0.28, -0.20, Math.PI / 6, 0);
      addS(new THREE.BoxGeometry(1.42, 0.36, 1.12), bronzeMat, 0, 9.55, 0.25, 0.22, 0, 0);
      addS(new THREE.CylinderGeometry(0.68, 0.85, 1.38, 6), armorMat, 0, 9.10, 0.24);
      addS(new THREE.BoxGeometry(0.24, 1.08, 0.48), bronzeMat, 0, 9.32, 0.84);
      for (const side of [-1, 1]) {
        addS(new THREE.BoxGeometry(0.24, 0.11, 0.14), glowMat, side * 0.25, 9.22, 0.90);
      }

      // Continuous Articulated Arms (Shoulder -> Upper Arm -> Beveled Elbow Couter -> Forearm -> Cupped Gauntlets + Palm Orbs)
      for (const side of [-1, 1]) {
        addS(new THREE.CylinderGeometry(0.50, 0.44, 2.15, 8), armorMat, side * 2.28, 6.28, 0.42, 0.38, 0, side * -0.18);
        addS(new THREE.CylinderGeometry(0.54, 0.48, 0.62, 6), stoneDarkMat, side * 2.48, 5.25, 0.82, 0.72, 0, side * -0.12);
        addS(new THREE.CylinderGeometry(0.56, 0.56, 0.14, 6), bronzeMat, side * 2.48, 5.25, 0.82, 0.72, 0, side * -0.12);
        addS(new THREE.CylinderGeometry(0.46, 0.40, 2.05, 8), stoneMat, side * 2.60, 4.42, 1.62, 1.12, 0, side * -0.06);
        addS(new THREE.CylinderGeometry(0.52, 0.48, 0.45, 8), bronzeMat, side * 2.66, 3.85, 2.42, 1.12, 0, 0);
        addS(new THREE.BoxGeometry(0.82, 0.36, 0.96), armorMat, side * 2.68, 3.68, 2.76, 0.12, 0, 0);
        const palmOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 1), glowMat);
        palmOrb.position.set(side * 2.68, 4.35, 2.82);
        stGrp.add(palmOrb);
        sanctuaryAnimRefs.push({ orb: palmOrb, baseY: 4.35, phase: side * 1.4 });
      }

      sGrp.add(stGrp);
    } else {
      // --- B. RED GUARDIAN STATUE & ARCHES: FILL HOLES, MISSING BACK FACES & ADD ORNAMENTAL DETAIL ---
      const rx = -1.3; // Exact local X center of Red Guardian Statue in summoners_rift.glb
      // 1. Fitted Multi-Tiered Octagonal Stone & Gold Pedestal Plinth grounding Red statue onto deckY
      addPart(new THREE.CylinderGeometry(1.65, 1.92, 0.46, 8), stoneDarkMat, rx, deckY + 0.20, -13.7);
      addPart(new THREE.CylinderGeometry(1.42, 1.62, 0.42, 8), stoneMat, rx, deckY + 0.58, -13.8);
      addPart(new THREE.CylinderGeometry(1.48, 1.48, 0.12, 8), bronzeMat, rx, deckY + 0.78, -13.8);

      // 2. Sculpted 360° Rear Cloak, Dorsal Armor & Rear Hood/Cowl sealing Red statue's hollow back
      for (let ci = -2; ci <= 2; ci++) {
        const cx = rx + ci * 0.54;
        const cAng = ci * 0.15;
        const cz = -14.4 - Math.cos(cAng) * 0.45;
        addPart(new THREE.CylinderGeometry(0.42, 0.68, 6.2, 6), capeMat, cx, deckY + 3.6, cz, 0.14, cAng, 0, true);
      }
      addPart(new THREE.CylinderGeometry(1.55, 1.95, 2.2, 8), armorMat, rx, deckY + 6.4, -14.2, 0.10, 0, 0, true);
      addPart(new THREE.BoxGeometry(0.46, 3.0, 0.55), bronzeMat, rx, deckY + 6.8, -15.05);
      // Rear Hood/Cowl & Neck Mantle closing the back of Red statue's head
      addPart(new THREE.ConeGeometry(1.36, 2.8, 6), stoneMat, rx, deckY + 9.45, -13.95, -0.18, Math.PI / 6, 0, true);
      addPart(new THREE.CylinderGeometry(1.22, 1.56, 0.95, 8), stoneDarkMat, rx, deckY + 8.05, -14.05);
      // Rear Pauldron Back-Plates & Under-Shoulder Seals (closing hollow gaps behind/under Red's shoulders)
      for (const side of [-1, 1]) {
        addPart(new THREE.CylinderGeometry(1.05, 1.48, 2.15, 6), stoneMat, rx + side * 2.05, deckY + 7.25, -14.15, -0.16, 0, side * -0.34, true);
        addPart(new THREE.CylinderGeometry(0.86, 1.18, 1.55, 6), bronzeMat, rx + side * 2.22, deckY + 7.85, -14.08, -0.16, 0, side * -0.44);
        addPart(new THREE.SphereGeometry(1.08, 8, 6), armorMat, rx + side * 1.85, deckY + 6.75, -13.75);
      }

      // 3. Hovering Warm Arcane Palm Embers seated directly above Red statue's actual outstretched hands
      for (const [px, pz] of [[-4.95, -10.15], [2.35, -10.15]]) {
        const palmOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 1), glowMat);
        palmOrb.position.set(px, 4.38, pz);
        sGrp.add(palmOrb);
        sanctuaryAnimRefs.push({ orb: palmOrb, baseY: 4.38, phase: px * 0.5 });
      }

      // 4. Solid Rear Masonry Backing & Buttress Ribs sealing hollow backs of Red's central arch (behind GLB arch, clear of side openings)
      for (let i = -3; i <= 3; i++) {
        const ang = i * 0.18;
        const ax = Math.sin(ang) * 7.4;
        const az = -20.1 - (Math.cos(ang) - 1) * 3.8;
        addPart(new THREE.BoxGeometry(2.45, 16.2, 2.0), stoneDarkMat, ax, 8.2, az, 0, -ang, 0, true);
        addPart(new THREE.BoxGeometry(0.52, 15.6, 2.25), stoneMat, ax + Math.cos(ang) * 1.05, 8.0, az, 0, -ang, 0);
      }
    }

    // --- C. SHARED STEPPED SANCTUARY PARAPET, NATURAL CLIFF/PINE BACKDROP & BRAZIERS (BOTH TEAMS) ---
    // Grounded Stone Sanctuary Parapet Wall behind the apse + weathered rocky outcrops & dark-fantasy pines
    addPart(new THREE.BoxGeometry(38.0, 5.2, 2.4), stoneDarkMat, 0, 2.2, -23.4);
    addPart(new THREE.BoxGeometry(38.4, 0.52, 2.8), stoneMat, 0, 5.0, -23.4);
    for (let i = -5; i <= 5; i++) {
      const rx = i * 3.6;
      const rh = 5.4 + (Math.abs(i) % 3) * 1.5;
      addPart(new THREE.CylinderGeometry(1.8, 3.3, rh, 6), stoneDarkMat, rx, rh * 0.42, -26.0, 0, i * 0.7, 0);
      if (Math.abs(i) >= 3) {
        const px = rx + (i > 0 ? 0.8 : -0.8);
        const pz = -26.4;
        addPart(new THREE.ConeGeometry(2.8, 5.2, 7), cliffFoliageMat, px, 6.2, pz, 0, i * 0.5, 0);
        addPart(new THREE.ConeGeometry(2.1, 4.4, 7), cliffFoliageMat, px, 8.8, pz, 0, i * 0.8, 0);
      }
    }

    // 2 Flanking Carved Sanctuary Brazier Pedestals lighting the Guardian Statue & Archway
    for (const side of [-1, 1]) {
      const bx = side * 4.9;
      const bz = -9.9;
      addPart(new THREE.CylinderGeometry(0.56, 0.78, 2.8, 8), stoneMat, bx, deckY + 1.40, bz, 0, 0, 0, true);
      addPart(new THREE.CylinderGeometry(0.68, 0.68, 0.16, 8), bronzeMat, bx, deckY + 2.75, bz);
      addPart(new THREE.CylinderGeometry(0.88, 0.60, 0.44, 8), bronzeMat, bx, deckY + 3.04, bz);
      addPart(new THREE.CylinderGeometry(0.76, 0.48, 0.34, 8), armorMat, bx, deckY + 3.40, bz);
      const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), flameMat);
      flame.position.set(bx, deckY + 3.95, bz);
      flame.scale.set(0.95, 1.45, 0.95);
      sGrp.add(flame);
      sanctuaryAnimRefs.push({ flame, baseY: deckY + 3.95, phase: side * 1.9 + (isBlue ? 0 : 2.1) });
    }

    // Sanctuary Front Light + Soft Rear Twilight Rim Light (makes statues & arches sculptural 360°)
    const fLight = new THREE.PointLight(glowHex, 4.8, 30);
    fLight.position.set(0, deckY + 7.2, -8.8);
    sGrp.add(fLight);
    const bLight = new THREE.PointLight(0x94a3b8, 2.4, 34);
    bLight.position.set(0, 11.5, -26.5);
    sGrp.add(bLight);

    scene.add(sGrp);
  }

  // 3. Dark-Fantasy Stone Map Boundary Pillars & 10m Invisible Perimeter Walls (carved clear of Fountain Alcoves)
  const borderStoneMat = new THREE.MeshStandardMaterial({ map: fTex.obsidian, color: 0x809098, roughness: 0.86, metalness: 0.14 });
  const borderCapMat = new THREE.MeshStandardMaterial({ color: 0x3b4c5e, roughness: 0.65, metalness: 0.25 });
  const invisWallMat = new THREE.MeshBasicMaterial({ visible: false });
  const bBound = 118.2;
  for (const [wx, wz, ww, wd] of [
    [-7.5, -bBound, 221.4, 1.2],
    [7.5, bBound, 221.4, 1.2],
    [-bBound, -7.5, 1.2, 221.4],
    [bBound, 7.5, 1.2, 221.4],
  ]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, 10, wd), invisWallMat);
    wall.position.set(wx, 5, wz);
    freezeStatic(wall);
    scene.add(wall);
  }
  const pillarGeo = new THREE.CylinderGeometry(0.9, 1.25, 4.6, 6);
  const capGeo = new THREE.CylinderGeometry(1.15, 0.95, 0.55, 6);
  for (let d = -112; d <= 112; d += 16) {
    for (const [px, pz] of [[d, -118.2], [d, 118.2], [-118.2, d], [118.2, d]]) {
      if ((px < -103 && pz > 103) || (px > 103 && pz < -103)) continue;
      const pMesh = new THREE.Mesh(pillarGeo, borderStoneMat);
      pMesh.position.set(px, 2.3, pz);
      freezeStatic(pMesh);
      scene.add(pMesh);
      const cMesh = new THREE.Mesh(capGeo, borderCapMat);
      cMesh.position.set(px, 4.85, pz);
      freezeStatic(cMesh);
      scene.add(cMesh);
    }
  }

  // Underground Iso 1v1 Domain underneath the main map (Y = -60, 35m radius purple dome)
  const isoArena = new THREE.Group();
  isoArena.position.set(0, ISO_ARENA_Y, 0);
  isoArena.visible = false;
  const arenaFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(ISO_ARENA_RADIUS, ISO_ARENA_RADIUS, 0.8, 64),
    new THREE.MeshBasicMaterial({ color: 0x16082e })
  );
  arenaFloor.position.y = -0.4;
  isoArena.add(arenaFloor);

  for (const [rIn, rOut, col, op] of [
    [10.0, 10.35, 0x9333ea, 0.55],
    [22.0, 22.35, 0xa855f7, 0.50],
    [ISO_ARENA_RADIUS - 1.0, ISO_ARENA_RADIUS, 0xc084fc, 0.92],
  ]) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(rIn, rOut, 64),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    isoArena.add(ring);
  }

  // Translucent 35m purple dome + crisp geometric lattice frame
  const arenaDome = new THREE.Mesh(
    new THREE.SphereGeometry(ISO_ARENA_RADIUS, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x6d28d9, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
  );
  isoArena.add(arenaDome);
  const arenaDomeGrid = new THREE.Mesh(
    new THREE.SphereGeometry(ISO_ARENA_RADIUS - 0.15, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xc084fc, wireframe: true, transparent: true, opacity: 0.25, depthWrite: false })
  );
  isoArena.add(arenaDomeGrid);
  scene.add(isoArena);

  return {
    minimapBase,
    grassMeshes,
    fountainAnimRefs: sanctuaryAnimRefs,
    isoArena,
    riverMat,
    riverMistMat,
    riverTex: fTex.river,
    riverWakeUniform,
    riverTimeUniform,
    _wakeState: new Map(),
    _wakeIdx: 0,
    drakeRune,
    baronRune,
    buffRunes,
    sun,
    cloudsGroup,
    skyDome,
    sunDisc,
    spores,
    brushFireflies,
    brazierAnim,
  };
}

export function updateMapVisuals(mapRefs, time, localPlayer, champions = null) {
  if (!mapRefs) return;
  if (mapRefs.skyDome && localPlayer?.pos) {
    mapRefs.skyDome.position.set(localPlayer.pos.x, 0, localPlayer.pos.z);
  }
  if (mapRefs.sunDisc && localPlayer?.pos) {
    mapRefs.sunDisc.position.set(localPlayer.pos.x + 48, 74, localPlayer.pos.z - 36);
  }
  if (mapRefs.cloudsGroup) {
    mapRefs.cloudsGroup.rotation.y = time * 0.008;
  }
  if (mapRefs.spores) {
    mapRefs.spores.position.y = Math.sin(time * 0.9) * 0.45;
    mapRefs.spores.rotation.y = time * 0.015;
  }
  if (mapRefs.brushFireflies) {
    mapRefs.brushFireflies.position.y = Math.sin(time * 1.6) * 0.18;
  }
  if (mapRefs.brazierAnim) {
    const { flameInst, flameMat, spots, dummy } = mapRefs.brazierAnim;
    flameMat.opacity = 0.84 + Math.sin(time * 9.0) * 0.12;
    for (let i = 0; i < spots.length; i++) {
      const b = spots[i];
      const pulse = 0.92 + Math.sin(time * 7.5 + b.phase) * 0.12 + Math.cos(time * 13.0 + b.phase * 1.7) * 0.06;
      dummy.position.set(b.x, 5.1 + Math.sin(time * 5.5 + b.phase) * 0.05, b.z);
      dummy.rotation.set(0, time * 1.2 + b.phase, 0);
      dummy.scale.set(pulse, 1.35 * pulse, pulse);
      dummy.updateMatrix();
      flameInst.setMatrixAt(i, dummy.matrix);
    }
    flameInst.instanceMatrix.needsUpdate = true;
  }
  if (mapRefs.riverTimeUniform) {
    mapRefs.riverTimeUniform.value = time;
  }
  if (mapRefs.riverWakeUniform && mapRefs._wakeState) {
    const units = Array.isArray(champions) && champions.length > 0
      ? champions
      : (localPlayer ? [localPlayer] : []);
    const wakeArr = mapRefs.riverWakeUniform.value;
    for (let ui = 0; ui < units.length; ui++) {
      const c = units[ui];
      if (!c || !c.alive || !c.pos) continue;
      const key = c.id || `u_${ui}`;
      if (c.pos.y <= -2.0 || c.pos.y >= 0.45) {
        mapRefs._wakeState.delete(key);
        continue;
      }
      const inRiver = isPointInRiver(c.pos.x, c.pos.z);
      if (!inRiver) {
        mapRefs._wakeState.delete(key);
        continue;
      }
      const prev = mapRefs._wakeState.get(key);
      if (!prev) {
        mapRefs._wakeState.set(key, { x: c.pos.x, z: c.pos.z, distAcc: 0 });
        const slot = mapRefs._wakeIdx % wakeArr.length;
        mapRefs._wakeIdx = (slot + 1) % wakeArr.length;
        wakeArr[slot].set(c.pos.x, c.pos.z, time, 0.55);
        continue;
      }
      const dx = c.pos.x - prev.x;
      const dz = c.pos.z - prev.z;
      const step = Math.hypot(dx, dz);
      prev.x = c.pos.x;
      prev.z = c.pos.z;
      if (step > 6.0) {
        prev.distAcc = 0;
        continue;
      }
      prev.distAcc += step;
      if (prev.distAcc >= 0.65) {
        prev.distAcc = 0;
        const speedNorm = Math.max(0.45, Math.min(0.95, (c.stats?.moveSpeed || 340) / 420));
        const slot = mapRefs._wakeIdx % wakeArr.length;
        mapRefs._wakeIdx = (slot + 1) % wakeArr.length;
        wakeArr[slot].set(c.pos.x, c.pos.z, time, speedNorm);
      }
    }
  }
  if (mapRefs.riverMat) {
    mapRefs.riverMat.opacity = 0.84 + Math.sin(time * 1.4) * 0.03;
  }
  if (mapRefs.riverMistMat) {
    mapRefs.riverMistMat.opacity = 0.045 + Math.sin(time * 1.8) * 0.02;
  }
  if (mapRefs.riverTex) {
    mapRefs.riverTex.offset.x = (time * 0.042) % 1.0;
    mapRefs.riverTex.offset.y = Math.sin(time * 0.6) * 0.06;
  }
  if (mapRefs.drakeRune) mapRefs.drakeRune.rotation.z = time * 0.35;
  if (mapRefs.baronRune) mapRefs.baronRune.rotation.z = -time * 0.45;
  for (const r of mapRefs.buffRunes || []) {
    r.rotation.z = time * 0.28;
  }
  for (const ref of mapRefs.fountainAnimRefs || []) {
    if (ref.orb) {
      ref.orb.rotation.y = time * 1.3;
      ref.orb.position.y = ref.baseY + Math.sin(time * 2.4 + (ref.phase || 0)) * 0.14;
    }
    if (ref.flame) {
      const pulse = 0.92 + Math.sin(time * 7.2 + (ref.phase || 0)) * 0.12;
      ref.flame.rotation.y = time * 1.4 + (ref.phase || 0);
      ref.flame.scale.set(0.95 * pulse, 1.45 * pulse, 0.95 * pulse);
      ref.flame.position.y = ref.baseY + Math.sin(time * 5.5 + (ref.phase || 0)) * 0.04;
    }
  }

  const activeBrush = localPlayer?.brushId;
  for (const grp of mapRefs.grassMeshes || []) {
    const inside = activeBrush && grp.userData.brushId === activeBrush;
    const mat = grp.userData.mat;
    mat.opacity = inside ? 0.55 : 1.0;
    mat.depthWrite = !inside;
    grp.rotation.z = Math.sin(time * 1.8 + grp.position.x * 0.1) * 0.025;
    grp.rotation.x = Math.cos(time * 1.4 + grp.position.z * 0.1) * 0.018;
  }
}
