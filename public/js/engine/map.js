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
export const raycastMapWalls = raycastNavWalls;

const riftGltfLoader = new GLTFLoader();
let riftPromiseCache = null;
const RIFT_CACHE_NAME = 'lov-map-cache-v3';
const RIFT_GLB_URL = './assets/models/summoners_rift.glb?v=3';
const _foliageTexCache = {};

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

  _foliageTexCache.grass = grassTex;
  _foliageTexCache.bark = barkTex;
  _foliageTexCache.canopy = canopyTex;
  _foliageTexCache.river = riverTex;
  _foliageTexCache.obsidian = obsidianTex;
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

function loadRiftGLB(onProgress) {
  if (riftPromiseCache) return riftPromiseCache;
  riftPromiseCache = fetchRiftBufferCached(onProgress)
    .then(
      (buf) =>
        new Promise((resolve, reject) => {
          riftGltfLoader.parse(buf, './assets/models/', resolve, reject);
        })
    )
    .catch((err) => {
      riftPromiseCache = null;
      throw err;
    });
  return riftPromiseCache;
}

// Background preload called immediately on Home/Lobby so entering a match is instant!
export function preloadRiftGLB(onProgress = null) {
  return loadRiftGLB(onProgress).catch(() => null);
}

export const LANE_WAYPOINTS = {
  top: [
    { x: -96, z: 88 }, { x: -105, z: 40 }, { x: -105, z: -35 },
    { x: -100, z: -96 }, { x: -35, z: -103 }, { x: 40, z: -101 }, { x: 92, z: -92 },
  ],
  mid: [
    { x: -86, z: 86 }, { x: -48, z: 48 }, { x: 0, z: 0 },
    { x: 48, z: -48 }, { x: 86, z: -86 },
  ],
  bot: [
    { x: -88, z: 96 }, { x: -35, z: 103 }, { x: 38, z: 103 },
    { x: 100, z: 96 }, { x: 105, z: 38 }, { x: 105, z: -40 }, { x: 92, z: -92 },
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
  { id: 'blue_gromp', name: 'Cóc Thành Tinh', type: 'gromp', x: -87, z: -21, homeYaw: 0.87, leashRadius: 15, hp: 1400, ad: 42, armor: 18, gold: 80, xp: 140, respawn: 85 },
  { id: 'blue_wolves', name: 'Bầy Sói Hắc Ám', type: 'wolf', x: -63, z: 24, homeYaw: 2.35, leashRadius: 15, hp: 1150, ad: 38, armor: 15, gold: 75, xp: 130, respawn: 85 },
  { id: 'blue_raptors', name: 'Chim Biến Dị', type: 'raptor', x: -7, z: 33, homeYaw: 0.04, leashRadius: 14, hp: 1100, ad: 38, armor: 15, gold: 75, xp: 130, respawn: 85 },
  { id: 'blue_red', name: 'Bùa Đỏ (Xanh)', type: 'red', x: 6, z: 54, homeYaw: -0.05, leashRadius: 15, hp: 1900, ad: 58, armor: 22, gold: 100, xp: 180, respawn: 110, buff: 'red' },
  { id: 'blue_krugs', name: 'Người Đá Cổ Đại', type: 'krug', x: 21, z: 83, homeYaw: -3.01, leashRadius: 15, hp: 1300, ad: 40, armor: 24, gold: 85, xp: 135, respawn: 85 },

  { id: 'red_blue', name: 'Bùa Xanh (Đỏ)', type: 'blue', x: 66, z: 8, homeYaw: 0.49, leashRadius: 15, hp: 1850, ad: 52, armor: 22, gold: 100, xp: 180, respawn: 110, buff: 'blue' },
  { id: 'red_gromp', name: 'Cóc Thành Tinh', type: 'gromp', x: 87, z: 21, homeYaw: -1.90, leashRadius: 15, hp: 1400, ad: 42, armor: 18, gold: 80, xp: 140, respawn: 85 },
  { id: 'red_wolves', name: 'Bầy Sói Hắc Ám', type: 'wolf', x: 63, z: -24, homeYaw: -0.78, leashRadius: 15, hp: 1150, ad: 38, armor: 15, gold: 75, xp: 130, respawn: 85 },
  { id: 'red_raptors', name: 'Chim Biến Dị', type: 'raptor', x: 6, z: -34, homeYaw: 2.85, leashRadius: 14, hp: 1100, ad: 38, armor: 15, gold: 75, xp: 130, respawn: 85 },
  { id: 'red_red', name: 'Bùa Đỏ (Đỏ)', type: 'red', x: -7, z: -56, homeYaw: 2.95, leashRadius: 15, hp: 1900, ad: 58, armor: 22, gold: 100, xp: 180, respawn: 110, buff: 'red' },
  { id: 'red_krugs', name: 'Người Đá Cổ Đại', type: 'krug', x: -21, z: -85, homeYaw: -0.17, leashRadius: 15, hp: 1300, ad: 40, armor: 24, gold: 85, xp: 135, respawn: 85 },

  { id: 'drake', name: 'Rồng Nguyên Tố', type: 'drake', x: 43, z: 53, homeYaw: -2.36, leashRadius: 17, hp: 4800, ad: 95, armor: 35, gold: 200, xp: 320, respawn: 180, buff: 'drake' },
  { id: 'baron', name: 'Baron Nashor', type: 'baron', x: -43, z: -53, homeYaw: 0.79, leashRadius: 20, hp: 9200, ad: 145, armor: 55, gold: 350, xp: 520, respawn: 300, buff: 'baron' },
];

// Exact 22 League of Legends Summoner's Rift Turret Pedestals (verified pixel-accurate on Rift GLB)
export const TURRET_DEFS = [
  { id: 'b_top_1', team: 'blue', lane: 'top', tier: 1, x: -109, z: -55, hp: 2500, req: null },
  { id: 'b_top_2', team: 'blue', lane: 'top', tier: 2, x: -100, z: 12, hp: 2500, req: 'b_top_1' },
  { id: 'b_top_3', team: 'blue', lane: 'top', tier: 3, x: -106, z: 44, hp: 2500, req: 'b_top_2' },
  { id: 'b_mid_1', team: 'blue', lane: 'mid', tier: 1, x: -27, z: 15, hp: 2500, req: null },
  { id: 'b_mid_2', team: 'blue', lane: 'mid', tier: 2, x: -41, z: 41, hp: 2500, req: 'b_mid_1' },
  { id: 'b_mid_3', team: 'blue', lane: 'mid', tier: 3, x: -62, z: 60, hp: 2500, req: 'b_mid_2' },
  { id: 'b_bot_1', team: 'blue', lane: 'bot', tier: 1, x: 50, z: 109, hp: 2500, req: null },
  { id: 'b_bot_2', team: 'blue', lane: 'bot', tier: 2, x: -7, z: 106, hp: 2500, req: 'b_bot_1' },
  { id: 'b_bot_3', team: 'blue', lane: 'bot', tier: 3, x: -46, z: 104, hp: 2500, req: 'b_bot_2' },
  { id: 'b_nex_1', team: 'blue', lane: 'nexus', tier: 4, x: -96, z: 75, hp: 2500, reqAllOuterTurrets: 'blue' },
  { id: 'b_nex_2', team: 'blue', lane: 'nexus', tier: 4, x: -76, z: 96, hp: 2500, reqAllOuterTurrets: 'blue' },

  { id: 'r_top_1', team: 'red', lane: 'top', tier: 1, x: -52, z: -109, hp: 2500, req: null },
  { id: 'r_top_2', team: 'red', lane: 'top', tier: 2, x: 8, z: -106, hp: 2500, req: 'r_top_1' },
  { id: 'r_top_3', team: 'red', lane: 'top', tier: 3, x: 46, z: -103, hp: 2500, req: 'r_top_2' },
  { id: 'r_mid_1', team: 'red', lane: 'mid', tier: 1, x: 27, z: -16, hp: 2500, req: null },
  { id: 'r_mid_2', team: 'red', lane: 'mid', tier: 2, x: 41, z: -42, hp: 2500, req: 'r_mid_1' },
  { id: 'r_mid_3', team: 'red', lane: 'mid', tier: 3, x: 61, z: -61, hp: 2500, req: 'r_mid_2' },
  { id: 'r_bot_1', team: 'red', lane: 'bot', tier: 1, x: 108, z: 54, hp: 2500, req: null },
  { id: 'r_bot_2', team: 'red', lane: 'bot', tier: 2, x: 100, z: -12, hp: 2500, req: 'r_bot_1' },
  { id: 'r_bot_3', team: 'red', lane: 'bot', tier: 3, x: 106, z: -45, hp: 2500, req: 'r_bot_2' },
  { id: 'r_nex_1', team: 'red', lane: 'nexus', tier: 4, x: 75, z: -95, hp: 2500, reqAllOuterTurrets: 'red' },
  { id: 'r_nex_2', team: 'red', lane: 'nexus', tier: 4, x: 95, z: -75, hp: 2500, reqAllOuterTurrets: 'red' },
];

export const INHIB_DEFS = [
  { id: 'b_in_top', team: 'blue', lane: 'top', x: -106, z: 62, req: 'b_top_3' },
  { id: 'b_in_mid', team: 'blue', lane: 'mid', x: -72, z: 72, req: 'b_mid_3' },
  { id: 'b_in_bot', team: 'blue', lane: 'bot', x: -62, z: 106, req: 'b_bot_3' },
  { id: 'r_in_top', team: 'red', lane: 'top', x: 64, z: -106, req: 'r_top_3' },
  { id: 'r_in_mid', team: 'red', lane: 'mid', x: 72, z: -72, req: 'r_mid_3' },
  { id: 'r_in_bot', team: 'red', lane: 'bot', x: 106, z: -62, req: 'r_bot_3' },
];

export const NEXUS_DEFS = [
  { id: 'blue_nexus', team: 'blue', x: -92, z: 92, hp: 5500 },
  { id: 'red_nexus', team: 'red', x: 92, z: -92, hp: 5500 },
];

export const FOUNTAIN_POS = {
  blue: { x: -112.0, z: 112.0 },
  red: { x: 112.0, z: -112.0 },
};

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
  if (x < -104 && z > 104) {
    const s = (-x + z) * 0.5;
    return Math.max(0, Math.min(1, (s - 106.0) / 4.8)) * 1.95;
  }
  if (x > 104 && z < -104) {
    const s = (x - z) * 0.5;
    return Math.max(0, Math.min(1, (s - 106.0) / 4.8)) * 1.82;
  }
  return 0;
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
    if (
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
  const mapBound = 117.6 - radius;
  pos.x = Math.max(-mapBound, Math.min(mapBound, pos.x));
  pos.z = Math.max(-mapBound, Math.min(mapBound, pos.z));

  const py = pos.y || 0;
  if (py < 3.2) {
    resolveNavGridCollision(pos, radius);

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
    const wallH = dw.height ?? 5.0;
    if (py >= wallH) continue;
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
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  const toPx = (v) => ((v + MAP_HALF) / (MAP_HALF * 2)) * size;
  const toSc = (v) => (v / (MAP_HALF * 2)) * size;

  ctx.fillStyle = '#244128';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 480; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(28,58,34,0.36)' : 'rgba(56,88,43,0.28)';
    ctx.beginPath();
    ctx.arc(Math.random() * size, Math.random() * size, 12 + Math.random() * 28, 0, Math.PI * 2);
    ctx.fill();
  }

  // Diagonal River (Top-Left Baron -> Bottom-Right Dragon in true North-up coords!)
  ctx.strokeStyle = '#185772';
  ctx.lineWidth = toSc(24);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(toPx(-115), toPx(-115));
  ctx.lineTo(toPx(115), toPx(115));
  ctx.stroke();

  ctx.strokeStyle = '#257c9e';
  ctx.lineWidth = toSc(14);
  ctx.beginPath();
  ctx.moveTo(toPx(-115), toPx(-115));
  ctx.lineTo(toPx(115), toPx(115));
  ctx.stroke();

  // Lanes (Blue bottom-left (-102,+102) -> Red top-right (+102,-102))
  ctx.strokeStyle = '#625843';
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
  return { groundTex: tex, minimapBase: mini };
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

  // 3. Dark-fantasy stone border cliffs around |x|, |z| >= 117.8
  const borderCliffGeos = [];
  for (const [bx, bz, bw, bd] of [
    [0, -121.0, 248.4, 6.4],
    [0, 121.0, 248.4, 6.4],
    [-121.0, 0, 6.4, 235.6],
    [121.0, 0, 6.4, 235.6],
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

  // Sculpted jagged border cliff crags tucked cleanly outside walkable perimeter (|x|, |z| >= 120.2, scale <= 0.85)
  const cragCoords = [];
  for (let d = -114; d <= 114; d += 8) {
    cragCoords.push([d, -120.2], [d, 120.2], [-120.2, d], [120.2, d]);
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

  // Upgrade minimap canvas in-place once real Summoner's Rift top-down render loads
  const miniImg = new Image();
  miniImg.onload = () => {
    const mctx = minimapBase.getContext('2d');
    if (mctx) {
      mctx.clearRect(0, 0, minimapBase.width, minimapBase.height);
      mctx.drawImage(miniImg, 0, 0, minimapBase.width, minimapBase.height);
    }
  };
  miniImg.src = './assets/models/summoners_rift_minimap.jpg';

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

  // Animated Flowing Dark-Fantasy Obsidian-Teal River Water Ribbon + Arcane Mist Glow
  const riverMat = new THREE.MeshStandardMaterial({
    map: fTex.river,
    color: 0x6ea8ad,
    emissive: 0x092428,
    emissiveIntensity: 0.35,
    roughness: 0.18,
    metalness: 0.42,
    transparent: true,
    opacity: 0.84,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const riverRibbon = new THREE.Mesh(new THREE.PlaneGeometry(310, 18), riverMat);
  riverRibbon.rotation.x = -Math.PI / 2;
  riverRibbon.rotation.z = -Math.PI / 4;
  riverRibbon.position.set(0, 0.02, 0);
  scene.add(riverRibbon);

  const riverMistMat = new THREE.MeshBasicMaterial({
    color: 0x2dd4bf,
    transparent: true,
    opacity: 0.08,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const riverMist = new THREE.Mesh(new THREE.PlaneGeometry(300, 11), riverMistMat);
  riverMist.rotation.x = -Math.PI / 2;
  riverMist.rotation.z = -Math.PI / 4;
  riverMist.position.set(0, 0.04, 0);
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

  // Load real completed Summoner's Rift 3D GLB and swap out fallback procedural terrain
  const loadingPill = document.getElementById('map-loading-pill');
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
      const riftRoot = gltf.scene.clone();
      const aniso = graphicsQuality === 'high' ? 8 : 4;
      riftRoot.traverse((child) => {
        child.matrixAutoUpdate = false;
        child.updateMatrix();
        if (!child.isMesh) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          if (!mat) continue;
          mat.transparent = false;
          mat.depthWrite = true;
          if (mat.alphaMap || mat.alphaTest > 0) {
            mat.alphaTest = 0.5;
          }
          mat.fog = true;
          mat.side = THREE.DoubleSide;
          if (mat.color) mat.color.setRGB(0.64, 0.69, 0.67);
          if ('roughness' in mat) mat.roughness = Math.max(mat.roughness ?? 0.7, 0.82);
          if (mat.map) {
            mat.map.anisotropy = aniso;
            mat.map.needsUpdate = true;
          }
          mat.needsUpdate = true;
        }
        child.receiveShadow = graphicsQuality !== 'low';
      });
      riftRoot.matrixAutoUpdate = false;
      riftRoot.updateMatrix();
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

  // 2. Restored Grand Ancient Fountain Sanctuaries ("Bệ Đá Cổ") at BOTH Blue & Red Bases!
  // Solid sculpted stone dais + 5-step grand staircase + 6 rune pillars + towering Ancient Obelisk & healing pool
  const fountainAnimRefs = [];
  const freezeStatic = (obj) => {
    obj.matrixAutoUpdate = false;
    obj.updateMatrix();
  };
  for (const [team, pos] of Object.entries(FOUNTAIN_POS)) {
    const isBlue = team === 'blue';
    const accentHex = isBlue ? 0x0ac8b9 : 0xe84057;
    const glowHex = isBlue ? 0x38bdf8 : 0xfb7185;
    const stoneDark = new THREE.MeshStandardMaterial({ color: isBlue ? 0x26354a : 0x3b2430, roughness: 0.72, metalness: 0.18 });
    const stoneLight = new THREE.MeshStandardMaterial({ color: isBlue ? 0x3c526e : 0x573444, roughness: 0.65, metalness: 0.22 });
    const goldTrim = new THREE.MeshStandardMaterial({ color: isBlue ? 0xd4af37 : 0xc98a2c, roughness: 0.32, metalness: 0.78 });
    const runeGlowMat = new THREE.MeshStandardMaterial({ color: glowHex, emissive: accentHex, emissiveIntensity: 1.4, roughness: 0.2 });

    const deckY = getGroundHeight(pos.x, pos.z);
    const fGrp = new THREE.Group();
    fGrp.position.set(pos.x, 0, pos.z);
    // Face diagonally inward toward own Nexus & Mid Lane!
    fGrp.rotation.y = Math.atan2(-pos.x, -pos.z);

    // Deep solid octagonal foundation sealing any terrain gap underneath (y = -6.5 -> deckY)
    const baseH = deckY + 6.5;
    const foundation = new THREE.Mesh(new THREE.CylinderGeometry(8.6, 10.2, baseH, 8), stoneDark);
    foundation.position.y = deckY - baseH * 0.5;
    foundation.receiveShadow = true;
    freezeStatic(foundation);
    fGrp.add(foundation);

    // Sculpted upper stone deck slab + golden bevel rim
    const deckSlab = new THREE.Mesh(new THREE.CylinderGeometry(7.8, 8.4, 0.36, 16), stoneLight);
    deckSlab.position.y = deckY - 0.12;
    deckSlab.receiveShadow = true;
    freezeStatic(deckSlab);
    fGrp.add(deckSlab);

    const rimTorus = new THREE.Mesh(new THREE.TorusGeometry(7.9, 0.24, 8, 32), goldTrim);
    rimTorus.rotation.x = Math.PI / 2;
    rimTorus.position.y = deckY + 0.05;
    freezeStatic(rimTorus);
    fGrp.add(rimTorus);

    // Wide 5-step Ancient Stone Staircase descending smoothly from deckY -> 0 toward the Nexus (+Z local)
    for (let s = 0; s < 5; s++) {
      const frac = (s + 1) / 5;
      const stepH = Math.max(0.18, deckY * (1 - frac * 0.85));
      const step = new THREE.Mesh(new THREE.BoxGeometry(7.6 + s * 0.6, stepH, 1.35), s % 2 === 0 ? stoneLight : stoneDark);
      step.position.set(0, stepH * 0.5, 7.2 + s * 1.15);
      step.receiveShadow = true;
      freezeStatic(step);
      fGrp.add(step);
    }

    // Glowing Ancient Healing Pool & Rotating Rune Sigil on top of the Bệ Đá Cổ
    const healPool = new THREE.Mesh(
      new THREE.CircleGeometry(5.6, 32),
      new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.34, depthWrite: false })
    );
    healPool.rotation.x = -Math.PI / 2;
    healPool.position.y = deckY + 0.08;
    freezeStatic(healPool);
    fGrp.add(healPool);

    const innerRuneRing = new THREE.Mesh(
      new THREE.RingGeometry(4.4, 5.1, 24),
      new THREE.MeshBasicMaterial({ color: glowHex, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false })
    );
    innerRuneRing.rotation.x = -Math.PI / 2;
    innerRuneRing.position.y = deckY + 0.11;
    fGrp.add(innerRuneRing);

    // 6 Carved Sanctuary Columns with glowing rune braziers around the rear arc of the Fountain
    for (let i = 0; i < 6; i++) {
      const ang = Math.PI * 0.62 + (i / 5) * Math.PI * 0.76; // rear semicircle behind spawn
      const px = Math.sin(ang) * 7.4;
      const pz = Math.cos(ang) * 7.4;
      const colH = i === 2 || i === 3 ? 6.2 : 4.8;
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.72, colH, 8), stoneLight);
      pillar.position.set(px, deckY + colH * 0.5, pz);
      pillar.castShadow = graphicsQuality !== 'low';
      pillar.receiveShadow = true;
      freezeStatic(pillar);
      fGrp.add(pillar);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.58, 0.45, 8), goldTrim);
      cap.position.set(px, deckY + colH + 0.2, pz);
      freezeStatic(cap);
      fGrp.add(cap);

      const brazier = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), runeGlowMat);
      brazier.position.set(px, deckY + colH + 0.78, pz);
      freezeStatic(brazier);
      fGrp.add(brazier);
    }

    // Towering Ancient Fountain Obelisk ("Trụ Bệ Đá Cổ") guarding the back center of the platform
    const obX = 0;
    const obZ = -6.2;
    const obBase = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.7, 2.2, 8), stoneDark);
    obBase.position.set(obX, deckY + 1.1, obZ);
    obBase.castShadow = graphicsQuality !== 'low';
    freezeStatic(obBase);
    fGrp.add(obBase);

    const obSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.85, 6.8, 8), stoneLight);
    obSpire.position.set(obX, deckY + 5.2, obZ);
    obSpire.castShadow = graphicsQuality !== 'low';
    freezeStatic(obSpire);
    fGrp.add(obSpire);

    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.4, 1.8), goldTrim);
      wing.position.set(obX + side * 1.65, deckY + 6.4, obZ);
      wing.rotation.z = side * -0.22;
      freezeStatic(wing);
      fGrp.add(wing);
    }

    const obCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.35, 0), runeGlowMat);
    obCrystal.position.set(obX, deckY + 10.2, obZ);
    fGrp.add(obCrystal);

    const obHalo = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.14, 8, 28), goldTrim);
    obHalo.position.set(obX, deckY + 10.2, obZ);
    obHalo.rotation.x = Math.PI * 0.35;
    fGrp.add(obHalo);

    const fLight = new THREE.PointLight(glowHex, 4.8, 28);
    fLight.position.set(0, deckY + 8.5, -2.5);
    fGrp.add(fLight);

    scene.add(fGrp);
    fountainAnimRefs.push({ innerRuneRing, obCrystal, obHalo, baseY: deckY + 10.2 });
  }

  // 3. Dark-Fantasy Stone Map Boundary Pillars & 10m Invisible Perimeter Walls (prevents flying/walking off map)
  const borderStoneMat = new THREE.MeshStandardMaterial({ map: fTex.obsidian, color: 0x809098, roughness: 0.86, metalness: 0.14 });
  const borderCapMat = new THREE.MeshStandardMaterial({ color: 0x3b4c5e, roughness: 0.65, metalness: 0.25 });
  const invisWallMat = new THREE.MeshBasicMaterial({ visible: false });
  const bBound = 118.2;
  for (const [wx, wz, ww, wd] of [
    [0, -bBound, bBound * 2, 1.2],
    [0, bBound, bBound * 2, 1.2],
    [-bBound, 0, 1.2, bBound * 2],
    [bBound, 0, 1.2, bBound * 2],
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

  // Floating Iso 1v1 Arena high above the map (Y = 85) — hidden unless an Iso Ultimate duel is active
  const isoArena = new THREE.Group();
  isoArena.position.set(0, 85, 0);
  isoArena.visible = false;
  const arenaFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(18, 18, 0.8, 32),
    new THREE.MeshBasicMaterial({ color: 0x2e1065 })
  );
  isoArena.add(arenaFloor);
  const arenaRing = new THREE.Mesh(
    new THREE.RingGeometry(16.5, 18.2, 48),
    new THREE.MeshBasicMaterial({ color: 0xc084fc, side: THREE.DoubleSide })
  );
  arenaRing.rotation.x = -Math.PI / 2;
  arenaRing.position.y = 0.45;
  isoArena.add(arenaRing);
  const arenaWalls = new THREE.Mesh(
    new THREE.CylinderGeometry(18.2, 18.2, 12, 32, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x7c3aed, transparent: true, opacity: 0.25, side: THREE.DoubleSide })
  );
  arenaWalls.position.y = 6;
  isoArena.add(arenaWalls);
  scene.add(isoArena);

  return { minimapBase, grassMeshes, fountainAnimRefs, isoArena, riverMat, riverMistMat, riverTex: fTex.river, drakeRune, baronRune, buffRunes, sun, cloudsGroup, skyDome, sunDisc, spores, brushFireflies, brazierAnim };
}

export function updateMapVisuals(mapRefs, time, localPlayer) {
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
  if (mapRefs.riverMat) {
    mapRefs.riverMat.opacity = 0.78 + Math.sin(time * 1.4) * 0.06;
  }
  if (mapRefs.riverMistMat) {
    mapRefs.riverMistMat.opacity = 0.06 + Math.sin(time * 1.8) * 0.03;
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
  for (const f of mapRefs.fountainAnimRefs || []) {
    f.innerRuneRing.rotation.z = time * 0.38;
    f.obCrystal.rotation.y = time * 1.1;
    f.obCrystal.position.y = f.baseY + Math.sin(time * 2.2) * 0.32;
    f.obHalo.rotation.z = -time * 0.85;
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
