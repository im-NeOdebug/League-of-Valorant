import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  TURRET_DEFS,
  INHIB_DEFS,
  NEXUS_DEFS,
  JUNGLE_CAMP_DEFS,
  LANE_WAYPOINTS,
  ISO_ARENA_Y,
  resolveCircleCollisions,
  resolveSweptWallCollisions,
  getGroundHeight,
  isPointInsideWall,
  setSolidStructures,
} from './map.js';
import { isWorldPointSolid } from './map_nav.js';
import { applyDamage } from './stats.js';
import { soundEngine } from './audio.js';
import {
  getContactShadowTexture,
  createChampionMesh,
  animateChampionMesh,
  loadControlWardMesh,
  getCachedControlWardGLTF,
  buildControlWardInstance,
} from './models.js';

const monsterGltfLoader = new GLTFLoader();
const monsterGlbCache = new Map();
const turretGlbCache = new Map();
const minionGlbCache = new Map();
const nexusGlbCache = new Map();
let fireballGlbPromise = null;

const ENT_ASSET_VER = 'v=8';

function loadMonsterGLB(type) {
  if (monsterGlbCache.has(type)) return monsterGlbCache.get(type);
  const p = new Promise((resolve, reject) => {
    monsterGltfLoader.load(`./assets/models/monster_${type}.glb?${ENT_ASSET_VER}`, resolve, undefined, reject);
  });
  monsterGlbCache.set(type, p);
  return p;
}

function loadNexusGLB(team) {
  if (nexusGlbCache.has(team)) return nexusGlbCache.get(team);
  const p = new Promise((resolve, reject) => {
    monsterGltfLoader.load(`./assets/models/nexus_${team}.glb?${ENT_ASSET_VER}`, resolve, undefined, reject);
  });
  nexusGlbCache.set(team, p);
  return p;
}

function loadMinionGLB(team, mType) {
  const key = `${team}_${mType}`;
  if (minionGlbCache.has(key)) return minionGlbCache.get(key);
  const p = new Promise((resolve, reject) => {
    monsterGltfLoader.load(`./assets/models/minion_${key}.glb?${ENT_ASSET_VER}`, resolve, undefined, reject);
  });
  minionGlbCache.set(key, p);
  return p;
}

function loadTurretGLB(team) {
  if (turretGlbCache.has(team)) return turretGlbCache.get(team);
  const p = new Promise((resolve, reject) => {
    monsterGltfLoader.load(`./assets/models/turret_${team}.glb?${ENT_ASSET_VER}`, resolve, undefined, reject);
  });
  turretGlbCache.set(team, p);
  return p;
}

function loadFireballGLB() {
  if (fireballGlbPromise) return fireballGlbPromise;
  fireballGlbPromise = new Promise((resolve, reject) => {
    monsterGltfLoader.load(`./assets/models/vfx_turret_fireball.glb?${ENT_ASSET_VER}`, resolve, undefined, reject);
  });
  return fireballGlbPromise;
}

// ==================== HIGH-RES PROCEDURAL PBR TEXTURES FOR TURRETS ====================
let turretPbrCache = null;
const turretTeamMaterialCache = new Map();

function _pbrHash2(ix, iy, seed) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function _pbrPeriodicNoise(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const ix0 = Math.floor(x);
  const iy0 = Math.floor(y);
  const fx = x - ix0;
  const fy = y - iy0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix0 % period) + period) % period;
  const y0 = ((iy0 % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const n00 = _pbrHash2(x0, y0, seed);
  const n10 = _pbrHash2(x1, y0, seed);
  const n01 = _pbrHash2(x0, y1, seed);
  const n11 = _pbrHash2(x1, y1, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function _pbrPeriodicFbm(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += _pbrPeriodicNoise(u, v, p, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function _pbrSmoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function _makeCanvasTex(canvas, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function _buildNormalCanvasFromHeight(heightArr, size, strength) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;
      const hL = heightArr[y * size + xm];
      const hR = heightArr[y * size + xp];
      const hU = heightArr[ym * size + x];
      const hD = heightArr[yp * size + x];
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return _makeCanvasTex(canvas, false);
}

function _buildClothMaps() {
  // 3. Woven Banner Cloth PBR Set (512x512): Vertical drape folds, per-thread linen weave & weathered metallic hem trim
  const cSize = 512;
  const cHeight = new Float32Array(cSize * cSize);
  const cColCanvas = document.createElement('canvas');
  cColCanvas.width = cSize;
  cColCanvas.height = cSize;
  const cColCtx = cColCanvas.getContext('2d');
  const cColImg = cColCtx.createImageData(cSize, cSize);

  const cRoughCanvas = document.createElement('canvas');
  cRoughCanvas.width = cSize;
  cRoughCanvas.height = cSize;
  const cRoughCtx = cRoughCanvas.getContext('2d');
  const cRoughImg = cRoughCtx.createImageData(cSize, cSize);

  const cMetalCanvas = document.createElement('canvas');
  cMetalCanvas.width = cSize;
  cMetalCanvas.height = cSize;
  const cMetalCtx = cMetalCanvas.getContext('2d');
  const cMetalImg = cMetalCtx.createImageData(cSize, cSize);

  const threads = 64;
  for (let y = 0; y < cSize; y++) {
    const v = y / cSize;
    for (let x = 0; x < cSize; x++) {
      const u = x / cSize;
      const idx = y * cSize + x;
      const p4 = idx * 4;

      // Subtle vertical cloth drape folds (periodic in u, gently swaying down v)
      const foldWarp = (_pbrPeriodicFbm(u, v, 4, 2, 797) - 0.5) * 0.45;
      const foldPrimary = Math.sin(u * Math.PI * 4 + foldWarp + Math.sin(v * Math.PI * 2) * 0.18);
      const foldSecondary = Math.sin(u * Math.PI * 8 - foldWarp * 0.7 + 0.9);
      const drapeH = 0.5 + 0.34 * foldPrimary + 0.16 * foldSecondary;
      const drapeShade = 0.89 + 0.085 * foldPrimary + 0.035 * foldSecondary;

      // Crisp per-thread warp & weft linen weave
      const tx = u * threads;
      const ty = v * threads;
      const ix = Math.floor(tx) % threads;
      const iy = Math.floor(ty) % threads;
      const fx = tx - Math.floor(tx);
      const fy = ty - Math.floor(ty);
      const warpOver = ((ix + iy) & 1) === 0;
      const warpSlub = (_pbrHash2(ix, 0, 823) - 0.5) * 0.12;
      const weftSlub = (_pbrHash2(0, iy, 839) - 0.5) * 0.12;
      const warpProfile = Math.sin(fx * Math.PI);
      const weftProfile = Math.sin(fy * Math.PI);
      const weaveH = warpOver
        ? 0.58 * warpProfile + 0.22 * weftProfile + warpSlub
        : 0.58 * weftProfile + 0.22 * warpProfile + weftSlub;
      const fiberFuzz = _pbrPeriodicFbm(u, v, 16, 3, 811);

      // Subtle weathered darker hem band & metallic braided thread weave near tile borders (periodic in v)
      const dHem = Math.min(v, 1 - v);
      const hemBand = 1 - _pbrSmoothstep(0.08, 0.15, dHem);
      const hemEdgeWear = 1 - _pbrSmoothstep(0.015, 0.065, dHem);
      const hemThreadBand =
        _pbrSmoothstep(0.042, 0.052, dHem) * (1 - _pbrSmoothstep(0.068, 0.078, dHem));
      const braidPattern = 0.5 + 0.5 * Math.sin((u * 48 + (iy & 1) * 0.5) * Math.PI * 2);
      const metallicThread = hemThreadBand * (0.45 + 0.55 * braidPattern);
      const grimeNoise = _pbrPeriodicFbm(u, v, 8, 3, 857);
      const hemWeatherDarken = hemBand * (0.14 + 0.12 * grimeNoise) + hemEdgeWear * 0.12;

      // Combined heightfield for crisp folds + linen threads + raised metallic trim stitch
      cHeight[idx] = drapeH * 1.15 + weaveH * 0.65 + (fiberFuzz - 0.5) * 0.10 + metallicThread * 0.28;

      // Linen thread shading (0.78-1.0 on main banner body) + darker weathered/metallic hem weave
      let lum = 0.80 + weaveH * 0.15 + (fiberFuzz - 0.5) * 0.07;
      lum *= drapeShade;
      lum = Math.max(0.78, Math.min(1.0, lum));
      lum *= 1 - hemWeatherDarken;
      lum = Math.max(0.56, Math.min(1.0, lum + metallicThread * 0.28));

      // Warm metallic gold/silver glint on braided hem stitch without overriding team fabric color elsewhere
      const rCol = Math.round(Math.min(255, lum * (1 + metallicThread * 0.22) * 255));
      const gCol = Math.round(Math.min(255, lum * (1 + metallicThread * 0.15) * 255));
      const bCol = Math.round(Math.min(255, lum * (1 - metallicThread * 0.05) * 255));
      cColImg.data[p4] = rCol;
      cColImg.data[p4 + 1] = gCol;
      cColImg.data[p4 + 2] = bCol;
      cColImg.data[p4 + 3] = 255;

      // Matte linen roughness (0.78-0.92), smoother satin-metal sheen on hem stitch (0.38-0.52)
      let cRough = 0.90 - weaveH * 0.10 + (fiberFuzz - 0.5) * 0.05 + hemEdgeWear * 0.04;
      cRough = cRough * (1 - metallicThread * 0.52) + metallicThread * 0.16;
      cRough = Math.max(0.38, Math.min(0.92, cRough));
      const crByte = Math.round(cRough * 255);
      cRoughImg.data[p4] = crByte;
      cRoughImg.data[p4 + 1] = crByte;
      cRoughImg.data[p4 + 2] = crByte;
      cRoughImg.data[p4 + 3] = 255;

      // Low cloth metalness (0.04) rising cleanly on metallic hem embroidery threads (0.55-0.72)
      const cMetal = Math.max(0.04, Math.min(0.72, 0.04 + metallicThread * 0.66));
      const cmByte = Math.round(cMetal * 255);
      cMetalImg.data[p4] = cmByte;
      cMetalImg.data[p4 + 1] = cmByte;
      cMetalImg.data[p4 + 2] = cmByte;
      cMetalImg.data[p4 + 3] = 255;
    }
  }
  cColCtx.putImageData(cColImg, 0, 0);
  cRoughCtx.putImageData(cRoughImg, 0, 0);
  cMetalCtx.putImageData(cMetalImg, 0, 0);

  return {
    map: _makeCanvasTex(cColCanvas, true),
    normalMap: _buildNormalCanvasFromHeight(cHeight, cSize, 3.2),
    roughnessMap: _makeCanvasTex(cRoughCanvas, false),
    metalnessMap: _makeCanvasTex(cMetalCanvas, false),
  };
}

function getTurretPBRTextureSet() {
  if (turretPbrCache) return turretPbrCache;

  // 1. Mineral Stone PBR Set (512x512): Granite/basalt grain, quartz flecks, ashlar chisel seams & bevels
  const sSize = 512;
  const sHeight = new Float32Array(sSize * sSize);
  const sColCanvas = document.createElement('canvas');
  sColCanvas.width = sSize;
  sColCanvas.height = sSize;
  const sColCtx = sColCanvas.getContext('2d');
  const sColImg = sColCtx.createImageData(sSize, sSize);

  const sRoughCanvas = document.createElement('canvas');
  sRoughCanvas.width = sSize;
  sRoughCanvas.height = sSize;
  const sRoughCtx = sRoughCanvas.getContext('2d');
  const sRoughImg = sRoughCtx.createImageData(sSize, sSize);

  const sMetalCanvas = document.createElement('canvas');
  sMetalCanvas.width = sSize;
  sMetalCanvas.height = sSize;
  const sMetalCtx = sMetalCanvas.getContext('2d');
  const sMetalImg = sMetalCtx.createImageData(sSize, sSize);

  for (let y = 0; y < sSize; y++) {
    const v = y / sSize;
    for (let x = 0; x < sSize; x++) {
      const u = x / sSize;
      const idx = y * sSize + x;
      const p4 = idx * 4;

      // Subtle warp so chisel joints look hand-dressed rather than laser-straight
      const warpU = (_pbrPeriodicFbm(u, v, 8, 2, 11) - 0.5) * 0.016;
      const warpV = (_pbrPeriodicFbm(u, v, 8, 2, 23) - 0.5) * 0.016;
      const rows = 2;
      const cols = 2;
      const rScaled = ((v + warpV) * rows + rows) % rows;
      const rowIdx = Math.floor(rScaled);
      const rowFrac = rScaled - rowIdx;
      const stagger = (rowIdx % 2) * 0.5;
      const cScaled = ((u + warpU) * cols + stagger + cols) % cols;
      const colIdx = Math.floor(cScaled);
      const colFrac = cScaled - colIdx;

      const dEdge = Math.min(rowFrac, 1 - rowFrac, colFrac, 1 - colFrac);
      const jointMask = 1 - _pbrSmoothstep(0.018, 0.042, dEdge);
      const bevelMask = _pbrSmoothstep(0.025, 0.09, dEdge);

      const blockRnd = _pbrHash2(colIdx, rowIdx, 77);
      const grainCoarse = _pbrPeriodicFbm(u, v, 8, 4, 101);
      const grainFine = _pbrPeriodicFbm(u, v, 32, 3, 211);
      const pitNoise = _pbrPeriodicNoise(u, v, 64, 307);
      const pitMask = pitNoise < 0.20 ? (0.20 - pitNoise) / 0.20 : 0;
      const fleckNoise = _pbrPeriodicNoise(u, v, 128, 409);
      const quartzFleck = fleckNoise > 0.80 ? (fleckNoise - 0.80) / 0.20 : 0;
      const darkFleck = fleckNoise < 0.14 ? (0.14 - fleckNoise) / 0.14 : 0;
      const dampWear = _pbrSmoothstep(0.56, 0.82, _pbrPeriodicFbm(u, v, 4, 3, 503)) * (0.45 + 0.55 * (1 - bevelMask));

      // Heightfield for tangent normal map
      let h = 0.55 + (grainCoarse - 0.5) * 0.28 + (grainFine - 0.5) * 0.14;
      h += quartzFleck * 0.18 - pitMask * 0.34 - darkFleck * 0.08;
      h = h * (0.45 + 0.55 * bevelMask) - jointMask * 0.52;
      sHeight[idx] = h;

      // Normalized bright-mid mineral stone albedo (multiplies cleanly with calibrated stone mat.color)
      let lum = 0.66 + (blockRnd - 0.5) * 0.10 + (grainCoarse - 0.5) * 0.18 + (grainFine - 0.5) * 0.10;
      lum += quartzFleck * 0.24 - darkFleck * 0.16 - pitMask * 0.18;
      lum += (1 - jointMask) * (1 - bevelMask) * 0.07; // chiseled edge catchlight
      lum *= 1 - jointMask * 0.52;
      lum *= 1 - dampWear * 0.14;
      lum = Math.max(0.28, Math.min(0.98, lum));

      const rCol = Math.round(Math.min(255, lum * (1 - dampWear * 0.05) * 255));
      const gCol = Math.round(Math.min(255, lum * (1 + dampWear * 0.02) * 255));
      const bCol = Math.round(Math.min(255, lum * (1 + (blockRnd - 0.5) * 0.04) * 255));
      sColImg.data[p4] = rCol;
      sColImg.data[p4 + 1] = gCol;
      sColImg.data[p4 + 2] = bCol;
      sColImg.data[p4 + 3] = 255;

      // Roughness: 0.68-0.92 matte porous rock, dipping to 0.46-0.56 on chiseled quartz facets
      let rough = 0.76 + (grainFine - 0.5) * 0.14 + pitMask * 0.14 + jointMask * 0.12;
      rough -= quartzFleck * 0.28;
      rough -= (1 - bevelMask) * (1 - jointMask) * 0.14;
      rough -= dampWear * 0.08;
      rough = Math.max(0.46, Math.min(0.92, rough));
      const roughByte = Math.round(rough * 255);
      sRoughImg.data[p4] = roughByte;
      sRoughImg.data[p4 + 1] = roughByte;
      sRoughImg.data[p4 + 2] = roughByte;
      sRoughImg.data[p4 + 3] = 255;

      // Metalness: very low 0.04-0.12 (pure mineral rock, faint mica glint on quartz)
      const metal = Math.max(0.04, Math.min(0.12, 0.05 + quartzFleck * 0.07 - jointMask * 0.02));
      const metalByte = Math.round(metal * 255);
      sMetalImg.data[p4] = metalByte;
      sMetalImg.data[p4 + 1] = metalByte;
      sMetalImg.data[p4 + 2] = metalByte;
      sMetalImg.data[p4 + 3] = 255;
    }
  }
  sColCtx.putImageData(sColImg, 0, 0);
  sRoughCtx.putImageData(sRoughImg, 0, 0);
  sMetalCtx.putImageData(sMetalImg, 0, 0);

  // 2. Hammered & Brushed Metal PBR Set (512x512): Brushed iron/steel + antique bronze + rivets + patina
  const mSize = 512;
  const mHeight = new Float32Array(mSize * mSize);
  const mIronCanvas = document.createElement('canvas');
  mIronCanvas.width = mSize;
  mIronCanvas.height = mSize;
  const mIronCtx = mIronCanvas.getContext('2d');
  const mIronImg = mIronCtx.createImageData(mSize, mSize);

  const mBronzeCanvas = document.createElement('canvas');
  mBronzeCanvas.width = mSize;
  mBronzeCanvas.height = mSize;
  const mBronzeCtx = mBronzeCanvas.getContext('2d');
  const mBronzeImg = mBronzeCtx.createImageData(mSize, mSize);

  const mRoughCanvas = document.createElement('canvas');
  mRoughCanvas.width = mSize;
  mRoughCanvas.height = mSize;
  const mRoughCtx = mRoughCanvas.getContext('2d');
  const mRoughImg = mRoughCtx.createImageData(mSize, mSize);

  const mMetalCanvas = document.createElement('canvas');
  mMetalCanvas.width = mSize;
  mMetalCanvas.height = mSize;
  const mMetalCtx = mMetalCanvas.getContext('2d');
  const mMetalImg = mMetalCtx.createImageData(mSize, mSize);

  // Precompute jittered 8x8 hammered dimple centers (periodic in [0,1))
  const dimpleGrid = 8;
  const dimpleCenters = [];
  for (let gy = 0; gy < dimpleGrid; gy++) {
    for (let gx = 0; gx < dimpleGrid; gx++) {
      dimpleCenters.push([
        (gx + 0.18 + _pbrHash2(gx, gy, 601) * 0.64) / dimpleGrid,
        (gy + 0.18 + _pbrHash2(gx, gy, 617) * 0.64) / dimpleGrid,
        0.048 + _pbrHash2(gx, gy, 631) * 0.022,
      ]);
    }
  }

  for (let y = 0; y < mSize; y++) {
    const v = y / mSize;
    for (let x = 0; x < mSize; x++) {
      const u = x / mSize;
      const idx = y * mSize + x;
      const p4 = idx * 4;

      // Armor plate grid (2x2 plates per tile) + chamfered seam + corner rivets
      const pu = (u * 2) % 1;
      const pv = (v * 2) % 1;
      const dPlate = Math.min(pu, 1 - pu, pv, 1 - pv);
      const seamMask = 1 - _pbrSmoothstep(0.012, 0.030, dPlate);
      const plateBevel = _pbrSmoothstep(0.018, 0.055, dPlate);

      // Corner rivets inside each forged plate
      const rx = Math.min(Math.abs(pu - 0.11), Math.abs(pu - 0.89));
      const ry = Math.min(Math.abs(pv - 0.11), Math.abs(pv - 0.89));
      const rDist = Math.hypot(rx, ry);
      const rivetCap = 1 - _pbrSmoothstep(0.020, 0.036, rDist);
      const rivetCollar = (1 - _pbrSmoothstep(0.032, 0.052, rDist)) * (1 - rivetCap);

      // Periodic hammered dimple field (checks 3x3 neighborhood)
      const cgx = Math.floor(u * dimpleGrid);
      const cgy = Math.floor(v * dimpleGrid);
      let bestDimple = 1.0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const ngx = ((cgx + ox) % dimpleGrid + dimpleGrid) % dimpleGrid;
          const ngy = ((cgy + oy) % dimpleGrid + dimpleGrid) % dimpleGrid;
          const dc = dimpleCenters[ngy * dimpleGrid + ngx];
          let du = Math.abs(u - dc[0]);
          let dv = Math.abs(v - dc[1]);
          if (du > 0.5) du = 1 - du;
          if (dv > 0.5) dv = 1 - dv;
          const distNorm = Math.hypot(du, dv) / dc[2];
          if (distNorm < bestDimple) bestDimple = distNorm;
        }
      }
      const dimpleBowl = bestDimple < 1.0 ? Math.cos(bestDimple * Math.PI * 0.5) : 0;

      // Directional brushed grain
      const brushFine = _pbrPeriodicNoise(u, (v * 8 + u * 0.25) % 1, 16, 701);
      const brushMicro = _pbrPeriodicNoise(u, (v * 16) % 1, 32, 719);
      const brush = brushFine * 0.65 + brushMicro * 0.35;
      const patinaNoise = _pbrPeriodicFbm(u, v, 8, 3, 733);

      // Patina / soot concentrates in seams, rivet collars, and deep dimple hollows
      const creviceFactor = Math.min(1, seamMask * 0.92 + rivetCollar * 0.72 + dimpleBowl * 0.42 * patinaNoise);

      // Heightfield
      let mh = 0.58 - dimpleBowl * 0.22 + (brush - 0.5) * 0.09;
      mh = mh * (0.45 + 0.55 * plateBevel) - seamMask * 0.45 + rivetCap * 0.42 - rivetCollar * 0.14;
      mHeight[idx] = mh;

      // Iron / Steel albedo (normalized bright-mid so baseColor/tint multiplies cleanly)
      let ironLum = 0.70 + (brush - 0.5) * 0.18 + (1 - plateBevel) * (1 - seamMask) * 0.12 + rivetCap * 0.16;
      ironLum *= 1 - creviceFactor * 0.44;
      ironLum = Math.max(0.32, Math.min(0.96, ironLum));
      mIronImg.data[p4] = Math.round(ironLum * 0.96 * 255);
      mIronImg.data[p4 + 1] = Math.round(ironLum * 0.99 * 255);
      mIronImg.data[p4 + 2] = Math.round(Math.min(255, ironLum * 1.04 * 255));
      mIronImg.data[p4 + 3] = 255;

      // Antique Bronze albedo (warm burnished bronze + subtle verdigris/umber patina in crevices)
      let bronzeLum = 0.74 + (brush - 0.5) * 0.18 + (1 - plateBevel) * (1 - seamMask) * 0.14 + rivetCap * 0.16;
      bronzeLum *= 1 - creviceFactor * 0.40;
      bronzeLum = Math.max(0.34, Math.min(0.98, bronzeLum));
      const verdigris = creviceFactor * _pbrSmoothstep(0.42, 0.75, patinaNoise);
      mBronzeImg.data[p4] = Math.round(Math.max(40, bronzeLum * (1.02 - verdigris * 0.30) * 255));
      mBronzeImg.data[p4 + 1] = Math.round(Math.max(45, bronzeLum * (0.94 + verdigris * 0.08) * 255));
      mBronzeImg.data[p4 + 2] = Math.round(Math.max(40, bronzeLum * (0.82 + verdigris * 0.12) * 255));
      mBronzeImg.data[p4 + 3] = 255;

      // Roughness: 0.24-0.48 (brushed bare alloy 0.24-0.32, oxidized patina crevices up to 0.48)
      let mRough = 0.26 + (1 - brush) * 0.07 + creviceFactor * 0.21 - rivetCap * 0.04;
      mRough = Math.max(0.24, Math.min(0.48, mRough));
      const mRoughByte = Math.round(mRough * 255);
      mRoughImg.data[p4] = mRoughByte;
      mRoughImg.data[p4 + 1] = mRoughByte;
      mRoughImg.data[p4 + 2] = mRoughByte;
      mRoughImg.data[p4 + 3] = 255;

      // Metalness: 0.82-0.95 bare alloy dipping to 0.45 in oxidized patina crevices
      let mMetal = 0.92 - (1 - brush) * 0.05 + rivetCap * 0.03 - creviceFactor * 0.45;
      mMetal = Math.max(0.45, Math.min(0.95, mMetal));
      const mMetalByte = Math.round(mMetal * 255);
      mMetalImg.data[p4] = mMetalByte;
      mMetalImg.data[p4 + 1] = mMetalByte;
      mMetalImg.data[p4 + 2] = mMetalByte;
      mMetalImg.data[p4 + 3] = 255;
    }
  }
  mIronCtx.putImageData(mIronImg, 0, 0);
  mBronzeCtx.putImageData(mBronzeImg, 0, 0);
  mRoughCtx.putImageData(mRoughImg, 0, 0);
  mMetalCtx.putImageData(mMetalImg, 0, 0);

  turretPbrCache = {
    stone: {
      map: _makeCanvasTex(sColCanvas, true),
      normalMap: _buildNormalCanvasFromHeight(sHeight, sSize, 3.6),
      roughnessMap: _makeCanvasTex(sRoughCanvas, false),
      metalnessMap: _makeCanvasTex(sMetalCanvas, false),
    },
    metal: {
      ironMap: _makeCanvasTex(mIronCanvas, true),
      bronzeMap: _makeCanvasTex(mBronzeCanvas, true),
      normalMap: _buildNormalCanvasFromHeight(mHeight, mSize, 3.2),
      roughnessMap: _makeCanvasTex(mRoughCanvas, false),
      metalnessMap: _makeCanvasTex(mMetalCanvas, false),
    },
    cloth: _buildClothMaps(),
  };
  return turretPbrCache;
}

function _clonePbrTex(baseTex, rx, ry) {
  const t = baseTex.clone();
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = baseTex.colorSpace;
  t.anisotropy = baseTex.anisotropy;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

function getTurretTeamMaterials(team) {
  if (turretTeamMaterialCache.has(team)) return turretTeamMaterialCache.get(team);
  const pbr = getTurretPBRTextureSet();
  const isBlue = team === 'blue';

  const makeStoneMat = (rx, ry, tintHex, polygonOffset = false) =>
    new THREE.MeshStandardMaterial({
      color: tintHex,
      map: _clonePbrTex(pbr.stone.map, rx, ry),
      normalMap: _clonePbrTex(pbr.stone.normalMap, rx, ry),
      normalScale: new THREE.Vector2(0.88, 0.88),
      roughnessMap: _clonePbrTex(pbr.stone.roughnessMap, rx, ry),
      metalnessMap: _clonePbrTex(pbr.stone.metalnessMap, rx, ry),
      roughness: 1.0,
      metalness: 1.0,
      envMapIntensity: 0.75,
      polygonOffset,
      polygonOffsetFactor: polygonOffset ? 1 : 0,
      polygonOffsetUnits: polygonOffset ? 1 : 0,
    });

  const makeMetalMat = (baseMap, rx, ry, tintHex, envInt) =>
    new THREE.MeshStandardMaterial({
      color: tintHex,
      map: _clonePbrTex(baseMap, rx, ry),
      normalMap: _clonePbrTex(pbr.metal.normalMap, rx, ry),
      normalScale: new THREE.Vector2(0.74, 0.74),
      roughnessMap: _clonePbrTex(pbr.metal.roughnessMap, rx, ry),
      metalnessMap: _clonePbrTex(pbr.metal.metalnessMap, rx, ry),
      roughness: 1.0,
      metalness: 1.0,
      envMapIntensity: envInt,
    });

  const clothMat = new THREE.MeshStandardMaterial({
    color: isBlue ? 0x2c6bc4 : 0xc1283b,
    map: _clonePbrTex(pbr.cloth.map, 6, 6),
    normalMap: _clonePbrTex(pbr.cloth.normalMap, 6, 6),
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: _clonePbrTex(pbr.cloth.roughnessMap, 6, 6),
    metalnessMap: _clonePbrTex(pbr.cloth.metalnessMap, 6, 6),
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: 0.65,
    side: THREE.DoubleSide,
  });

  const runeAccentHex = isBlue ? 0x38bdf8 : 0xf43f5e;
  const bundle = {
    glbByName: {
      Stone_Metal: makeStoneMat(1.25, 1.25, isBlue ? 0xb8c5d6 : 0xd4bcc2, false),
      Base_Metal: makeMetalMat(pbr.metal.ironMap, 1.25, 1.25, isBlue ? 0xcad2de : 0xd4c8ce, 1.24),
      Stone_Bronze: makeMetalMat(pbr.metal.bronzeMap, 1.35, 1.35, isBlue ? 0xe4ca97 : 0xdcb57e, 1.32),
      Red_Cloth: clothMat,
    },
    trimPlinthStone: makeStoneMat(6, 0.65, isBlue ? 0x8ea0b5 : 0xa68992, true),
    trimBodyStone: makeStoneMat(3, 1.8, isBlue ? 0xa3b3c6 : 0xc0a3aa, false),
    trimIron: makeMetalMat(pbr.metal.ironMap, 1.8, 2.2, isBlue ? 0xa9b4c4 : 0xb5a4aa, 1.22),
    trimCollarIron: makeMetalMat(pbr.metal.ironMap, 7, 1.2, isBlue ? 0xb2bdce : 0xbdacb2, 1.25),
    trimBronze: makeMetalMat(pbr.metal.bronzeMap, 7, 1.2, isBlue ? 0xe0c48d : 0xd4a974, 1.32),
    runeEmissive: new THREE.MeshStandardMaterial({
      color: runeAccentHex,
      emissive: runeAccentHex,
      emissiveIntensity: 1.05,
      roughness: 0.22,
      metalness: 0.25,
      envMapIntensity: 0.9,
    }),
  };

  for (const m of Object.values(bundle.glbByName)) {
    m.side = THREE.DoubleSide;
  }
  turretTeamMaterialCache.set(team, bundle);
  return bundle;
}

export const TURRET_CHAMP_DMG_STAGES = [250, 300, 325, 350, 375, 400, 450, 500];

export function calcTurretDamage(matchTimeSec, target, champRampStacks = 0, tier = 1) {
  const tSec = Math.max(0, matchTimeSec || 0);
  const earlyBuff = tSec < 300 && tier === 1 ? 1.2 : 1.0;
  if (target?.isMinion) {
    const isHeavy = target.mType === 'cannon' || target.mType === 'super';
    const pct = isHeavy ? 0.10 : (tSec < 360 ? 0.34 : 0.20);
    return { dmg: (target.maxHp || 0) * pct * earlyBuff, dmgType: 'true' };
  }
  const stage = Math.min(TURRET_CHAMP_DMG_STAGES.length - 1, Math.floor(tSec / 180));
  const base = TURRET_CHAMP_DMG_STAGES[stage];
  const mult = 1 + 0.20 * Math.max(0, champRampStacks || 0);
  return { dmg: base * mult * earlyBuff, dmgType: 'physical' };
}

export const TURRET_RANGE = 12.8;

export function hasTurretLineOfSight(tx, tz, ux, uz) {
  const dx = ux - tx;
  const dz = uz - tz;
  const dist = Math.hypot(dx, dz);
  if (dist <= 1.8) return true;
  const uxDir = dx / dist;
  const uzDir = dz / dist;
  for (let d = 1.6; d < dist - 0.35; d += 0.45) {
    if (isWorldPointSolid(tx + uxDir * d, tz + uzDir * d)) return false;
  }
  return true;
}

export function isInTurretRange(turret, ux, uz) {
  return (
    Math.hypot(ux - turret.pos.x, uz - turret.pos.z) <= TURRET_RANGE &&
    hasTurretLineOfSight(turret.pos.x, turret.pos.z, ux, uz)
  );
}

function createClippedTurretRangeGeo(tx, tz, range = TURRET_RANGE, bandWidth = 0.42, segs = 72) {
  const radii = new Float32Array(segs + 1);
  for (let i = 0; i <= segs; i++) {
    const ang = ((i % segs) / segs) * Math.PI * 2;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    let hit = range;
    for (let d = 1.6; d <= range; d += 0.35) {
      if (isWorldPointSolid(tx + c * d, tz + s * d)) {
        hit = Math.max(2.6, d - 0.15);
        break;
      }
    }
    radii[i] = hit;
  }
  const pos = [];
  const norm = [];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    const ro0 = radii[i], ri0 = Math.max(2.2, ro0 - bandWidth);
    const ro1 = radii[i + 1], ri1 = Math.max(2.2, ro1 - bandWidth);
    pos.push(
      ri0 * c0, 0, ri0 * s0,
      ro0 * c0, 0, ro0 * s0,
      ro1 * c1, 0, ro1 * s1,
      ri0 * c0, 0, ri0 * s0,
      ro1 * c1, 0, ro1 * s1,
      ri1 * c1, 0, ri1 * s1
    );
    for (let k = 0; k < 6; k++) norm.push(0, 1, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  return geo;
}

const ARTICULATED_PART_NAMES = [
  'Body', 'UpperNeck', 'Head', 'Jaw', 'ArmL', 'ArmR', 'LegL', 'LegR',
  'WingL', 'WingR', 'Tail', 'WheelL', 'WheelR', 'Barrel',
];

export class EntityManager {
  constructor(game) {
    this.game = game;
    this.turrets = [];
    this.inhibs = [];
    this.nexuses = [];
    this.camps = [];
    this.minions = [];
    this.wards = [];
    this.dummies = [];
    this.turretFireballs = [];
    this.minionProjectiles = [];
    this.monsterProjectiles = [];
    this.monsterHazards = [];
    this.waveCount = 0;
    this.nextWaveTime = 15.0; // Lính xuất hiện lần đầu đúng sau 15 giây!

    // Single persistent fireball PointLight kept at intensity=0 when idle -> ZERO mid-match shader recompilation!
    this.turretFireLight = new THREE.PointLight(0xff7a22, 0, 18);
    this.game.scene.add(this.turretFireLight);

    // Preload UE 5.8 sculpted Turret Fireball GLB
    loadFireballGLB().catch(() => {});

    this._initStructures();
    this._initJungleCamps();
  }

  _buildTurretFireballMesh(team, rampStacks = 0) {
    const grp = new THREE.Group();
    const isRed = team === 'red';
    const scaleBoost = 1.0 + Math.min(0.45, rampStacks * 0.12);
    const coreCol = isRed ? 0xff2a00 : 0xff5e00;
    const rimCol = isRed ? 0xff1133 : 0xff9d00;
    const vfx = this.game.abilities?.vfx;

    // Blazing white-hot molten inner core + fiery orange-red plasma shell
    const coreWrap = new THREE.Group();
    const fallbackCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 16, 14),
      new THREE.MeshBasicMaterial({ color: 0xffe484 })
    );
    const outerShell = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 16, 14),
      new THREE.MeshBasicMaterial({
        color: coreCol,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    coreWrap.add(fallbackCore, outerShell);
    grp.add(coreWrap);

    // Swap in UE 5.8 sculpted multi-shell Fireball GLB (molten core + 8 swept flame corona spikes!)
    loadFireballGLB()
      .then((gltf) => {
        const clone = gltf.scene.clone();
        clone.scale.setScalar(1.05);
        clone.traverse((o) => {
          if (o.isMesh && o.material) {
            o.material = o.material.clone();
            if (isRed && o.material.color) o.material.color.setHex(0xff7755);
            if (o.material.emissive) {
              o.material.emissive.setHex(coreCol);
              o.material.emissiveIntensity = 1.6;
            }
          }
        });
        coreWrap.clear();
        coreWrap.add(clone);
      })
      .catch(() => {});

    // Radiant additive flame & glow sprites so the fireball roars visibly across the Rift
    if (vfx?.tex) {
      const glowSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: vfx.tex.softGlow,
          color: rimCol,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      glowSprite.scale.set(2.5, 2.5, 2.5);
      const flameSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: vfx.tex.flame,
          color: coreCol,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      flameSprite.scale.set(1.9, 2.2, 1.9);
      grp.add(glowSprite, flameSprite);
    }

    grp.scale.setScalar(scaleBoost);
    return { grp, coreWrap, coreCol };
  }

  launchTurretFireball(turret, target, dmg, dmgType, visualOnly = false) {
    const startPos = new THREE.Vector3(turret.pos.x, 9.35, turret.pos.z);
    const { grp, coreWrap, coreCol } = this._buildTurretFireballMesh(turret.team, turret.champRampStacks || 0);
    grp.position.copy(startPos);
    this.game.scene.add(grp);

    // Charge flash on turret crystal
    if (this.game.abilities?.vfx) {
      this.game.abilities.vfx.spawnImpactBurst(startPos.x, startPos.y, startPos.z, 1.5, 'fire', coreCol, 0.22);
    }

    const dist = Math.hypot(target.pos.x - startPos.x, target.pos.z - startPos.z);
    if (target.isLocalPlayer || dist < 24) {
      soundEngine.playTurretShot();
    }

    this.turretFireballs.push({
      turret,
      team: turret.team,
      target,
      dmg,
      dmgType,
      visualOnly,
      pos: startPos.clone(),
      lastTargetPos: new THREE.Vector3(target.pos.x, (target.pos.y || 0) + (target.isChampion ? 1.25 : 0.9), target.pos.z),
      speed: 25.5,
      color: coreCol,
      mesh: grp,
      coreWrap,
      age: 0,
      maxAge: 3.5,
    });
  }

  _initStructures() {
    for (const def of TURRET_DEFS) {
      const isBlue = def.team === 'blue';
      const col = isBlue ? 0x0ea5e9 : 0xe11d48;
      const teamMats = getTurretTeamMaterials(def.team);
      const turretYaw = Math.atan2(-def.x, -def.z);
      const grp = new THREE.Group();
      const modelRoot = new THREE.Group();
      modelRoot.rotation.y = turretYaw;
      grp.add(modelRoot);

      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(2.2, 2.8, 2.2, 8),
        teamMats.trimPlinthStone
      );
      plinth.position.y = 1.1;
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.55, 5.2, 8),
        teamMats.trimBodyStone
      );
      body.position.y = 4.6;
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.15, 0),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.18 })
      );
      crystal.position.y = 9.1;
      modelRoot.add(plinth, body, crystal);

      // Lightweight glowing additive crystal halo (replaces 22 per-pixel PointLights for massive FPS & zero shader hitch!)
      const glowTex = this.game.abilities?.vfx?.tex?.softGlow;
      if (glowTex) {
        const crystalAura = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: glowTex,
            color: isBlue ? 0x38bdf8 : 0xf43f5e,
            transparent: true,
            opacity: 0.58,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        crystalAura.position.set(0, 9.4, 0);
        crystalAura.scale.set(4.2, 4.2, 1);
        grp.add(crystalAura);
      }

      const rangeMat = new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.0,
      });
      const rangeRing = new THREE.Mesh(createClippedTurretRangeGeo(def.x, def.z, TURRET_RANGE), rangeMat);
      rangeRing.position.y = 0.12;

      // Carved Mineral Stone Plinth, Forged-Iron Buttresses with Rivets & Flanged Waist Collar (radial clearance >= 0.06m vs GLB Turret_0/2)
      const darkTrimGrp = new THREE.Group();
      darkTrimGrp.rotation.y = turretYaw;
      const runeAccentHex = isBlue ? 0x38bdf8 : 0xf43f5e;

      // Stepped chamfered octagonal stone plinth (lower step r=4.16..4.34 clears Turret_0 3.923m spurs cleanly)
      const lowerPlinth = new THREE.Mesh(new THREE.CylinderGeometry(4.16, 4.34, 0.22, 8), teamMats.trimPlinthStone);
      lowerPlinth.position.y = 0.11;
      lowerPlinth.castShadow = true;
      lowerPlinth.receiveShadow = true;
      darkTrimGrp.add(lowerPlinth);

      const upperPlinth = new THREE.Mesh(new THREE.CylinderGeometry(3.40, 3.78, 0.26, 8), teamMats.trimPlinthStone);
      upperPlinth.position.y = 0.35;
      upperPlinth.castShadow = true;
      upperPlinth.receiveShadow = true;
      darkTrimGrp.add(upperPlinth);

      // Antique-bronze lower pedestal collar seated atop upper plinth step (inner r=3.17m clears Turret_0 3.089m)
      const bronzeCollar = new THREE.Mesh(new THREE.TorusGeometry(3.28, 0.11, 10, 32), teamMats.trimBronze);
      bronzeCollar.rotation.x = Math.PI / 2;
      bronzeCollar.position.y = 0.48;
      bronzeCollar.castShadow = true;
      darkTrimGrp.add(bronzeCollar);

      // Detailed flanged waist collar at y = 2.18 (inner r=2.405m clears Turret_2 2.328m by >= 0.077m)
      const ironWaistCollar = new THREE.Mesh(new THREE.TorusGeometry(2.50, 0.095, 10, 32), teamMats.trimCollarIron);
      ironWaistCollar.rotation.x = Math.PI / 2;
      ironWaistCollar.position.y = 2.18;
      ironWaistCollar.castShadow = true;
      darkTrimGrp.add(ironWaistCollar);

      const upperFlangeRing = new THREE.Mesh(new THREE.TorusGeometry(2.50, 0.045, 8, 32), teamMats.trimBronze);
      upperFlangeRing.rotation.x = Math.PI / 2;
      upperFlangeRing.position.y = 2.28;
      const lowerFlangeRing = new THREE.Mesh(new THREE.TorusGeometry(2.50, 0.045, 8, 32), teamMats.trimBronze);
      lowerFlangeRing.rotation.x = Math.PI / 2;
      lowerFlangeRing.position.y = 2.08;
      darkTrimGrp.add(upperFlangeRing, lowerFlangeRing);

      // 8 bolted flange lugs + team rune inlays around the flanged waist collar
      const boltGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.08, 6);
      const clampGeo = new THREE.BoxGeometry(0.24, 0.28, 0.20);
      const runeInlayGeo = new THREE.BoxGeometry(0.32, 0.07, 0.05);
      for (let ci = 0; ci < 8; ci++) {
        const cAng = (ci / 8) * Math.PI * 2 + Math.PI / 8;
        const cx = Math.cos(cAng);
        const cz = Math.sin(cAng);
        const clamp = new THREE.Mesh(clampGeo, teamMats.trimIron);
        clamp.position.set(cx * 2.52, 2.18, cz * 2.52);
        clamp.rotation.y = -cAng + Math.PI * 0.5;
        const boltTop = new THREE.Mesh(boltGeo, teamMats.trimBronze);
        boltTop.position.set(cx * 2.54, 2.34, cz * 2.54);
        darkTrimGrp.add(clamp, boltTop);

        const rAng = (ci / 8) * Math.PI * 2;
        const rx = Math.cos(rAng);
        const rz = Math.sin(rAng);
        const inlay = new THREE.Mesh(runeInlayGeo, teamMats.runeEmissive);
        inlay.position.set(rx * 2.60, 2.18, rz * 2.60);
        inlay.rotation.y = -rAng + Math.PI * 0.5;
        darkTrimGrp.add(inlay);
      }

      const carvedRuneBand = new THREE.Mesh(
        new THREE.RingGeometry(4.24, 4.48, 32),
        new THREE.MeshBasicMaterial({
          color: runeAccentHex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.48,
          depthWrite: false,
        })
      );
      carvedRuneBand.rotation.x = -Math.PI / 2;
      carvedRuneBand.position.y = 0.035;
      darkTrimGrp.add(carvedRuneBand);

      // 6 corner & lateral forged-iron buttress ribs (clear of front/back +Z/-Z vistas) with base shoes, brackets & rivets
      const buttressAngles = [
        Math.PI * 0.25,
        Math.PI * 0.75,
        Math.PI * 1.25,
        Math.PI * 1.75,
        0,
        Math.PI,
      ];
      const shoeGeo = new THREE.BoxGeometry(0.46, 0.36, 0.64);
      const ribGeo = new THREE.BoxGeometry(0.32, 1.96, 0.38);
      const bracketGeo = new THREE.BoxGeometry(0.40, 0.24, 0.48);
      const rivetGeo = new THREE.SphereGeometry(0.052, 8, 6);
      for (const ang of buttressAngles) {
        const bGroup = new THREE.Group();
        bGroup.rotation.y = -ang + Math.PI * 0.5;

        const footShoe = new THREE.Mesh(shoeGeo, teamMats.trimIron);
        footShoe.position.set(0, 0.36, 3.36);
        footShoe.castShadow = true;
        footShoe.receiveShadow = true;

        // Angled spine rib spanning from (y=0.38, r=3.26) up to (y=2.16, r=2.56) -> >= 0.14m clear of Turret_0/2
        const rib = new THREE.Mesh(ribGeo, teamMats.trimIron);
        rib.position.set(0, 1.27, 2.91);
        rib.rotation.x = -0.34;
        rib.castShadow = true;

        const shoulderBracket = new THREE.Mesh(bracketGeo, teamMats.trimBronze);
        shoulderBracket.position.set(0, 1.66, 2.79);
        shoulderBracket.rotation.x = -0.34;

        const gussetCap = new THREE.Mesh(bracketGeo, teamMats.trimIron);
        gussetCap.position.set(0, 2.12, 2.58);

        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), teamMats.runeEmissive);
        gem.position.set(0, 1.66, 3.04);

        bGroup.add(footShoe, rib, shoulderBracket, gussetCap, gem);
        for (const rxOff of [-0.14, 0.14]) {
          const rFoot = new THREE.Mesh(rivetGeo, teamMats.trimBronze);
          rFoot.position.set(rxOff, 0.55, 3.52);
          const rTop = new THREE.Mesh(rivetGeo, teamMats.trimBronze);
          rTop.position.set(rxOff, 2.25, 2.66);
          bGroup.add(rFoot, rTop);
        }
        darkTrimGrp.add(bGroup);
      }

      grp.add(darkTrimGrp, rangeRing);
      grp.position.set(def.x, 0, def.z);
      grp.castShadow = true;
      this.game.scene.add(grp);

      const initHp = def.tier === 1 ? Math.round(def.hp * 1.2) : def.hp;
      const turretObj = {
        ...def,
        isStructure: true,
        isTurret: true,
        alive: true,
        baseHp: def.hp,
        hp: initHp,
        maxHp: initHp,
        earlyBuffExpired: def.tier !== 1,
        armor: 60,
        mr: 60,
        radius: 2.45,
        solidRadius: 2.55,
        pos: grp.position,
        mesh: grp,
        modelRoot,
        crystal,
        haloRing: null,
        rangeRing,
        rangeMat,
        currentTarget: null,
        hasEnemyMinionsInRange: false,
        nextShot: 0,
        champRampStacks: 0,
        lastChampShotAt: -99,
        platesTaken: 0,
      };
      this.turrets.push(turretObj);

      loadTurretGLB(def.team)
        .then((gltf) => {
          modelRoot.clear();
          const clone = gltf.scene.clone();
          clone.traverse((o) => {
            const oName = o.name || '';
            const matName = o.material?.name || '';
            if (/^Plane\.00[456](?:_\d+)?$/.test(oName) || /^Lamp(?:\.\d+)?$/.test(matName)) {
              o.visible = false;
              return;
            }
            if (o.isMesh) {
              o.castShadow = true;
              o.receiveShadow = true;
              if (o.material) {
                const mats = Array.isArray(o.material) ? o.material : [o.material];
                const upgraded = mats.map((m) => {
                  if (!m) return m;
                  const mn = m.name || '';
                  if (/^Lamp(?:\.\d+)?$/.test(mn)) return m;
                  if (teamMats.glbByName[mn]) return teamMats.glbByName[mn];
                  const cm = m.clone();
                  if ('envMapIntensity' in cm) cm.envMapIntensity = 1.05;
                  return cm;
                });
                o.material = Array.isArray(o.material) ? upgraded : upgraded[0];
                if (/^Lamp(?:\.\d+)?$/.test(matName)) o.visible = false;
              }
            }
            if (oName === 'Crystal') turretObj.crystal = o;
            if (oName === 'HaloRing') turretObj.haloRing = o;
          });
          modelRoot.add(clone);
        })
        .catch(() => {});
    }

    for (const def of INHIB_DEFS) {
      const isBlueInh = def.team === 'blue';
      const col = isBlueInh ? 0x22d3ee : 0xf43f5e;
      const grp = new THREE.Group();
      const socketSeal = new THREE.Mesh(
        new THREE.CylinderGeometry(3.45, 3.95, 0.36, 12),
        new THREE.MeshStandardMaterial({ color: isBlueInh ? 0x1a2634 : 0x2b1822, roughness: 0.84, metalness: 0.18 })
      );
      socketSeal.position.y = 0.04;
      socketSeal.receiveShadow = true;
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(2.9, 3.45, 1.4, 8),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.35 })
      );
      base.position.y = 0.7;
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.4, 1),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.85, roughness: 0.15, metalness: 0.2 })
      );
      orb.position.y = 2.8;
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(2.1, 0.14, 8, 24),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.65 })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 2.2;
      grp.add(socketSeal, base, orb, halo);
      grp.position.set(def.x, 0, def.z);
      this.game.scene.add(grp);

      this.inhibs.push({
        ...def,
        isStructure: true,
        isInhib: true,
        alive: true,
        hp: 3000,
        maxHp: 3000,
        armor: 35,
        mr: 35,
        radius: 2.6,
        pos: grp.position,
        mesh: grp,
        orb,
        halo,
        respawnAt: 0,
      });
    }

    for (const def of NEXUS_DEFS) {
      const col = def.team === 'blue' ? 0x0ac8b9 : 0xe84057;
      const grp = new THREE.Group();
      const modelRoot = new THREE.Group();
      grp.add(modelRoot);

      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(4.2, 4.8, 1.8, 12),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.4 })
      );
      plinth.position.y = 0.9;
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(2.8, 0),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.12 })
      );
      core.position.y = 4.6;
      const ring1 = new THREE.Mesh(
        new THREE.TorusGeometry(3.6, 0.18, 8, 32),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 0.45, metalness: 0.75, roughness: 0.25 })
      );
      ring1.position.y = 4.6;
      modelRoot.add(plinth, core, ring1);

      const nexGlow = new THREE.PointLight(def.team === 'blue' ? 0x38bdf8 : 0xf43f5e, 4.5, 28);
      nexGlow.position.set(0, 6.0, 0);
      const nexusSeal = new THREE.Mesh(
        new THREE.CylinderGeometry(4.95, 5.45, 0.38, 16),
        new THREE.MeshStandardMaterial({ color: def.team === 'blue' ? 0x1a2634 : 0x2b1822, roughness: 0.84, metalness: 0.18 })
      );
      nexusSeal.position.y = 0.04;
      nexusSeal.receiveShadow = true;
      grp.add(nexusSeal, nexGlow);

      grp.position.set(def.x, 0, def.z);
      this.game.scene.add(grp);

      const nexusObj = {
        ...def,
        isStructure: true,
        isNexus: true,
        alive: true,
        hp: def.hp,
        maxHp: def.hp,
        armor: 45,
        mr: 45,
        radius: 4.5,
        pos: grp.position,
        mesh: grp,
        modelRoot,
        core,
        ring1,
      };
      this.nexuses.push(nexusObj);

      loadNexusGLB(def.team)
        .then((gltf) => {
          modelRoot.clear();
          const clone = gltf.scene.clone();
          const isBlue = def.team === 'blue';
          const crysHex = isBlue ? 0x0ea5e9 : 0xe11d48;
          const edgeHex = isBlue ? 0xbae6fd : 0xfda4af;
          clone.traverse((o) => {
            if (o.isMesh) {
              o.castShadow = true;
              o.receiveShadow = true;
              const mats = Array.isArray(o.material) ? o.material : [o.material];
              const enhanced = mats.map((m) => {
                if (!m) return m;
                const cm = m.clone();
                if ('envMapIntensity' in cm) cm.envMapIntensity = 1.2;
                if (cm.name === 'Crystal' || cm.name === 'WellGlow') {
                  cm.flatShading = true;
                  cm.roughness = 0.06;
                  cm.metalness = 0.35;
                  if (cm.emissive) {
                    cm.emissive.setHex(crysHex);
                    cm.emissiveIntensity = cm.name === 'Crystal' ? 1.15 : 0.7;
                  }
                  cm.needsUpdate = true;
                }
                return cm;
              });
              o.material = Array.isArray(o.material) ? enhanced : enhanced[0];
              if (mats.some((m) => m?.name === 'Crystal')) {
                const edges = new THREE.EdgesGeometry(o.geometry, 16);
                const edgeLines = new THREE.LineSegments(
                  edges,
                  new THREE.LineBasicMaterial({ color: edgeHex, transparent: true, opacity: 0.92 })
                );
                o.add(edgeLines);
              }
            }
          });
          modelRoot.add(clone);

          // Add gothic dark-stone & bronze base spikes around Nexus foundation
          const spikeStoneMat = new THREE.MeshStandardMaterial({
            color: isBlue ? 0x1e293b : 0x2a1820,
            roughness: 0.62,
            metalness: 0.35,
            flatShading: true,
          });
          const spikeTrimMat = new THREE.MeshStandardMaterial({
            color: isBlue ? 0xc29b45 : 0x9f6b28,
            roughness: 0.30,
            metalness: 0.80,
            flatShading: true,
          });
          const spikeCount = 12;
          for (let si = 0; si < spikeCount; si++) {
            const ang = (si / spikeCount) * Math.PI * 2;
            const tall = si % 2 === 0;
            const sH = tall ? 2.45 : 1.55;
            const sR = tall ? 0.56 : 0.38;
            const dist = tall ? 4.85 : 5.15;
            const spikeGrp = new THREE.Group();
            const mainSpike = new THREE.Mesh(new THREE.ConeGeometry(sR, sH, 4), spikeStoneMat);
            mainSpike.position.y = sH * 0.5;
            mainSpike.castShadow = true;
            const tipCap = new THREE.Mesh(new THREE.ConeGeometry(sR * 0.52, sH * 0.42, 4), spikeTrimMat);
            tipCap.position.y = sH * 0.84;
            spikeGrp.add(mainSpike, tipCap);
            spikeGrp.position.set(Math.cos(ang) * dist, 0.05, Math.sin(ang) * dist);
            spikeGrp.rotation.y = -ang + Math.PI * 0.5;
            spikeGrp.rotation.x = tall ? 0.38 : 0.52;
            modelRoot.add(spikeGrp);
          }

          // Razor-sharp faceted spinning inner crystal + glowing facet wireframe at Nexus core
          const sharpCore = new THREE.Group();
          sharpCore.position.set(0, 5.1, 0);
          const crystalGeo = new THREE.OctahedronGeometry(1.75, 0);
          crystalGeo.scale(0.82, 1.58, 0.82);
          const crystalMat = new THREE.MeshStandardMaterial({
            color: crysHex,
            emissive: crysHex,
            emissiveIntensity: 1.05,
            roughness: 0.05,
            metalness: 0.42,
            flatShading: true,
          });
          const crystalMesh = new THREE.Mesh(crystalGeo, crystalMat);
          const crystalEdges = new THREE.LineSegments(
            new THREE.EdgesGeometry(crystalGeo, 10),
            new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.88 })
          );
          crystalMesh.add(crystalEdges);
          sharpCore.add(crystalMesh);
          modelRoot.add(sharpCore);

          nexusObj.core = sharpCore;
          nexusObj.ring1 = null;
        })
        .catch(() => {});
    }

    // Register all Turrets, Inhibs & Nexuses as impassable solid walls!
    setSolidStructures([...this.turrets, ...this.inhibs, ...this.nexuses]);
  }

  _bindArticulatedParts(root, outParts, outMats, campType = null) {
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (o.material) {
          const list = Array.isArray(o.material) ? o.material : [o.material];
          const cloned = list.map((m) => {
            const cm = m.clone();
            if (campType === 'baron') {
              if ('envMapIntensity' in cm) cm.envMapIntensity = 0.56;
              if (cm.color) cm.color.multiplyScalar(0.84);
              if (cm.emissive) {
                cm.emissive.setHex(0x281136);
                cm.emissiveIntensity = 0.14;
              }
            } else if (campType === 'blue') {
              if ('envMapIntensity' in cm) cm.envMapIntensity = 0.65;
              if (cm.emissive) {
                cm.emissive.setHex(0x164e63);
                cm.emissiveIntensity = 0.16;
              }
            } else if (campType === 'red') {
              if ('envMapIntensity' in cm) cm.envMapIntensity = 0.65;
              if (cm.emissive) {
                cm.emissive.setHex(0x5c2410);
                cm.emissiveIntensity = 0.16;
              }
            } else if (campType === 'drake') {
              if ('envMapIntensity' in cm) cm.envMapIntensity = 0.62;
              if (cm.color) cm.color.multiplyScalar(0.86);
              if (cm.emissive) {
                cm.emissive.setHex(0x5c2410);
                cm.emissiveIntensity = 0.14;
              }
            } else {
              if ('envMapIntensity' in cm) cm.envMapIntensity = 1.3;
            }
            cm.userData.baseEmissive = cm.emissive ? cm.emissive.getHex() : 0x000000;
            cm.userData.baseEmissiveIntensity = cm.emissiveIntensity ?? 0;
            outMats.push(cm);
            return cm;
          });
          o.material = Array.isArray(o.material) ? cloned : cloned[0];
        }
      }
      if (o.name && ARTICULATED_PART_NAMES.includes(o.name) && !outParts[o.name]) {
        outParts[o.name] = {
          node: o,
          baseRotX: o.rotation.x,
          baseRotY: o.rotation.y,
          baseRotZ: o.rotation.z,
          basePosY: o.position.y,
          basePosZ: o.position.z,
        };
      }
    });
  }

  _initJungleCamps() {
    const profileByType = {
      blue:   { col: 0x38bdf8, elem: 'water',  combatStyle: 'melee',  attackRange: 3.8,  attackCd: 1.35, moveSpeed: 5.8, radius: 1.75, hitRadius: 2.0,  hitHeight: 3.75, headshotY: 2.6 },
      red:    { col: 0xf97316, elem: 'fire',   combatStyle: 'melee',  attackRange: 3.8,  attackCd: 1.30, moveSpeed: 6.0, radius: 1.75, hitRadius: 2.0,  hitHeight: 3.75, headshotY: 2.6 },
      gromp:  { col: 0x4ade80, elem: 'poison', combatStyle: 'ranged', attackRange: 10.5, attackCd: 1.35, moveSpeed: 5.0, radius: 1.35, hitRadius: 1.6,  hitHeight: 2.2,  headshotY: 1.5 },
      wolf:   { col: 0xa855f7, elem: 'shadow', combatStyle: 'melee',  attackRange: 3.1,  attackCd: 1.00, moveSpeed: 7.4, radius: 1.25, hitRadius: 1.5,  hitHeight: 1.9,  headshotY: 1.3 },
      raptor: { col: 0xef4444, elem: 'fire',   combatStyle: 'melee',  attackRange: 3.2,  attackCd: 0.95, moveSpeed: 7.2, radius: 1.20, hitRadius: 1.45, hitHeight: 2.0,  headshotY: 1.4 },
      krug:   { col: 0xf59e0b, elem: 'fire',   combatStyle: 'melee',  attackRange: 3.4,  attackCd: 1.45, moveSpeed: 5.2, radius: 1.40, hitRadius: 1.65, hitHeight: 2.4,  headshotY: 1.7 },
      drake:  { col: 0xf97316, elem: 'fire',   combatStyle: 'ranged', attackRange: 13.5, attackCd: 1.50, moveSpeed: 5.6, radius: 2.20, hitRadius: 2.5,  hitHeight: 4.6,  headshotY: 2.9 },
      baron:  { col: 0xa855f7, elem: 'poison', combatStyle: 'boss',   attackRange: 24.0, attackCd: 1.45, moveSpeed: 0.0, radius: 4.20, hitRadius: 5.2,  hitHeight: 16.5, headshotY: 11.5, rooted: true },
    };

    for (const def of JUNGLE_CAMP_DEFS) {
      const prof = profileByType[def.type] || profileByType.wolf;
      const grp = new THREE.Group();
      const modelRoot = new THREE.Group();
      grp.add(modelRoot);

      // Soft ground contact shadow under every monster
      const shSize = prof.radius * 2.6;
      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(shSize, shSize),
        new THREE.MeshBasicMaterial({ map: getContactShadowTexture(), transparent: true, opacity: 0.72, depthWrite: false })
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.04;
      grp.add(shadow);

      const ph = new THREE.Mesh(
        new THREE.DodecahedronGeometry(prof.radius * 0.85, 0),
        new THREE.MeshStandardMaterial({ color: prof.col, roughness: 0.55 })
      );
      ph.position.y = prof.hitHeight * 0.45;
      modelRoot.add(ph);

      // Cosmetic pack mates for wolf/raptor/krug camps tucked snugly behind/beside alpha inside pits
      const packCount = def.type === 'raptor' ? 3 : def.type === 'wolf' ? 2 : def.type === 'krug' ? 1 : 0;
      const packOffsets = [[-0.95, -0.55], [0.95, -0.55], [0, -1.05]];
      const packRoots = [];
      for (let pi = 0; pi < packCount; pi++) {
        const subWrap = new THREE.Group();
        subWrap.position.set(packOffsets[pi][0], 0, packOffsets[pi][1]);
        subWrap.scale.setScalar(def.type === 'krug' ? 0.58 : 0.52);
        grp.add(subWrap);
        packRoots.push(subWrap);
      }

      grp.position.set(def.x, 0, def.z);
      grp.rotation.y = def.homeYaw ?? 0;
      if (def.type === 'blue' || def.type === 'red' || def.type === 'baron' || def.type === 'drake') {
        const bossTex = this.game.abilities?.vfx?.tex?.softGlow;
        if (bossTex) {
          const bossAura = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: bossTex,
              color: def.type === 'blue' ? 0x0284c7 : def.type === 'baron' ? 0x4c1d95 : def.type === 'red' ? 0xb45309 : 0xea580c,
              transparent: true,
              opacity: def.type === 'drake' ? 0.10 : 0.12,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            })
          );
          bossAura.position.set(0, def.type === 'baron' ? 5.2 : 2.5, 0);
          bossAura.scale.setScalar(def.type === 'baron' ? 5.8 : def.type === 'drake' ? 4.5 : 3.3);
          grp.add(bossAura);
        }
      }
      this.game.scene.add(grp);

      // Exact match spawn timers:
      // - Normal jungle camps: spawn at 15s
      // - Elemental Drake: spawns at 3:00 (180s), respawns 3:00 (180s), stops forever once a team gets 3 drakes
      // - Baron Nashor: spawns at 15:00 (900s)
      const initialSpawnAt = def.type === 'baron' ? 900.0 : def.type === 'drake' ? 180.0 : 15.0;
      grp.visible = false;

      const baseHp = def.type === 'drake' ? 5400 : def.type === 'baron' ? 11400 : def.hp;
      const baseAd = def.type === 'drake' ? 105 : def.type === 'baron' ? 165 : def.ad;
      const baseArmor = def.type === 'drake' ? 35 : def.type === 'baron' ? 60 : def.armor;
      const baseMr = def.type === 'drake' ? 35 : def.type === 'baron' ? 50 : def.armor;
      const baseGold = def.gold;
      const baseXp = def.xp;

      const campObj = {
        ...def,
        baseHp,
        baseAd,
        baseArmor,
        baseMr,
        baseGold,
        baseXp,
        isMonster: true,
        team: 'neutral',
        alive: false,
        hp: baseHp,
        maxHp: baseHp,
        ad: baseAd,
        armor: baseArmor,
        mr: baseMr,
        gold: baseGold,
        xp: baseXp,
        radius: prof.radius,
        hitRadius: prof.hitRadius,
        hitHeight: prof.hitHeight,
        headshotY: prof.headshotY,
        leashRadius: def.leashRadius || 16,
        combatStyle: prof.combatStyle,
        elem: prof.elem,
        accentColor: prof.col,
        attackRange: prof.attackRange,
        attackCd: prof.attackCd,
        moveSpeed: prof.moveSpeed,
        rooted: !!prof.rooted,
        homeX: def.x,
        homeZ: def.z,
        homeYaw: def.homeYaw ?? 0,
        pos: grp.position,
        mesh: grp,
        modelRoot,
        packRoots,
        parts: {},
        mats: [],
        walkPhase: Math.random() * 6,
        isMoving: false,
        attackAnimTimer: 0,
        roarTimer: 0,
        hitFlashTimer: 0,
        lastHitStamp: -99,
        wasAggro: false,
        attackPatternIdx: 0,
        aggroTarget: null,
        lastAttacker: null,
        lastDamagedAt: -99,
        resetting: false,
        lungeTimer: 0,
        nextAttack: 0,
        respawnAt: initialSpawnAt,
      };
      this.camps.push(campObj);

      loadMonsterGLB(def.type)
        .then((gltf) => {
          modelRoot.clear();
          const clone = gltf.scene.clone();
          this._bindArticulatedParts(clone, campObj.parts, campObj.mats, def.type);
          modelRoot.add(clone);
          if (def.type === 'drake') clone.scale.multiplyScalar(1.10);
          if (def.type === 'baron' || def.type === 'drake') {
            this._enhanceBossVisuals(campObj, clone);
          }
          for (const pr of packRoots) {
            const pClone = gltf.scene.clone();
            pClone.traverse((o) => {
              if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
            });
            pr.add(pClone);
          }
        })
        .catch(() => {});
    }
  }

  _enhanceBossVisuals(campObj, clone) {
    clone.updateMatrixWorld(true);
    const getNodeInvScale = (node) => {
      const ws = new THREE.Vector3(1, 1, 1);
      node.getWorldScale(ws);
      return 1 / Math.max(0.01, (ws.x + ws.y + ws.z) / 3);
    };
    const parts = campObj.parts || {};

    if (campObj.type === 'baron') {
      const matObsidian = new THREE.MeshStandardMaterial({
        color: 0x1e1330,
        emissive: 0x3b0764,
        emissiveIntensity: 0.28,
        roughness: 0.42,
        metalness: 0.48,
      });
      matObsidian.envMapIntensity = 0.58;
      const matVioletGlow = new THREE.MeshStandardMaterial({
        color: 0xc084fc,
        emissive: 0xa855f7,
        emissiveIntensity: 1.35,
        roughness: 0.22,
        metalness: 0.2,
      });
      matVioletGlow.envMapIntensity = 0.55;

      // Purple void crown plates + electric-violet eye/mouth glow on Baron's Head
      const headNode = parts.Head?.node || clone;
      const hWrap = new THREE.Group();
      const hInv = getNodeInvScale(headNode);
      hWrap.scale.setScalar(hInv);
      if (!parts.Head?.node) hWrap.position.set(0, 11.2, 0.8);

      for (let i = -2; i <= 2; i++) {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.35 - Math.abs(i) * 0.16, 5), matObsidian);
        horn.position.set(i * 0.52, 0.95 - Math.abs(i) * 0.10, -0.35);
        horn.rotation.set(-0.32, 0, -i * 0.24);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.48, 5), matVioletGlow);
        tip.position.set(0, 0.52, 0);
        horn.add(tip);
        hWrap.add(horn);
      }
      for (const sx of [-0.52, 0.52]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), matVioletGlow);
        eye.position.set(sx, 0.15, 0.92);
        hWrap.add(eye);
      }
      const mawCore = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), matVioletGlow);
      mawCore.scale.set(1.1, 0.65, 1.2);
      mawCore.position.set(0, -0.32, 0.82);
      hWrap.add(mawCore);
      headNode.add(hWrap);

      // Dorsal purple void spines along UpperNeck / Body
      const neckNode = parts.UpperNeck?.node || parts.Body?.node || clone;
      const nWrap = new THREE.Group();
      nWrap.scale.setScalar(getNodeInvScale(neckNode));
      const spineCount = 5;
      for (let s = 0; s < spineCount; s++) {
        const spine = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.45, 4), matObsidian);
        const yOff = parts.UpperNeck?.node ? -1.4 + s * 0.95 : 4.2 + s * 1.15;
        spine.position.set(0, yOff, -1.15);
        spine.rotation.x = -Math.PI * 0.36;
        const glowEdge = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.55, 4), matVioletGlow);
        glowEdge.position.y = 0.55;
        spine.add(glowEdge);
        nWrap.add(spine);
      }
      neckNode.add(nWrap);
    }
  }

  _applyCampScaling(c, matchTimeSec = 0) {
    const tMin = Math.max(0, (matchTimeSec || 0) / 60);
    if (c.type === 'drake') {
      c.maxHp = Math.round((c.baseHp || 5400) + tMin * 220);
      c.hp = c.maxHp;
      c.ad = Math.round((c.baseAd || 105) + tMin * 4.5);
      c.armor = Math.round((c.baseArmor || 35) + tMin * 1.8);
      c.mr = Math.round((c.baseMr ?? c.baseArmor ?? 35) + tMin * 1.8);
      c.gold = Math.round((c.baseGold || 200) * (1 + Math.min(0.35, tMin * 0.02)));
      c.xp = Math.round((c.baseXp || 320) * (1 + Math.min(0.6, tMin * 0.03)));
    } else if (c.type === 'baron') {
      c.maxHp = Math.round((c.baseHp || 11400) + tMin * 240);
      c.hp = c.maxHp;
      c.ad = Math.round((c.baseAd || 165) + tMin * 6.0);
      c.armor = Math.round((c.baseArmor || 60) + tMin * 2.0);
      c.mr = Math.round((c.baseMr ?? 50) + tMin * 2.0);
      c.gold = Math.round((c.baseGold || 350) * (1 + Math.min(0.35, tMin * 0.02)));
      c.xp = Math.round((c.baseXp || 520) * (1 + Math.min(0.6, tMin * 0.03)));
    } else {
      const scale = 1 + Math.min(1.6, tMin * 0.08);
      c.maxHp = Math.round((c.baseHp || 1200) * scale);
      c.hp = c.maxHp;
      c.ad = Math.round((c.baseAd || 40) * (1 + Math.min(1.1, tMin * 0.055)));
      c.armor = Math.round((c.baseArmor || 18) + tMin * 1.4);
      c.mr = c.armor;
      c.gold = Math.round((c.baseGold || 80) * (1 + Math.min(0.35, tMin * 0.02)));
      c.xp = Math.round((c.baseXp || 140) * (1 + Math.min(0.6, tMin * 0.03)));
    }
  }

  _buildMinionMesh(team, mType) {
    const isBlue = team === 'blue';
    const col = isBlue ? (mType === 'caster' ? 0x38bdf8 : 0x0284c7) : (mType === 'caster' ? 0xfb7185 : 0xe11d48);
    const grp = new THREE.Group();
    const modelRoot = new THREE.Group();
    grp.add(modelRoot);
    const scale = mType === 'super' ? 1.45 : mType === 'cannon' ? 1.25 : 0.9;

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.45 * scale, 1.45 * scale),
      new THREE.MeshBasicMaterial({ map: getContactShadowTexture(), transparent: true, opacity: 0.62, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    grp.add(shadow);

    const fb = new THREE.Mesh(
      new THREE.BoxGeometry(0.65 * scale, 1.0 * scale, 0.65 * scale),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 })
    );
    fb.position.y = 0.5 * scale;
    modelRoot.add(fb);

    const parts = {};
    const mats = [];
    grp.userData = { modelRoot, parts, mats };

    loadMinionGLB(team, mType)
      .then((gltf) => {
        modelRoot.clear();
        const clone = gltf.scene.clone();
        this._bindArticulatedParts(clone, parts, mats);
        modelRoot.add(clone);
      })
      .catch(() => {});

    return grp;
  }

  _animateMinion(m, dt, now) {
    const u = m.mesh?.userData;
    if (!u) return;
    const p = u.parts || {};
    const mr = u.modelRoot;

    // Hit flash & stagger flinch
    if (m.hitFlashTimer > 0) {
      m.hitFlashTimer = Math.max(0, m.hitFlashTimer - dt);
      const f = m.hitFlashTimer / 0.14;
      for (const mat of u.mats || []) {
        if (mat.emissive) {
          mat.emissive.setHex(f > 0.05 ? 0xffffff : mat.userData.baseEmissive);
          mat.emissiveIntensity = f > 0.05 ? f * 0.65 : mat.userData.baseEmissiveIntensity;
        }
      }
      if (mr) mr.rotation.x = -Math.sin(f * Math.PI) * 0.22;
    } else if (mr) {
      mr.rotation.x *= 0.82;
    }

    if (m.attackAnimTimer > 0) m.attackAnimTimer = Math.max(0, m.attackAnimTimer - dt);
    const atkP = m.attackAnimTimer > 0 ? Math.sin((m.attackAnimTimer / 0.34) * Math.PI) : 0;

    if (m.isMoving) m.walkPhase = (m.walkPhase || 0) + dt * 11.5;
    const w = m.walkPhase || 0;
    const stride = m.isMoving ? Math.sin(w) : 0;

    if (m.mType === 'cannon') {
      // Rolling wheels + barrel elevation & firing recoil kickback!
      if (p.WheelL) p.WheelL.node.rotation.x += m.isMoving ? dt * 7.5 : 0;
      if (p.WheelR) p.WheelR.node.rotation.x += m.isMoving ? dt * 7.5 : 0;
      if (p.Barrel) {
        p.Barrel.node.position.z = p.Barrel.basePosZ - atkP * 0.26;
        p.Barrel.node.rotation.x = p.Barrel.baseRotX - atkP * 0.28;
      }
      if (mr) mr.position.y = m.isMoving ? Math.abs(Math.sin(w * 2)) * 0.035 : 0;
    } else if (m.mType === 'caster') {
      // Floating mystic hover bob + staff cast thrust!
      if (mr) mr.position.y = 0.08 + Math.sin(now * 4.2 + (m.seed || 0)) * 0.08;
      if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.baseRotX - atkP * 1.35 + Math.sin(now * 3.0) * 0.1;
      if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.baseRotX - atkP * 0.55 - Math.sin(now * 3.0) * 0.08;
      if (p.Head) p.Head.node.rotation.y = p.Head.baseRotY + Math.sin(now * 2.5 + (m.seed || 0)) * 0.18;
    } else if (m.mType === 'super') {
      // Heavy armored march + massive twin-gauntlet overhead cleave!
      if (mr) mr.position.y = m.isMoving ? Math.abs(Math.sin(w)) * 0.09 : 0;
      if (p.LegL) p.LegL.node.rotation.x = p.LegL.baseRotX + stride * 0.65;
      if (p.LegR) p.LegR.node.rotation.x = p.LegR.baseRotX - stride * 0.65;
      if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.baseRotX - stride * 0.35 - atkP * 1.55;
      if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.baseRotX + stride * 0.35 - atkP * 1.35;
      if (p.Body) p.Body.node.rotation.x = p.Body.baseRotX + atkP * 0.25;
    } else {
      // Melee minion: brisk waddle stride, left shield brace, right sword slash!
      if (mr) mr.position.y = m.isMoving ? Math.abs(Math.sin(w)) * 0.07 : 0;
      if (p.LegL) p.LegL.node.rotation.x = p.LegL.baseRotX + stride * 0.72;
      if (p.LegR) p.LegR.node.rotation.x = p.LegR.baseRotX - stride * 0.72;
      if (p.ArmR) {
        p.ArmR.node.rotation.x = p.ArmR.baseRotX - stride * 0.4 - atkP * 1.5;
        p.ArmR.node.rotation.z = p.ArmR.baseRotZ - atkP * 0.42;
      }
      if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.baseRotX - 0.35 + stride * 0.25;
      if (p.Head) p.Head.node.rotation.y = p.Head.baseRotY + stride * 0.12;
    }
  }

  _animateMonster(c, dt, now) {
    const p = c.parts || {};
    const mr = c.modelRoot;

    // Aggro roar trigger when first engaged!
    const hasAggro = !!c.aggroTarget;
    if (hasAggro && !c.wasAggro) {
      c.roarTimer = 0.55;
      if (c.type === 'baron' || c.type === 'drake' || c.type === 'blue' || c.type === 'red') {
        const lp = this.game?.localPlayer;
        if (!lp || Math.hypot(c.pos.x - lp.pos.x, c.pos.z - lp.pos.z) <= 30) {
          soundEngine.playMonsterRoar();
        }
      }
    }
    c.wasAggro = hasAggro;
    if (c.roarTimer > 0) c.roarTimer = Math.max(0, c.roarTimer - dt);

    // Hit-react flash + flinch!
    if (c.lastDamagedAt !== c.lastHitStamp && c.lastDamagedAt > 0) {
      c.lastHitStamp = c.lastDamagedAt;
      c.hitFlashTimer = 0.16;
    }
    let hitFlinch = 0;
    if (c.hitFlashTimer > 0) {
      c.hitFlashTimer = Math.max(0, c.hitFlashTimer - dt);
      const f = c.hitFlashTimer / 0.16;
      hitFlinch = Math.sin(f * Math.PI) * 0.16;
      for (const mat of c.mats || []) {
        if (mat.emissive) {
          mat.emissive.setHex(f > 0.05 ? 0xffffff : mat.userData.baseEmissive);
          mat.emissiveIntensity = f > 0.05 ? f * 0.65 : mat.userData.baseEmissiveIntensity;
        }
      }
    }

    if (c.lungeTimer > 0) {
      c.lungeTimer = Math.max(0, c.lungeTimer - dt);
      c.pos.y = Math.sin((c.lungeTimer / 0.24) * Math.PI) * (c.type === 'gromp' ? 0.68 : 0.44);
    } else {
      c.pos.y = 0;
    }
    if (c.attackAnimTimer > 0) c.attackAnimTimer = Math.max(0, c.attackAnimTimer - dt);

    const atkP = c.attackAnimTimer > 0 ? Math.sin((c.attackAnimTimer / 0.42) * Math.PI) : 0;
    const roarP = c.roarTimer > 0 ? Math.sin((c.roarTimer / 0.55) * Math.PI) : 0;
    if (c.isMoving) c.walkPhase += dt * (c.type === 'wolf' ? 13.5 : c.type === 'raptor' ? 12.5 : 8.2);
    const w = c.walkPhase;
    const stride = c.isMoving ? Math.sin(w) : 0;
    const idleSway = Math.sin(now * 2.3 + c.homeX) * 0.08;

    if (mr) {
      mr.rotation.x = -hitFlinch - roarP * 0.18 + (c.type === 'baron' ? 0 : atkP * 0.14);
      mr.position.y = c.type === 'gromp' && c.isMoving
        ? Math.abs(Math.sin(w)) * 0.45
        : c.type === 'drake'
          ? 0.15 + Math.sin(now * 3.4) * 0.18
          : c.isMoving ? Math.abs(Math.sin(w)) * 0.11 : 0;
    }

    // Per-species bespoke interactive animations!
    if (c.type === 'baron') {
      // Baron Nashor: serpentine coil sway, towering roar, snapping jaws & side-head strikes
      if (p.UpperNeck) {
        p.UpperNeck.node.rotation.y = p.UpperNeck.baseRotY + Math.sin(now * 1.8) * 0.18;
        p.UpperNeck.node.rotation.x = p.UpperNeck.baseRotX + atkP * 0.38 - roarP * 0.28;
      }
      if (p.Head) {
        p.Head.node.rotation.x = p.Head.baseRotX - roarP * 0.35 + atkP * 0.32;
        p.Head.node.rotation.y = p.Head.baseRotY + Math.sin(now * 2.4) * 0.14;
      }
      if (p.Jaw) p.Jaw.node.rotation.x = p.Jaw.baseRotX + Math.max(0.08, roarP * 0.65 + atkP * 0.58 + Math.sin(now * 3.2) * 0.08);
      if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.baseRotX - atkP * 0.72 + Math.sin(now * 2.8) * 0.16;
      if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.baseRotX - atkP * 0.65 - Math.sin(now * 2.8) * 0.16;
    } else if (c.type === 'drake') {
      // Elemental Drake: powerful rhythmic wingbeats, tail whip & fiery breath rear-up
      const flapSpeed = hasAggro ? 7.2 : 4.2;
      const flapAmp = hasAggro ? 0.52 : 0.30;
      const flap = Math.sin(now * flapSpeed + atkP * 2.5) * flapAmp;
      if (p.WingL) p.WingL.node.rotation.z = p.WingL.baseRotZ + flap;
      if (p.WingR) p.WingR.node.rotation.z = p.WingR.baseRotZ - flap;
      if (p.Head) p.Head.node.rotation.x = p.Head.baseRotX - roarP * 0.42 - atkP * 0.35 + idleSway;
      if (p.Jaw) p.Jaw.node.rotation.x = p.Jaw.baseRotX + roarP * 0.55 + atkP * 0.65;
      if (p.Tail) p.Tail.node.rotation.y = p.Tail.baseRotY + Math.sin(now * 4.2) * 0.36;
    } else if (c.type === 'wolf') {
      // Murk Wolf: 4-leg gallop + aggressive lunging snap bite + whipping tail
      if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.baseRotX + stride * 0.78;
      if (p.LegR) p.LegR.node.rotation.x = p.LegR.baseRotX + stride * 0.78;
      if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.baseRotX - stride * 0.78;
      if (p.LegL) p.LegL.node.rotation.x = p.LegL.baseRotX - stride * 0.78;
      if (p.Head) p.Head.node.rotation.x = p.Head.baseRotX + atkP * 0.35 - roarP * 0.25;
      if (p.Jaw) p.Jaw.node.rotation.x = p.Jaw.baseRotX + atkP * 0.65 + roarP * 0.4;
      if (p.Tail) p.Tail.node.rotation.y = p.Tail.baseRotY + Math.sin(now * (hasAggro ? 9 : 4)) * 0.42;
    } else if (c.type === 'raptor') {
      // Crimson Raptor: agile sprint + defensive wing flare + rapid beak peck!
      if (p.WingL) p.WingL.node.rotation.z = p.WingL.baseRotZ + Math.sin(now * 9.0) * (0.25 + atkP * 0.45);
      if (p.WingR) p.WingR.node.rotation.z = p.WingR.baseRotZ - Math.sin(now * 9.0) * (0.25 + atkP * 0.45);
      if (p.LegL) p.LegL.node.rotation.x = p.LegL.baseRotX + stride * 0.75;
      if (p.LegR) p.LegR.node.rotation.x = p.LegR.baseRotX - stride * 0.75;
      if (p.Head) p.Head.node.rotation.x = p.Head.baseRotX + atkP * 0.68 + idleSway;
      if (p.Tail) p.Tail.node.rotation.x = p.Tail.baseRotX - atkP * 0.35;
    } else if (c.type === 'gromp') {
      // Gromp: frog hop + puffed throat swell before toxic spit!
      const puff = 1.0 + Math.sin(now * 3.5) * 0.04 + atkP * 0.22;
      if (p.Body) p.Body.node.scale.set(puff, 1.0 + atkP * 0.12, puff);
      if (p.Jaw) p.Jaw.node.rotation.x = p.Jaw.baseRotX + atkP * 0.62;
      if (p.Head) p.Head.node.rotation.x = p.Head.baseRotX - atkP * 0.28;
      if (p.LegL) p.LegL.node.rotation.x = p.LegL.baseRotX + stride * 0.6;
      if (p.LegR) p.LegR.node.rotation.x = p.LegR.baseRotX + stride * 0.6;
    } else if (c.type === 'red') {
      // Red Brambleback: keep arms & claws unified (claws share mesh with LegL/LegR) and animate whole-body lunge/slam
      if (p.LegL) p.LegL.node.rotation.x = p.LegL.baseRotX;
      if (p.LegR) p.LegR.node.rotation.x = p.LegR.baseRotX;
      if (p.ArmL) {
        p.ArmL.node.rotation.x = p.ArmL.baseRotX;
        p.ArmL.node.rotation.z = p.ArmL.baseRotZ;
      }
      if (p.ArmR) {
        p.ArmR.node.rotation.x = p.ArmR.baseRotX;
        p.ArmR.node.rotation.z = p.ArmR.baseRotZ;
      }
      if (mr) {
        const atkArc = Math.sin(atkP * Math.PI);
        mr.position.y = Math.abs(stride) * 0.14 + atkArc * 0.24;
        mr.position.z = atkArc * 0.28;
        mr.rotation.x = (c.isMoving ? 0.06 : 0) - roarP * 0.20 + atkArc * 0.32;
        mr.rotation.z = stride * 0.06;
      }
      if (p.Head) {
        p.Head.node.rotation.y = p.Head.baseRotY + Math.sin(now * 1.8 + c.homeX) * 0.14;
        p.Head.node.rotation.x = p.Head.baseRotX - roarP * 0.24 + atkP * 0.20;
      }
    } else {
      // Blue Sentinel & Ancient Krug: lumbering titan stride + double-arm ground slam + chest roar!
      if (p.LegL) p.LegL.node.rotation.x = p.LegL.baseRotX + stride * 0.58;
      if (p.LegR) p.LegR.node.rotation.x = p.LegR.baseRotX - stride * 0.58;
      if (p.ArmL) {
        p.ArmL.node.rotation.x = p.ArmL.baseRotX - atkP * 1.42 - roarP * 0.75 - stride * 0.42 + idleSway;
        p.ArmL.node.rotation.z = p.ArmL.baseRotZ + roarP * 0.48;
      }
      if (p.ArmR) {
        p.ArmR.node.rotation.x = p.ArmR.baseRotX - atkP * 1.28 - roarP * 0.75 + stride * 0.42 - idleSway;
        p.ArmR.node.rotation.z = p.ArmR.baseRotZ - roarP * 0.48;
      }
      if (p.Head) {
        p.Head.node.rotation.y = p.Head.baseRotY + Math.sin(now * 1.8 + c.homeX) * 0.16;
        p.Head.node.rotation.x = p.Head.baseRotX - roarP * 0.28 + atkP * 0.22;
      }
    }

    // Animate pack mates energetically alongside camp leader
    for (let pi = 0; pi < (c.packRoots || []).length; pi++) {
      const pr = c.packRoots[pi];
      pr.position.y = Math.abs(Math.sin(now * (hasAggro ? 8 : 3.5) + pi * 1.8)) * (hasAggro ? 0.22 : 0.08);
      pr.rotation.y = Math.sin(now * 2.4 + pi * 2.1) * 0.25;
    }
  }

  isStructureVulnerable(struct) {
    if (!struct.alive) return false;
    if (struct.isTurret) {
      if (struct.req) {
        const reqTurret = this.turrets.find((t) => t.id === struct.req);
        if (reqTurret && reqTurret.alive) return false;
      }
      if (struct.reqAllOuterTurrets) {
        const outerAlive = this.turrets.some(
          (t) => t.team === struct.reqAllOuterTurrets && t.tier <= 3 && t.alive
        );
        if (outerAlive) return false;
      }
      if (struct.reqAnyInhib) {
        const anyDown = this.inhibs.some((inh) => inh.team === struct.reqAnyInhib && !inh.alive);
        if (!anyDown) return false;
      }
      return true;
    }
    if (struct.isInhib) {
      const reqTurret = this.turrets.find((t) => t.id === struct.req);
      return !(reqTurret && reqTurret.alive);
    }
    if (struct.isNexus) {
      const nexTurrets = this.turrets.filter((t) => t.team === struct.team && t.lane === 'nexus');
      return nexTurrets.every((t) => !t.alive);
    }
    return true;
  }

  spawnWave() {
    this.waveCount++;
    if (this.waveCount === 1 && this.game?.mode !== 'practice') {
      soundEngine.playAnnouncer('minions_spawn');
    }
    const hasCannon = this.waveCount % 3 === 0;
    for (const lane of ['top', 'mid', 'bot']) {
      for (const team of ['blue', 'red']) {
        const enemyTeam = team === 'blue' ? 'red' : 'blue';
        const enemyInhibDown = this.inhibs.some((i) => i.team === enemyTeam && i.lane === lane && !i.alive);
        const wps = team === 'blue' ? LANE_WAYPOINTS[lane] : [...LANE_WAYPOINTS[lane]].reverse();

        const types = ['melee', 'melee', 'melee', 'caster', 'caster', 'caster'];
        if (hasCannon) types.push('cannon');
        if (enemyInhibDown) types.push('super');

        types.forEach((mType, idx) => {
          const offset = (idx - 3) * 1.1;
          const x = wps[0].x + offset * 0.6;
          const z = wps[0].z - offset * 0.6;
          const scale = mType === 'super' ? 1.45 : mType === 'cannon' ? 1.25 : 0.9;
          const mesh = this._buildMinionMesh(team, mType);
          mesh.position.set(x, 0, z);
          this.game.scene.add(mesh);

          const w = Math.max(0, this.waveCount - 1);
          const baseMaxHp =
            mType === 'super' ? Math.round(2800 + 90 * w)
            : mType === 'cannon' ? Math.round(850 + 55 * w)
            : mType === 'melee' ? Math.round(450 + 22 * w)
            : Math.round(290 + 15 * w);
          const baseAd =
            mType === 'super' ? Math.round(160 + 10 * w)
            : mType === 'cannon' ? Math.round(40 + 4.0 * w)
            : mType === 'caster' ? Math.round(22 + 2.5 * w)
            : Math.round(12 + 1.8 * w);
          const baseArmor =
            mType === 'super' ? 45 + Math.min(55, w)
            : mType === 'cannon' ? 10 + Math.min(35, w)
            : mType === 'melee' ? 4 + Math.min(20, Math.floor(w * 0.5))
            : 2 + Math.min(12, Math.floor(w * 0.35));
          const baseMr =
            mType === 'super' ? 30
            : mType === 'cannon' ? 10 + Math.min(25, Math.floor(w * 0.7))
            : mType === 'melee' ? 4 + Math.min(16, Math.floor(w * 0.4))
            : 2 + Math.min(12, Math.floor(w * 0.35));
          const baseSpeed = 6.2 + Math.min(1.2, w * 0.04);
          const gold = mType === 'super' ? 90 : mType === 'cannon' ? 60 : mType === 'melee' ? 21 : 14;
          const xp = mType === 'super' ? 95 : mType === 'cannon' ? 90 : 58;
          const baseRadius = 0.55 * scale;

          const minionObj = {
            id: `m_${this.waveCount}_${team}_${lane}_${idx}`,
            isMinion: true,
            mType,
            team,
            lane,
            alive: true,
            baseMaxHp,
            baseAd,
            baseArmor,
            baseMr,
            baseSpeed,
            baseRadius,
            baronEmpowered: false,
            hp: baseMaxHp,
            maxHp: baseMaxHp,
            armor: baseArmor,
            mr: baseMr,
            ad: baseAd,
            gold,
            xp,
            range: mType === 'caster' || mType === 'cannon' ? 10 : 2.6,
            speed: baseSpeed,
            radius: baseRadius,
            wps,
            wpIndex: 1,
            pos: mesh.position,
            mesh,
            nextAttack: 0,
            isMoving: false,
            walkPhase: Math.random() * 6,
            attackAnimTimer: 0,
            hitFlashTimer: 0,
            seed: Math.random() * 10,
          };
          if ((this.game.teamBaronUntil?.[team] || 0) > this.game.time) {
            this._setMinionBaronEmpowerment(minionObj, true);
          }
          this.minions.push(minionObj);
        });
      }
    }
    if (this.game) this.game._enemyTargetCacheFrame = -1;
  }

  // Baron Nashor Buff (2 minutes): empowers team minions (+20% base stats, 1.3x size + purple ring underfoot!)
  _setMinionBaronEmpowerment(m, empowered) {
    if (!m || m.baronEmpowered === empowered) return;
    m.baronEmpowered = empowered;
    const hpRatio = m.maxHp > 0 ? m.hp / m.maxHp : 1;
    if (empowered) {
      m.maxHp = Math.round((m.baseMaxHp || m.maxHp) * 1.2);
      m.hp = Math.round(m.maxHp * hpRatio);
      m.ad = Math.round((m.baseAd || m.ad) * 1.2);
      m.armor = Math.round((m.baseArmor || m.armor) * 1.2);
      m.mr = Math.round((m.baseMr || m.mr) * 1.2);
      m.speed = (m.baseSpeed || 6.2) * 1.22;
      m.radius = (m.baseRadius || m.radius) * 1.3;
      if (m.mesh) {
        m.mesh.scale.setScalar(1.3);
        if (!m.baronAura) {
          const auraGrp = new THREE.Group();
          const outerRing = new THREE.Mesh(
            new THREE.RingGeometry(0.68, 1.02, 24),
            new THREE.MeshBasicMaterial({
              color: 0xa855f7,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.85,
              depthWrite: false,
            })
          );
          outerRing.rotation.x = -Math.PI / 2;
          outerRing.position.y = 0.05;
          const innerRing = new THREE.Mesh(
            new THREE.RingGeometry(0.42, 0.66, 24),
            new THREE.MeshBasicMaterial({
              color: 0xc084fc,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.45,
              depthWrite: false,
            })
          );
          innerRing.rotation.x = -Math.PI / 2;
          innerRing.position.y = 0.045;
          auraGrp.add(outerRing, innerRing);
          m.mesh.add(auraGrp);
          m.baronAura = auraGrp;
        }
        m.baronAura.visible = true;
      }
    } else {
      m.maxHp = m.baseMaxHp || m.maxHp;
      m.hp = Math.min(m.maxHp, Math.round(m.maxHp * hpRatio));
      m.ad = m.baseAd || m.ad;
      m.armor = m.baseArmor || m.armor;
      m.mr = m.baseMr || m.mr;
      m.speed = m.baseSpeed || 6.2;
      m.radius = m.baseRadius || m.radius;
      if (m.mesh) m.mesh.scale.setScalar(1.0);
      if (m.baronAura) m.baronAura.visible = false;
    }
  }

  _launchMinionProjectile(m, target) {
    const isCannon = m.mType === 'cannon';
    const col = m.team === 'blue' ? (isCannon ? 0xfbbf24 : 0x38bdf8) : (isCannon ? 0xf97316 : 0xf43f5e);
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(isCannon ? 0.24 : 0.16, 10, 8),
      new THREE.MeshBasicMaterial({ color: col })
    );
    const sy = isCannon ? 1.25 : 1.05;
    orb.position.set(m.pos.x, sy, m.pos.z);
    this.game.scene.add(orb);
    this.minionProjectiles.push({
      owner: m,
      target,
      dmg: m.ad,
      color: col,
      isCannon,
      mesh: orb,
      pos: orb.position.clone(),
      speed: isCannon ? 22 : 19,
      age: 0,
    });
  }

  placeWard(owner, x, z, opts = {}) {
    const team = owner?.team || opts.team || 'blue';
    const isBlue = team !== 'red';
    const col = isBlue ? 0x0ac8b9 : 0xe84057;
    const groundY = getGroundHeight(x, z);

    const root = new THREE.Group();
    root.position.set(x, groundY, z);

    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.5),
      new THREE.MeshBasicMaterial({
        map: getContactShadowTexture(),
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.03;
    root.add(contactShadow);

    const glowRing = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.72, 24),
      new THREE.MeshBasicMaterial({
        color: col,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    glowRing.rotation.x = -Math.PI / 2;
    glowRing.position.y = 0.04;
    root.add(glowRing);

    const teamGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.1, 0),
      new THREE.MeshBasicMaterial({
        color: isBlue ? 0x38bdf8 : 0xfb7185,
        transparent: true,
        opacity: 0.9,
      })
    );
    teamGem.position.y = 1.5;
    root.add(teamGem);

    const glowTex = this.game.abilities?.vfx?.tex?.softGlow;
    let tipGlow = null;
    if (glowTex) {
      tipGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTex,
          color: col,
          transparent: true,
          opacity: 0.65,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      tipGlow.position.y = 1.48;
      tipGlow.scale.set(0.75, 0.75, 1);
      root.add(tipGlow);
    }

    const fallbackGroup = new THREE.Group();
    const fallbackMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.35, 1.1, 8),
      new THREE.MeshBasicMaterial({ color: col })
    );
    fallbackMesh.position.y = 0.55;
    fallbackGroup.add(fallbackMesh);
    root.add(fallbackGroup);

    const modelWrap = new THREE.Group();
    root.add(modelWrap);

    this.game.scene.add(root);

    const ward = {
      team,
      x,
      z,
      radius: 14,
      until: this.game.time + (opts.duration ?? 90),
      mesh: root,
      mixer: null,
      glowRing,
      teamGem,
      tipGlow,
      contactShadow,
      fallbackGroup,
      modelWrap,
      removed: false,
    };
    this.wards.push(ward);

    const attachWardGLB = (gltf) => {
      if (!gltf || ward.removed || !ward.mesh?.parent) return;
      const inst = buildControlWardInstance(gltf, team);
      if (!inst) return;
      modelWrap.clear();
      modelWrap.add(inst);
      fallbackGroup.visible = false;
      ward.mixer = inst.userData?.mixer || null;
    };

    const cached = getCachedControlWardGLTF();
    if (cached) {
      attachWardGLB(cached);
    } else {
      loadControlWardMesh()
        .then(attachWardGLB)
        .catch(() => {});
    }

    return ward;
  }

  _cleanupWard(ward) {
    if (!ward) return;
    ward.removed = true;
    if (ward.mixer) {
      try {
        ward.mixer.stopAllAction();
        const mixerRoot = ward.mixer.getRoot?.();
        if (mixerRoot) ward.mixer.uncacheRoot(mixerRoot);
      } catch {}
      ward.mixer = null;
    }
    if (ward.mesh) {
      this.game.scene.remove(ward.mesh);
    }
    const localMeshes = [ward.contactShadow, ward.glowRing, ward.teamGem, ward.tipGlow];
    for (const m of localMeshes) {
      if (!m) continue;
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
    }
    if (ward.fallbackGroup) {
      ward.fallbackGroup.traverse((o) => {
        if (o.isMesh) {
          if (o.geometry) o.geometry.dispose();
          if (o.material) {
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            mats.forEach((mat) => mat?.dispose?.());
          }
        }
      });
    }
  }

  spawnPracticeDummy(x, z) {
    const cypherDummyAgent = {
      id: 'cypher',
      name: 'CYPHER (Hình nhân)',
      noGun: true,
      colors: { primary: 0xe2e8f0, secondary: 0x334155, accent: 0x38bdf8, skin: 0x1e293b, hair: 0x0f172a, style: 'armored' },
    };
    const mesh = createChampionMesh(cypherDummyAgent, 'red', { showWeapon: false });
    const lp = this.game.localPlayer;
    mesh.position.set(x, 0, z);
    if (lp) mesh.rotation.y = Math.atan2(lp.pos.x - x, lp.pos.z - z);
    const glowOutline = this.game.abilities?.vfx?.createTargetGlowOutline?.(2.05, 0.65, 0xff4655);
    if (glowOutline) mesh.add(glowOutline);
    this.game.scene.add(mesh);
    this.dummies.push({
      id: `dummy_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: 'Cypher Hình Nhân',
      agent: cypherDummyAgent,
      team: 'red',
      isDummy: true,
      alive: true,
      hp: 10000,
      maxHp: 10000,
      armor: 50,
      mr: 50,
      radius: 0.75,
      velY: 0,
      knockup: null,
      revealedUntil: 0,
      glowingUntil: 0,
      sovaGlowUntil: 0,
      buffs: [],
      stunUntil: 0,
      rootUntil: 0,
      blindUntil: 0,
      nearsightUntil: 0,
      fragileUntil: 0,
      suppressUntil: 0,
      concussUntil: 0,
      pos: mesh.position,
      mesh,
      glowOutline: glowOutline || null,
    });
    if (this.game) this.game._enemyTargetCacheFrame = -1;
  }

  clearDummies() {
    for (const dm of this.dummies) {
      if (dm?.mesh) this.game.scene.remove(dm.mesh);
    }
    this.dummies = [];
    if (this.game) this.game._enemyTargetCacheFrame = -1;
  }

  resetToInitial() {
    this.clearDummies();
    for (const w of this.wards) {
      this._cleanupWard(w);
    }
    this.wards.length = 0;
    for (const list of [
      this.minions,
      this.turretFireballs,
      this.minionProjectiles,
      this.monsterProjectiles,
    ]) {
      for (const item of list) {
        if (item?.mesh) this.game.scene.remove(item.mesh);
      }
      list.length = 0;
    }
    for (const hz of this.monsterHazards) {
      if (hz?.ring) this.game.scene.remove(hz.ring);
    }
    this.monsterHazards.length = 0;
    this.waveCount = 0;
    this.nextWaveTime = 15.0;
    this.localTargetedByTurret = false;
    if (this.turretFireLight) this.turretFireLight.intensity = 0;

    for (const t of this.turrets) {
      const initHp = t.tier === 1 ? Math.round((t.baseHp || 3500) * 1.2) : (t.baseHp || 3500);
      t.alive = true;
      t.hp = initHp;
      t.maxHp = initHp;
      t.earlyBuffExpired = t.tier !== 1;
      t.currentTarget = null;
      t.hasEnemyMinionsInRange = false;
      t.nextShot = 0;
      t.champRampStacks = 0;
      t.lastChampShotAt = -99;
      t.platesTaken = 0;
      t._destroyedAnnounced = false;
      if (t.mesh) t.mesh.visible = true;
      if (t.rangeMat) t.rangeMat.opacity = 0.0;
    }
    for (const inh of this.inhibs) {
      inh.alive = true;
      inh.hp = inh.maxHp || 3000;
      inh.respawnAt = 0;
      if (inh.mesh) inh.mesh.visible = true;
    }
    for (const n of this.nexuses) {
      n.alive = true;
      n.hp = n.maxHp || 5500;
      if (n.mesh) n.mesh.visible = true;
    }
    for (const c of this.camps) {
      c.alive = false;
      c.pos.set(c.homeX, 0, c.homeZ);
      c.aggroTarget = null;
      c.lastAttacker = null;
      c.lastDamagedAt = -99;
      c.resetting = false;
      c.wasAggro = false;
      c.lungeTimer = 0;
      c.attackAnimTimer = 0;
      c.respawnAt = c.type === 'baron' ? 900.0 : c.type === 'drake' ? 180.0 : 15.0;
      if (c.mesh) {
        c.mesh.visible = false;
        c.mesh.rotation.y = c.homeYaw ?? 0;
      }
    }
  }

  serializeEntitiesForSync() {
    return {
      waveCount: this.waveCount,
      nextWaveTime: Number((this.nextWaveTime || 0).toFixed(1)),
      turrets: this.turrets.map((t) => ({
        id: t.id,
        hp: Math.round(t.hp),
        alive: t.alive,
        hasMinions: !!t.hasEnemyMinionsInRange,
        earlyBuffExpired: !!t.earlyBuffExpired,
        platesTaken: t.platesTaken || 0,
      })),
      inhibs: this.inhibs.map((i) => ({
        id: i.id,
        hp: Math.round(i.hp),
        alive: i.alive,
        respawnAt: Number((i.respawnAt || 0).toFixed(1)),
      })),
      nexuses: this.nexuses.map((n) => ({ id: n.id, hp: Math.round(n.hp), alive: n.alive })),
      camps: this.camps.map((c) => ({
        id: c.id,
        hp: Math.round(c.hp),
        maxHp: Math.round(c.maxHp),
        alive: c.alive,
        x: Number(c.pos.x.toFixed(1)),
        z: Number(c.pos.z.toFixed(1)),
        resetting: !!c.resetting,
        lastDamagedAt: Number((c.lastDamagedAt ?? -99).toFixed(1)),
        respawnAt: Number((c.respawnAt || 0).toFixed(1)),
      })),
      minions: this.minions.slice(0, 72).map((m) => ({
        id: m.id, team: m.team, mType: m.mType, lane: m.lane,
        hp: Math.round(m.hp), maxHp: m.maxHp, x: Number(m.pos.x.toFixed(1)), z: Number(m.pos.z.toFixed(1)),
      })),
    };
  }

  applyEntitiesSync(snap) {
    if (!snap) return;
    if (typeof snap.waveCount === 'number') this.waveCount = snap.waveCount;
    if (typeof snap.nextWaveTime === 'number') this.nextWaveTime = snap.nextWaveTime;
    const turretMap = new Map(this.turrets.map((x) => [x.id, x]));
    const inhibMap = new Map(this.inhibs.map((x) => [x.id, x]));
    const nexusMap = new Map(this.nexuses.map((x) => [x.id, x]));
    const campMap = new Map(this.camps.map((x) => [x.id, x]));
    const minionMap = new Map(this.minions.map((x) => [x.id, x]));

    for (const ts of snap.turrets || []) {
      const t = turretMap.get(ts.id);
      if (t) {
        t.hp = ts.hp;
        t.alive = ts.alive;
        if (t.mesh) t.mesh.visible = !!t.alive;
        if (ts.hasMinions !== undefined) t.hasEnemyMinionsInRange = !!ts.hasMinions;
        if (ts.earlyBuffExpired !== undefined) t.earlyBuffExpired = !!ts.earlyBuffExpired;
        if (typeof ts.platesTaken === 'number') t.platesTaken = ts.platesTaken;
      }
    }
    for (const is of snap.inhibs || []) {
      const i = inhibMap.get(is.id);
      if (i) {
        i.hp = is.hp;
        i.alive = is.alive;
        if (i.mesh) i.mesh.visible = !!i.alive;
        if (typeof is.respawnAt === 'number') i.respawnAt = is.respawnAt;
      }
    }
    for (const ns of snap.nexuses || []) {
      const n = nexusMap.get(ns.id);
      if (n) {
        n.hp = ns.hp;
        n.alive = ns.alive;
        if (n.mesh) n.mesh.visible = !!n.alive;
      }
    }
    for (const cs of snap.camps || []) {
      const c = campMap.get(cs.id);
      if (c) {
        if (typeof cs.maxHp === 'number' && cs.maxHp > 0) c.maxHp = cs.maxHp;
        c.hp = cs.hp;
        c.alive = cs.alive;
        if (c.mesh) c.mesh.visible = !!c.alive;
        c.resetting = !!cs.resetting;
        c.lastDamagedAt = cs.lastDamagedAt ?? c.lastDamagedAt;
        if (typeof cs.respawnAt === 'number') c.respawnAt = cs.respawnAt;
        if (cs.alive) {
          c.isMoving = Math.hypot(cs.x - c.pos.x, cs.z - c.pos.z) > 0.05;
          const jumpDist = Math.hypot(cs.x - c.pos.x, cs.z - c.pos.z);
          if (!c._hasNetPos || jumpDist > 8) {
            c.pos.set(cs.x, 0, cs.z);
            c._hasNetPos = true;
          }
          c._netX = cs.x;
          c._netZ = cs.z;
        }
      }
    }
    if (Array.isArray(snap.minions)) {
      const seen = new Set();
      for (const ms of snap.minions) {
        seen.add(ms.id);
        let m = minionMap.get(ms.id);
        if (!m) {
          const mesh = this._buildMinionMesh(ms.team, ms.mType);
          mesh.position.set(ms.x, 0, ms.z);
          this.game.scene.add(mesh);
          m = {
            id: ms.id, isMinion: true, mType: ms.mType, team: ms.team, lane: ms.lane,
            alive: true, hp: ms.hp, maxHp: ms.maxHp, armor: 10, mr: 10, ad: 15, gold: 20, xp: 58,
            range: 4, speed: 6, radius: 0.55, wps: [], wpIndex: 0, pos: mesh.position, mesh, nextAttack: 0,
            isMoving: false, walkPhase: Math.random() * 6, attackAnimTimer: 0, hitFlashTimer: 0, seed: Math.random() * 10,
            _netX: ms.x, _netZ: ms.z, _hasNetPos: true,
          };
          this.minions.push(m);
        } else {
          m.isMoving = Math.hypot(ms.x - m.pos.x, ms.z - m.pos.z) > 0.05;
          if (typeof ms.maxHp === 'number' && ms.maxHp > 0) m.maxHp = ms.maxHp;
          m.hp = ms.hp;
          const jumpDist = Math.hypot(ms.x - m.pos.x, ms.z - m.pos.z);
          if (!m._hasNetPos || jumpDist > 8) {
            m.pos.set(ms.x, 0, ms.z);
            m._hasNetPos = true;
          }
          m._netX = ms.x;
          m._netZ = ms.z;
        }
      }
      for (let i = this.minions.length - 1; i >= 0; i--) {
        if (!seen.has(this.minions[i].id)) {
          this.game.scene.remove(this.minions[i].mesh);
          this.minions.splice(i, 1);
        }
      }
    }
  }

  update(dt) {
    const now = this.game.time;
    const isClientFollower = this.game.network?.roomId && !this.game.isOnlineHost;

    if (!isClientFollower && this.game.mode !== 'practice' && now >= this.nextWaveTime) {
      this.nextWaveTime = now + 30.0;
      this.spawnWave();
    }

    for (const n of this.nexuses) {
      if (n.alive && n.core) {
        n.core.rotation.y += dt * 1.2;
        if (n.ring1) n.ring1.rotation.x += dt * 0.9;
      }
    }
    for (const inh of this.inhibs) {
      if (inh.alive) {
        if (inh.orb) inh.orb.rotation.y += dt * 1.5;
        if (inh.halo) inh.halo.rotation.z += dt * 1.1;
      } else if (!isClientFollower && inh.respawnAt > 0 && now >= inh.respawnAt) {
        inh.alive = true;
        inh.hp = inh.maxHp;
        inh.mesh.visible = true;
        inh.respawnAt = 0;
      }
    }

    // ==================== TURRET VISUALS + FLYING FIREBALL LAUNCH (NO LASER!) ====================
    const localP = this.game.localPlayer;
    this.localTargetedByTurret = false;
    for (const t of this.turrets) {
      if (!t.alive) {
        t.mesh.visible = false;
        continue;
      }
      if (!isClientFollower && now >= 300 && t.tier === 1 && !t.earlyBuffExpired) {
        t.earlyBuffExpired = true;
        const base = t.baseHp || 3500;
        const ratio = t.maxHp > 0 ? t.hp / t.maxHp : 1;
        t.maxHp = base;
        t.hp = Math.min(base, Math.max(1, Math.round(base * ratio)));
      }
      t.mesh.visible = !localP || Math.hypot(t.pos.x - localP.pos.x, t.pos.z - localP.pos.z) <= 82;
      if (t.crystal) t.crystal.rotation.y += dt * 1.8;
      if (t.haloRing) {
        t.haloRing.rotation.z += dt * 1.3;
        t.haloRing.rotation.y -= dt * 0.85;
      }
      t.hasEnemyMinionsInRange = this.minions.some(
        (m) => m.alive && m.team !== t.team && isInTurretRange(t, m.pos.x, m.pos.z)
      );

      if (localP && t.team !== localP.team) {
        const localInDuel = !!this.game.abilities?.isUnitInIsoDuel?.(localP) || (localP.pos.y ?? 0) < -5.0;
        const dPlayer = Math.hypot(localP.pos.x - t.pos.x, localP.pos.z - t.pos.z);
        if (!localInDuel && dPlayer <= TURRET_RANGE + 8.5 && localP.alive) {
          const targetingLocal = t.currentTarget === localP && isInTurretRange(t, localP.pos.x, localP.pos.z);
          if (targetingLocal) {
            this.localTargetedByTurret = true;
            soundEngine.playTurretWarn();
          }
          t.rangeMat.color.setHex(targetingLocal ? 0xef4444 : 0x22c55e);
          t.rangeMat.opacity = targetingLocal ? 0.55 + Math.sin(now * 10) * 0.25 : 0.35;
        } else {
          t.rangeMat.opacity = 0;
        }
      }

      if (t.currentTarget && (t.currentTarget.reynaDismissUntil || 0) > now) {
        t.currentTarget = null;
      }
      if (!isClientFollower && now >= t.nextShot) {
        const enemyPool = [
          ...this.minions.filter((m) => m.alive && m.team !== t.team),
          ...this.game.champions.filter(
            (c) =>
              c.alive &&
              c.team !== t.team &&
              !((c.yoruUltUntil || 0) > now) &&
              !((c.reynaDismissUntil || 0) > now) &&
              !this.game.abilities?.isUnitInIsoDuel?.(c) &&
              (c.pos.y ?? 0) >= -5.0
          ),
        ].filter((u) => (u.pos.y ?? 0) >= -5.0 && isInTurretRange(t, u.pos.x, u.pos.z));

        if (enemyPool.length > 0) {
          let target = enemyPool.find((u) => u.isChampion && u.lastAttackedAllyTurretRangeUntil > now);
          if (!target) {
            target = enemyPool
              .filter((u) => u.isMinion)
              .sort((a, b) => Math.hypot(a.pos.x - t.pos.x, a.pos.z - t.pos.z) - Math.hypot(b.pos.x - t.pos.x, b.pos.z - t.pos.z))[0];
          }
          if (!target) target = enemyPool[0];
          t.currentTarget = target;
          t.nextShot = now + 1.25;
          if (target.isChampion) {
            if (now - t.lastChampShotAt > 3.5) t.champRampStacks = 0;
          } else {
            t.champRampStacks = 0;
          }
          const { dmg, dmgType } = calcTurretDamage(now, target, t.champRampStacks, t.tier || 1);
          if (target.isChampion) {
            t.champRampStacks += 1;
            t.lastChampShotAt = now;
          }
          // Launch a real 3D flying homing FIREBALL (damage applies on impact!)
          this.launchTurretFireball(t, target, dmg, dmgType, false);
          if (this.game.isOnlineHost && this.game.network?.roomId) {
            this.game.network.send({ type: 'turret_fireball', turretId: t.id, targetId: target.id });
          }
        } else {
          t.currentTarget = null;
          t.champRampStacks = 0;
        }
      }
    }

    // ==================== TICK FLYING HOMING TURRET FIREBALLS ====================
    for (let i = this.turretFireballs.length - 1; i >= 0; i--) {
      const fb = this.turretFireballs[i];
      fb.age += dt;
      if (fb.target && fb.target.alive) {
        fb.lastTargetPos.set(
          fb.target.pos.x,
          (fb.target.pos.y || 0) + (fb.target.isChampion ? 1.25 : 0.85),
          fb.target.pos.z
        );
      }
      const dx = fb.lastTargetPos.x - fb.pos.x;
      const dy = fb.lastTargetPos.y - fb.pos.y;
      const dz = fb.lastTargetPos.z - fb.pos.z;
      const dist = Math.hypot(dx, dy, dz);
      const step = fb.speed * dt;

      if (dist <= step + 0.55 || fb.age >= fb.maxAge) {
        // FIREBALL IMPACT!
        this.game.scene.remove(fb.mesh);
        if (this.game.abilities?.vfx) {
          this.game.abilities.vfx.spawnTurretFireballExplosion(
            fb.lastTargetPos.x,
            fb.lastTargetPos.y,
            fb.lastTargetPos.z,
            fb.color,
            2.9
          );
        }
        const localOnSurface = localP && !this.game.abilities?.isUnitInIsoDuel?.(localP) && (localP.pos.y ?? 0) >= -5.0;
        if ((fb.target?.isLocalPlayer && localOnSurface) || (localOnSurface && Math.hypot(localP.pos.x - fb.lastTargetPos.x, localP.pos.z - fb.lastTargetPos.z) < 22)) {
          soundEngine.playFireballImpact();
        }
        const tgtIsolated = !fb.target || !!this.game.abilities?.isUnitInIsoDuel?.(fb.target) || (fb.target.pos.y ?? 0) < -5.0;
        if (!fb.visualOnly && !tgtIsolated && fb.target.alive) {
          const res = applyDamage(fb.turret, fb.target, fb.dmg, fb.dmgType, {});
          if (fb.target.isChampion) {
            if (fb.target.isLocalPlayer) soundEngine.playDamageTaken();
            if (res.killed) this.game.handleChampionDeath(fb.target, null);
          } else if (fb.target.isMinion) {
            fb.target.hitFlashTimer = 0.14;
          }
        }
        this.turretFireballs.splice(i, 1);
      } else {
        const invD = 1 / dist;
        fb.pos.x += dx * invD * step;
        fb.pos.y += dy * invD * step;
        fb.pos.z += dz * invD * step;
        fb.mesh.position.copy(fb.pos);
        fb.mesh.visible = !this.game.isPositionVisibleToLocalViewer || this.game.isPositionVisibleToLocalViewer(fb.pos.x, fb.pos.z, fb.pos.y ?? 0);
        // Aim fireball aerodynamic nose along velocity vector and spin inner plasma core!
        fb.mesh.lookAt(fb.lastTargetPos);
        if (fb.coreWrap) fb.coreWrap.rotation.z += dt * 9.5;
        // Roaring fire & smoke trail behind the flying fireball!
        if (this.game.abilities?.vfx) {
          this.game.abilities.vfx.emitThrowTrail(fb.pos, 'fire', fb.color);
          if (Math.random() < 0.45) {
            this.game.abilities.vfx.emitThrowTrail(fb.pos, 'poison', 0x451a03);
          }
        }
      }
    }

    // Move single persistent fireball PointLight to closest active fireball (intensity=0 when none -> ZERO shader recompile!)
    if (this.turretFireLight) {
      let bestFb = null;
      let bestD = Infinity;
      for (const fb of this.turretFireballs) {
        if (fb.mesh && !fb.mesh.visible) continue;
        const d = localP ? Math.hypot(fb.pos.x - localP.pos.x, fb.pos.z - localP.pos.z) : 0;
        if (d < bestD) { bestD = d; bestFb = fb; }
      }
      if (bestFb) {
        this.turretFireLight.position.copy(bestFb.pos);
        this.turretFireLight.color.setHex(bestFb.color || 0xff7a22);
        this.turretFireLight.intensity = 4.2;
      } else {
        this.turretFireLight.intensity = 0;
      }
    }

    // ==================== TICK MINION PROJECTILES (CASTER ORBS & CANNONBALLS) ====================
    for (let i = this.minionProjectiles.length - 1; i >= 0; i--) {
      const mp = this.minionProjectiles[i];
      mp.age += dt;
      if (!mp.target || !mp.target.alive || mp.age > 2.2) {
        this.game.scene.remove(mp.mesh);
        this.minionProjectiles.splice(i, 1);
        continue;
      }
      const tx = mp.target.pos.x;
      const ty = (mp.target.pos.y || 0) + 1.0;
      const tz = mp.target.pos.z;
      const dx = tx - mp.pos.x, dy = ty - mp.pos.y, dz = tz - mp.pos.z;
      const d = Math.hypot(dx, dy, dz);
      const step = mp.speed * dt;
      if (d <= step + 0.4) {
        this.game.scene.remove(mp.mesh);
        const res = applyDamage(mp.owner, mp.target, mp.dmg, 'physical', { isBasicAttack: true });
        if (mp.target.isChampion && res.killed) this.game.handleChampionDeath(mp.target, null);
        if (mp.target.isMinion) mp.target.hitFlashTimer = 0.14;
        if (mp.isCannon && this.game.abilities?.vfx) {
          this.game.abilities.vfx.spawnImpactBurst(tx, ty, tz, 1.3, 'fire', mp.color, 0.24);
        }
        this.minionProjectiles.splice(i, 1);
      } else {
        mp.pos.x += (dx / d) * step;
        mp.pos.y += (dy / d) * step;
        mp.pos.z += (dz / d) * step;
        mp.mesh.position.copy(mp.pos);
        mp.mesh.visible = !this.game.isPositionVisibleToLocalViewer || this.game.isPositionVisibleToLocalViewer(mp.pos.x, mp.pos.z, mp.pos.y ?? 0);
      }
    }

    // ==================== MINION AI & ARTICULATED ANIMATION ====================
    for (let i = this.minions.length - 1; i >= 0; i--) {
      const m = this.minions[i];
      if (!m.alive) {
        this.game.scene.remove(m.mesh);
        this.minions.splice(i, 1);
        continue;
      }
      const wantBaron = (this.game.teamBaronUntil?.[m.team] || 0) > now;
      if (m.baronEmpowered !== wantBaron) this._setMinionBaronEmpowerment(m, wantBaron);
      if (!isClientFollower) {
        m.isMoving = false;
        const MINION_SIGHT_RANGE = 11.5;
        const isEnemyChampVisible = (e) => {
          if (!e || !e.alive) return false;
          if ((e.reynaDismissUntil || 0) > now) return false;
          if (this.game.abilities?.isUnitInIsoDuel?.(e)) return false;
          if (!this.game.isUnitVisibleToTeam(e, m.team)) return false;
          if (
            (e.brushId && (e.brushRevealedUntil || 0) <= now) ||
            (e.skillStealthUntil || 0) > now ||
            this.game._isVisionLineBlocked?.(m.pos.x, m.pos.z, e.pos.x, e.pos.z)
          ) {
            return false;
          }
          return true;
        };

        let target = null;
        let bestDist = MINION_SIGHT_RANGE;

        // Priority 1: Enemy champion inside sight range who damaged an ally (drops immediately if out of sight/range)
        if (m.aggroChamp) {
          const ac = m.aggroChamp;
          const acDist = ac.alive ? Math.hypot(ac.pos.x - m.pos.x, ac.pos.z - m.pos.z) : Infinity;
          if (ac.alive && now < (m.aggroChampUntil || 0) && acDist <= MINION_SIGHT_RANGE && isEnemyChampVisible(ac)) {
            target = ac;
            bestDist = acDist;
          } else {
            m.aggroChamp = null;
            m.aggroChampUntil = 0;
          }
        }

        // Priority 2: Enemy minions -> Priority 3: Vulnerable structures/pets -> Priority 4: Unaggro'd champions
        if (!target) {
          const enemies = this.game.getEnemyTargets(m.team);
          let bestMinion = null, bestMinionD = MINION_SIGHT_RANGE;
          let bestStruct = null, bestStructD = MINION_SIGHT_RANGE;
          let bestChamp = null, bestChampD = MINION_SIGHT_RANGE;

          for (const e of enemies) {
            if (!e.alive) continue;
            if (e.isMonster || e.isDummy) continue;
            if (e.isChampion && !isEnemyChampVisible(e)) continue;
            if (e.isStructure && !this.isStructureVulnerable(e)) continue;
            const d = Math.hypot(e.pos.x - m.pos.x, e.pos.z - m.pos.z);
            if (d >= MINION_SIGHT_RANGE) continue;
            if (e.isMinion) {
              if (d < bestMinionD) { bestMinionD = d; bestMinion = e; }
            } else if (e.isChampion) {
              if (d < bestChampD) { bestChampD = d; bestChamp = e; }
            } else {
              if (d < bestStructD) { bestStructD = d; bestStruct = e; }
            }
          }

          if (bestMinion) { target = bestMinion; bestDist = bestMinionD; }
          else if (bestStruct) { target = bestStruct; bestDist = bestStructD; }
          else if (bestChamp) { target = bestChamp; bestDist = bestChampD; }
        }
        if (target) {
          if (bestDist <= m.range + (target.radius || 0.7)) {
            m.mesh.rotation.y = Math.atan2(target.pos.x - m.pos.x, target.pos.z - m.pos.z);
            if (now >= m.nextAttack) {
              m.nextAttack = now + 1.25;
              m.attackAnimTimer = 0.34;
              if (m.range > 4) {
                this._launchMinionProjectile(m, target);
              } else {
                const res = applyDamage(m, target, m.ad, 'physical', { isBasicAttack: true });
                if (target.isChampion && res.killed) this.game.handleChampionDeath(target, null);
                if (target.isMinion) target.hitFlashTimer = 0.14;
              }
            }
          } else {
            const dx = target.pos.x - m.pos.x;
            const dz = target.pos.z - m.pos.z;
            const d = Math.hypot(dx, dz) || 1;
            m.pos.x += (dx / d) * m.speed * dt;
            m.pos.z += (dz / d) * m.speed * dt;
            m.mesh.rotation.y = Math.atan2(dx, dz);
            m.isMoving = true;
          }
        } else if (m.wpIndex < m.wps.length) {
          const wp = m.wps[m.wpIndex];
          const dx = wp.x - m.pos.x;
          const dz = wp.z - m.pos.z;
          const d = Math.hypot(dx, dz);
          if (d < 2.2) m.wpIndex++;
          else {
            m.pos.x += (dx / d) * m.speed * dt;
            m.pos.z += (dz / d) * m.speed * dt;
            m.mesh.rotation.y = Math.atan2(dx, dz);
            m.isMoving = true;
          }
        }
        if (m.isMoving) {
          resolveCircleCollisions(m.pos, 0.55, this.game.abilities?.walls || []);
        }
      } else if (typeof m._netX === 'number' && typeof m._netZ === 'number') {
        const dx = m._netX - m.pos.x;
        const dz = m._netZ - m.pos.z;
        const dist = Math.hypot(dx, dz);
        m.isMoving = dist > 0.05;
        if (dist > 0.005) {
          const a = 1 - Math.exp(-14 * dt);
          m.pos.x += dx * a;
          m.pos.z += dz * a;
          if (m.mesh && dist > 0.05) m.mesh.rotation.y = Math.atan2(dx, dz);
        }
      }
      if (m.mesh) {
        const inView = !localP || Math.hypot(m.pos.x - localP.pos.x, m.pos.z - localP.pos.z) <= 80;
        const occluded = !!(this.game.isPositionVisibleToLocalViewer && !this.game.isPositionVisibleToLocalViewer(m.pos.x, m.pos.z, m.pos.y ?? 0));
        m.mesh.visible = inView && !occluded;
        if (m.mesh.visible) this._animateMinion(m, dt, now);
      }
    }

    // ==================== TICK MONSTER PROJECTILES ====================
    for (let i = this.monsterProjectiles.length - 1; i >= 0; i--) {
      const mp = this.monsterProjectiles[i];
      mp.elapsed += dt;
      const frac = Math.min(1, mp.elapsed / mp.duration);
      const cx = mp.sx + (mp.tx - mp.sx) * frac;
      const cz = mp.sz + (mp.tz - mp.sz) * frac;
      const cy = mp.sy + (mp.ty - mp.sy) * frac + Math.sin(frac * Math.PI) * mp.arcHeight;
      mp.mesh.position.set(cx, cy, cz);
      mp.mesh.visible = !this.game.isPositionVisibleToLocalViewer || this.game.isPositionVisibleToLocalViewer(cx, cz, cy);
      mp.mesh.rotation.y += dt * 8;
      if (Math.random() < 0.7 && this.game.abilities?.vfx) {
        this.game.abilities.vfx.emitThrowTrail(mp.mesh.position, mp.element, mp.color);
      }
      if (mp.elapsed >= mp.duration) {
        this.game.scene.remove(mp.mesh);
        if (mp.isDragonFireball && this.game.abilities?.vfx?.spawnTurretFireballExplosion) {
          this.game.abilities.vfx.spawnTurretFireballExplosion(mp.tx, 0.45, mp.tz, 0xff5e00, 2.4);
        } else if (this.game.abilities?.vfx) {
          this.game.abilities.vfx.spawnImpactBurst(mp.tx, 0.3, mp.tz, mp.splashRad, mp.element, mp.color, 0.42);
        }
        if (mp.target && mp.target.alive) {
          const dImpact = Math.hypot(mp.target.pos.x - mp.tx, mp.target.pos.z - mp.tz);
          if (dImpact <= mp.hitRad) {
            const res = applyDamage(mp.owner, mp.target, mp.dmg, 'magic', {});
            this.game.onUnitDamaged(mp.owner, mp.target, res.dealt, false, res.killed);
            if (res.killed) this.game.handleChampionDeath(mp.target, mp.owner);
            if (mp.target.isLocalPlayer) soundEngine.playJungleAttack(true);
          }
        }
        this.monsterProjectiles.splice(i, 1);
      }
    }

    // ==================== TICK BARON VOID SPINE HAZARDS ====================
    for (let i = this.monsterHazards.length - 1; i >= 0; i--) {
      const hz = this.monsterHazards[i];
      hz.elapsed += dt;
      if (hz.ring) {
        hz.ring.rotation.z += dt * 3.0;
        hz.ring.visible = !this.game.isPositionVisibleToLocalViewer || this.game.isPositionVisibleToLocalViewer(hz.x, hz.z, 0);
      }
      if (hz.elapsed >= hz.delay) {
        this.game.scene.remove(hz.ring);
        if (this.game.abilities?.vfx) {
          this.game.abilities.vfx.spawnImpactBurst(hz.x, 0.2, hz.z, hz.radius, 'poison', 0xa855f7, 0.65);
          this.game.abilities.vfx.spawnElementalBeam(
            new THREE.Vector3(hz.x, 0, hz.z),
            new THREE.Vector3(hz.x, 6.5, hz.z),
            'shadow',
            0xa855f7,
            0.35,
            0.35
          );
        }
        for (const ch of this.game.champions) {
          if (!ch.alive) continue;
          if (Math.hypot(ch.pos.x - hz.x, ch.pos.z - hz.z) <= hz.radius) {
            const res = applyDamage(hz.owner, ch, hz.dmg, 'magic', {});
            this.game.onUnitDamaged(hz.owner, ch, res.dealt, false, res.killed);
            if (res.killed) this.game.handleChampionDeath(ch, hz.owner);
            if (ch.isLocalPlayer) soundEngine.playJungleAttack(true);
          }
        }
        this.monsterHazards.splice(i, 1);
      }
    }

    // ==================== JUNGLE CAMPS AI & BESPOKE INTERACTIVE ANIMATION ====================
    for (const c of this.camps) {
      if (!c.alive) {
        c.mesh.visible = false;
        // Elemental Drake permanently retires once any team reaches 3 Drakes!
        if (c.type === 'drake' && this.game.drakeRetired) continue;
        if (!isClientFollower && c.respawnAt > 0 && now >= c.respawnAt) {
          c.alive = true;
          this._applyCampScaling(c, now);
          c.pos.set(c.homeX, 0, c.homeZ);
          c.aggroTarget = null;
          c.lastAttacker = null;
          c.lastDamagedAt = -99;
          c.resetting = false;
          c.wasAggro = false;
          c.lungeTimer = 0;
          c.attackAnimTimer = 0;
          c.mesh.rotation.y = c.homeYaw ?? 0;
          const campRespawnInView = !localP || Math.hypot(c.pos.x - localP.pos.x, c.pos.z - localP.pos.z) <= 80;
          const campRespawnOcc = !!(this.game.isPositionVisibleToLocalViewer && !this.game.isPositionVisibleToLocalViewer(c.pos.x, c.pos.z, c.pos.y ?? 0));
          c.mesh.visible = campRespawnInView && !campRespawnOcc;
          c.respawnAt = 0;
          if (c.type === 'drake') {
            soundEngine.playAnnouncer('drake_spawn');
            this.game.hud?.showAnnouncement('RỒNG NGUYÊN TỐ ĐÃ XUẤT HIỆN!', 'Hạ gục Rồng để tăng +2% mọi chỉ số (tối đa 3 Rồng)', null, null);
          } else if (c.type === 'baron') {
            soundEngine.playAnnouncer('baron_spawn');
            this.game.hud?.showAnnouncement('BARON NASHOR ĐÃ XUẤT HIỆN!', 'Hạ gục Baron để cường hóa lính trong 2 phút!', null, null);
          }
        }
        continue;
      }

      if (!isClientFollower) {
        c.isMoving = false;
        if (c.aggroTarget && !c.resetting) {
          const tgt = c.aggroTarget;
          const timeSinceHit = now - (c.lastDamagedAt ?? -99);
          const tgtDistHome = Math.hypot(tgt.pos.x - c.homeX, tgt.pos.z - c.homeZ);
          const selfDistHome = Math.hypot(c.pos.x - c.homeX, c.pos.z - c.homeZ);
          const tgtHidden =
            tgt.brushId &&
            (tgt.revealedUntil || 0) <= now &&
            (tgt.brushRevealedUntil || 0) <= now &&
            Math.hypot(tgt.pos.x - c.pos.x, tgt.pos.z - c.pos.z) > 6;

          if (
            !tgt.alive ||
            (tgt.reynaDismissUntil || 0) > now ||
            timeSinceHit >= 5.0 ||
            tgtDistHome > c.leashRadius ||
            selfDistHome > c.leashRadius + 1.5 ||
            tgtHidden
          ) {
            c.resetting = true;
            c.aggroTarget = null;
            c.lastAttacker = null;
          } else {
            const dx = tgt.pos.x - c.pos.x;
            const dz = tgt.pos.z - c.pos.z;
            const d = Math.hypot(dx, dz) || 1;
            c.mesh.rotation.y = Math.atan2(dx, dz);

            if (d <= c.attackRange) {
              if (now >= c.nextAttack) {
                c.nextAttack = now + c.attackCd;
                c.lungeTimer = 0.24;
                c.attackAnimTimer = 0.42;
                const vfx = this.game.abilities?.vfx;

                if (c.combatStyle === 'melee') {
                  const res = applyDamage(c, tgt, c.ad, 'physical', {});
                  this.game.onUnitDamaged(c, tgt, res.dealt, false, res.killed);
                  if (res.killed) this.game.handleChampionDeath(tgt, c);
                  // Red Buff deals clean melee damage without continuous frame-by-frame burn
                  if (vfx) {
                    vfx.spawnMeleeSlash(c.pos, c.mesh.rotation.y, c.elem, c.accentColor, c.attackRange * 0.95);
                  }
                  if (tgt.isLocalPlayer || (localP && Math.hypot(c.pos.x - localP.pos.x, c.pos.z - localP.pos.z) <= 14)) {
                    soundEngine.playJungleAttack(c.type === 'red' || c.type === 'blue' || c.type === 'baron' || c.type === 'drake');
                  }
                } else if (c.combatStyle === 'ranged') {
                  const isDrake = c.type === 'drake';
                  const orb = isDrake
                    ? (vfx?.createDragonFireball
                        ? vfx.createDragonFireball()
                        : vfx
                          ? vfx.createThrownOrb('fire', 0xf97316)
                          : new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), new THREE.MeshBasicMaterial({ color: 0xf97316 })))
                    : (vfx
                        ? vfx.createThrownOrb('poison', c.accentColor)
                        : new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8), new THREE.MeshBasicMaterial({ color: c.accentColor })));
                  const sy = isDrake ? 2.6 : 1.35;
                  orb.position.set(c.pos.x, sy, c.pos.z);
                  this.game.scene.add(orb);
                  this.monsterProjectiles.push({
                    owner: c,
                    target: tgt,
                    isDragonFireball: isDrake,
                    sx: c.pos.x, sy, sz: c.pos.z,
                    tx: tgt.pos.x, ty: tgt.pos.y + 1.0, tz: tgt.pos.z,
                    elapsed: 0,
                    duration: isDrake ? 0.42 : 0.45,
                    arcHeight: isDrake ? 1.1 : 1.85,
                    splashRad: isDrake ? 2.4 : 2.2,
                    hitRad: isDrake ? 4.2 : 3.2,
                    dmg: c.ad,
                    element: isDrake ? 'fire' : 'poison',
                    color: c.accentColor,
                    mesh: orb,
                  });
                } else {
                  const pat = c.attackPatternIdx % 3;
                  c.attackPatternIdx++;
                  if (d < 6.5) {
                    const res = applyDamage(c, tgt, c.ad * 1.1, 'physical', {});
                    this.game.onUnitDamaged(c, tgt, res.dealt, false, res.killed);
                    if (res.killed) this.game.handleChampionDeath(tgt, c);
                    if (vfx) vfx.spawnMeleeSlash(c.pos, c.mesh.rotation.y, 'shadow', 0xa855f7, 6.0);
                    if (tgt.isLocalPlayer || (localP && Math.hypot(c.pos.x - localP.pos.x, c.pos.z - localP.pos.z) <= 14)) {
                      soundEngine.playJungleAttack(c.type === 'red' || c.type === 'blue' || c.type === 'baron' || c.type === 'drake');
                    }
                  } else if (pat < 2) {
                    const orb = vfx?.createBaronLightningOrb
                      ? vfx.createBaronLightningOrb()
                      : vfx
                        ? vfx.createThrownOrb('electric', 0xa855f7)
                        : new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), new THREE.MeshBasicMaterial({ color: 0xa855f7 }));
                    orb.position.set(c.pos.x, 5.1, c.pos.z);
                    this.game.scene.add(orb);
                    this.monsterProjectiles.push({
                      owner: c,
                      target: tgt,
                      sx: c.pos.x, sy: 5.1, sz: c.pos.z,
                      tx: tgt.pos.x, ty: tgt.pos.y + 0.9, tz: tgt.pos.z,
                      elapsed: 0,
                      duration: 0.46,
                      arcHeight: 1.6,
                      splashRad: 3.4,
                      hitRad: 4.5,
                      dmg: c.ad,
                      element: 'electric',
                      color: 0xa855f7,
                      mesh: orb,
                    });
                  } else {
                    const ring = vfx
                      ? vfx.createLandingReticle(tgt.pos.x, tgt.pos.z, 3.8, 0xa855f7)
                      : new THREE.Mesh(new THREE.RingGeometry(3.2, 3.8, 24), new THREE.MeshBasicMaterial({ color: 0xa855f7, side: THREE.DoubleSide }));
                    ring.position.set(tgt.pos.x, 0.1, tgt.pos.z);
                    ring.rotation.x = -Math.PI / 2;
                    this.game.scene.add(ring);
                    this.monsterHazards.push({
                      owner: c,
                      x: tgt.pos.x,
                      z: tgt.pos.z,
                      radius: 3.8,
                      dmg: c.ad * 1.2,
                      delay: 0.65,
                      elapsed: 0,
                      ring,
                    });
                  }
                }
              }
            } else if (!c.rooted) {
              const step = Math.min(d - c.attackRange * 0.72, c.moveSpeed * dt);
              if (step > 0) {
                c.pos.x += (dx / d) * step;
                c.pos.z += (dz / d) * step;
                resolveCircleCollisions(c.pos, Math.min(1.15, c.radius * 0.7), this.game.abilities.walls);
                c.isMoving = true;
              }
            }
          }
          if (!c.rooted && isPointInsideWall(c.pos.x, c.pos.z, 0.5, this.game.abilities.walls)) {
            const rx = c.homeX - c.pos.x;
            const rz = c.homeZ - c.pos.z;
            const rd = Math.hypot(rx, rz) || 1;
            c.pos.x += (rx / rd) * Math.min(rd, 6.0 * dt);
            c.pos.z += (rz / rd) * Math.min(rd, 6.0 * dt);
          }
        }

        if (!c.aggroTarget) {
          const hx = c.homeX - c.pos.x;
          const hz = c.homeZ - c.pos.z;
          const dh = Math.hypot(hx, hz);
          if (c.resetting || dh > 0.5) {
            if (dh > 0.5) {
              c.mesh.rotation.y = Math.atan2(hx, hz);
              const backStep = Math.min(dh, 9.2 * dt);
              c.pos.x += (hx / dh) * backStep;
              c.pos.z += (hz / dh) * backStep;
              c.isMoving = true;
            }
            c.hp = Math.min(c.maxHp, c.hp + Math.max(120, c.maxHp * 0.18) * dt);
            if (dh <= 0.6 && c.hp >= c.maxHp - 1) {
              c.pos.set(c.homeX, 0, c.homeZ);
              c.mesh.rotation.y = c.homeYaw ?? 0;
              c.hp = c.maxHp;
              c.resetting = false;
            }
          } else {
            c.mesh.rotation.y = c.homeYaw ?? 0;
          }
        }
      } else if (typeof c._netX === 'number' && typeof c._netZ === 'number') {
        const dx = c._netX - c.pos.x;
        const dz = c._netZ - c.pos.z;
        const dist = Math.hypot(dx, dz);
        c.isMoving = dist > 0.05;
        if (dist > 0.005) {
          const a = 1 - Math.exp(-14 * dt);
          c.pos.x += dx * a;
          c.pos.z += dz * a;
          if (c.mesh && dist > 0.05) c.mesh.rotation.y = Math.atan2(dx, dz);
        }
      }

      const campInView = !localP || Math.hypot(c.pos.x - localP.pos.x, c.pos.z - localP.pos.z) <= 80;
      const campOccluded = !!(this.game.isPositionVisibleToLocalViewer && !this.game.isPositionVisibleToLocalViewer(c.pos.x, c.pos.z, c.pos.y ?? 0));
      c.mesh.visible = campInView && !campOccluded;
      if (c.mesh.visible) this._animateMonster(c, dt, now);
    }

    for (const dm of this.dummies) {
      let dmInDuel = !!this.game.abilities?.isUnitInIsoDuel?.(dm);
      if (!dm.alive) {
        if (dmInDuel) {
          this.game.abilities?.endIsoDuel?.('kill');
          dmInDuel = false;
        }
        dm.alive = true;
        dm.hp = dm.maxHp;
        dm.knockup = null;
        dm.velY = 0;
      } else if (!dmInDuel && now - (dm.lastCombatTime || 0) > 4.0) {
        dm.hp = dm.maxHp;
      }
      if (Array.isArray(dm.buffs) && dm.buffs.length) {
        dm.buffs = dm.buffs.filter((b) => b.until > now);
      }
      if (dm.knockup) {
        const ku = dm.knockup;
        if (ku.remainingDist > 0) {
          const step = Math.min(ku.remainingDist, ku.speed * dt);
          const prevX = dm.pos.x;
          const prevZ = dm.pos.z;
          const probe = { x: prevX + ku.dirX * step, y: 0, z: prevZ + ku.dirZ * step };
          resolveSweptWallCollisions(prevX, prevZ, probe, dm.radius || 0.75, this.game.abilities?.walls);
          dm.pos.x = probe.x;
          dm.pos.z = probe.z;
          ku.remainingDist -= step;
        }
        if (ku.maxUntil && now >= ku.maxUntil) {
          dm.knockup = null;
          this.game.abilities?._onKnockupLanded?.(dm, ku);
        }
      }
      const dmFloorY = dmInDuel ? ISO_ARENA_Y : getGroundHeight(dm.pos.x, dm.pos.z);
      if (dm.pos.y > dmFloorY + 0.02 || (dm.velY || 0) > 0) {
        dm.velY = (dm.velY || 0) - 21 * dt;
        dm.pos.y += dm.velY * dt;
        if (dm.pos.y <= dmFloorY) {
          dm.pos.y = dmFloorY;
          dm.velY = 0;
          resolveCircleCollisions(dm.pos, dm.radius || 0.75, this.game.abilities?.walls);
          if (dm.knockup) {
            const ku = dm.knockup;
            dm.knockup = null;
            this.game.abilities?._onKnockupLanded?.(dm, ku);
          }
        }
      } else {
        dm.pos.y = dmFloorY;
        dm.velY = 0;
        if (dm.knockup && now >= (dm.knockup.startedAt || 0) + 0.08) {
          const ku = dm.knockup;
          dm.knockup = null;
          this.game.abilities?._onKnockupLanded?.(dm, ku);
        }
      }
      const dmVisible = !this.game.isPositionVisibleToLocalViewer || this.game.isPositionVisibleToLocalViewer(dm.pos.x, dm.pos.z, dm.pos.y ?? 0);
      if (dm.glowOutline) {
        const isGlowing = dmVisible && ((dm.glowingUntil || 0) > now || (dm.revealedUntil || 0) > now || (dm.sovaGlowUntil || 0) > now);
        dm.glowOutline.visible = isGlowing;
        if (isGlowing) this.game.abilities?.vfx?.updateTargetGlowOutline?.(dm.glowOutline, now);
      }
      if (dm.mesh) {
        animateChampionMesh(dm.mesh, dt, {
          alive: true,
          visible: dmVisible,
          inAir: dm.pos.y > dmFloorY + 0.08,
          velY: dm.velY || 0,
          ccFlags: {
            blind: (dm.blindUntil || 0) > now,
            nearsight: (dm.nearsightUntil || 0) > now,
            fragile: (dm.fragileUntil || 0) > now,
            stun: (dm.stunUntil || 0) > now || (dm.concussUntil || 0) > now,
            root: (dm.rootUntil || 0) > now,
            slow: Array.isArray(dm.buffs) && dm.buffs.some((b) => (b.slow || 0) > 0 && b.until > now),
            hinder: Array.isArray(dm.buffs) && dm.buffs.some((b) => b.hinder && b.until > now),
          },
        });
      }
    }

    for (let i = this.wards.length - 1; i >= 0; i--) {
      const w = this.wards[i];
      if (w.until <= now) {
        this._cleanupWard(w);
        this.wards.splice(i, 1);
      } else {
        if (w.mesh) {
          const wardInView = !localP || Math.hypot(w.x - localP.pos.x, w.z - localP.pos.z) <= 80;
          const wardOccluded = !!(this.game.isPositionVisibleToLocalViewer && !this.game.isPositionVisibleToLocalViewer(w.x, w.z, w.mesh.position?.y ?? 0));
          w.mesh.visible = wardInView && !wardOccluded;
        }
        w.mixer?.update(dt);
        if (w.teamGem) w.teamGem.rotation.y += dt * 1.8;
      }
    }

    const isVisFn = this.game.isPositionVisibleToLocalViewer
      ? (x, z, y = 0) => this.game.isPositionVisibleToLocalViewer(x, z, y)
      : null;
    if (isVisFn) {
      for (let i = 0; i < this.turretFireballs.length; i++) {
        const fb = this.turretFireballs[i];
        if (fb?.mesh) fb.mesh.visible = isVisFn(fb.pos.x, fb.pos.z, fb.pos.y ?? 0);
      }
      for (let i = 0; i < this.minionProjectiles.length; i++) {
        const mp = this.minionProjectiles[i];
        if (mp?.mesh) mp.mesh.visible = isVisFn(mp.pos.x, mp.pos.z, mp.pos.y ?? 0);
      }
      for (let i = 0; i < this.monsterProjectiles.length; i++) {
        const mp = this.monsterProjectiles[i];
        if (mp?.mesh) mp.mesh.visible = isVisFn(mp.mesh.position.x, mp.mesh.position.z, mp.mesh.position.y ?? 0);
      }
      for (let i = 0; i < this.monsterHazards.length; i++) {
        const hz = this.monsterHazards[i];
        if (hz?.ring) hz.ring.visible = isVisFn(hz.x, hz.z, 0);
      }
    }
  }
}
