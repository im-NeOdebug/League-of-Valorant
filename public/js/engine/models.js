import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { WEAPONS } from '../config/weapons.js';

export const GLB_AVAILABLE_AGENTS = new Set([
  'astra', 'breach', 'brimstone', 'chamber', 'clove', 'cypher', 'deadlock', 'fade', 'gekko',
  'harbor', 'iso', 'jett', 'kayo', 'killjoy', 'miks', 'neon', 'omen', 'phoenix', 'raze', 'reyna',
  'sage', 'skye', 'sova', 'tejo', 'veto', 'viper', 'waylay', 'yoru',
  'freddy', 'steve', 'mario', 'kirby',
]);

// Agents whose source GLBs face -Z instead of +Z
const FLIP_Y_AGENTS = new Set(['astra', 'brimstone', 'clove', 'tejo', 'waylay']);
const ROTATE_Y_BY_AGENT = { miks: -Math.PI / 2 };

const TARGET_HEIGHT_BY_AGENT = {
  kirby: 1.82,
  mario: 1.78,
  steve: 2.02,
  freddy: 2.12,
  miks: 2.05,
  veto_ult: 2.24,
};

const gltfLoader = new GLTFLoader();
const glbPromiseCache = new Map();
const weaponGlbCache = new Map();
const specialGlbCache = new Map();
const specialPropProtoCache = new Map();
const _agentHandsTexCache = new Map();
let steveTexCache = null;
let weaponTexCache = null;
let contactShadowTex = null;

const _qChar = new THREE.Quaternion();
const _qLocal = new THREE.Quaternion();
const _eChar = new THREE.Euler(0, 0, 0, 'YXZ');
const _vTmp = new THREE.Vector3();
const _qWorld = new THREE.Quaternion();
const _qDesired = new THREE.Quaternion();
const _mRot = new THREE.Matrix4();

const MODEL_ASSET_VER = 'v=12';
const MODEL_CACHE_NAME = 'lov-models-cache-v1';

async function fetchGlbBufferCached(url) {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MODEL_CACHE_NAME);
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        const buf = await cached.arrayBuffer();
        if (buf && buf.byteLength > 256) return buf;
      }
    } catch {}
  }
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${url}`);
  const buf = await resp.arrayBuffer();
  if (typeof caches !== 'undefined' && buf && buf.byteLength > 256) {
    try {
      const cache = await caches.open(MODEL_CACHE_NAME);
      await cache.put(
        url,
        new Response(buf.slice(0), {
          headers: { 'Content-Type': 'model/gltf-binary', 'Content-Length': String(buf.byteLength) },
        })
      );
    } catch {}
  }
  return buf;
}

function loadCachedGLTF(url) {
  return fetchGlbBufferCached(url).then(
    (buf) =>
      new Promise((resolve, reject) => {
        gltfLoader.parse(buf, './assets/models/', resolve, reject);
      })
  );
}

function loadAgentGLTF(agentId) {
  if (glbPromiseCache.has(agentId)) return glbPromiseCache.get(agentId);
  const url = `./assets/models/${agentId}.glb?${MODEL_ASSET_VER}`;
  const p = loadCachedGLTF(url).catch((err) => {
    glbPromiseCache.delete(agentId);
    throw err;
  });
  glbPromiseCache.set(agentId, p);
  return p;
}

function loadWeaponGLTF(gunId) {
  if (weaponGlbCache.has(gunId)) return weaponGlbCache.get(gunId);
  const url = `./assets/models/gun_${gunId}.glb?${MODEL_ASSET_VER}`;
  const p = loadCachedGLTF(url).catch((err) => {
    weaponGlbCache.delete(gunId);
    throw err;
  });
  weaponGlbCache.set(gunId, p);
  return p;
}

function loadSpecialGLTF(fileName) {
  if (specialGlbCache.has(fileName)) return specialGlbCache.get(fileName);
  const url = `./assets/models/${fileName}?${MODEL_ASSET_VER}`;
  const p = loadCachedGLTF(url).catch((err) => {
    specialGlbCache.delete(fileName);
    throw err;
  });
  specialGlbCache.set(fileName, p);
  return p;
}

export function preloadAgentGLB(agentId) {
  if (!GLB_AVAILABLE_AGENTS.has(agentId)) return Promise.resolve(null);
  return loadAgentGLTF(agentId).catch(() => null);
}

function getCachedSpecialProp(cacheKey, fileName, buildProto) {
  if (specialPropProtoCache.has(cacheKey)) {
    return Promise.resolve(SkeletonUtils.clone(specialPropProtoCache.get(cacheKey)));
  }
  return loadSpecialGLTF(fileName).then((gltf) => {
    if (!specialPropProtoCache.has(cacheKey)) {
      specialPropProtoCache.set(cacheKey, buildProto(gltf));
    }
    return SkeletonUtils.clone(specialPropProtoCache.get(cacheKey));
  });
}

function attachCachedSpecialProp(targetGroup, cacheKey, fileName, buildProto, onAttach) {
  if (specialPropProtoCache.has(cacheKey)) {
    const inst = SkeletonUtils.clone(specialPropProtoCache.get(cacheKey));
    targetGroup.add(inst);
    if (onAttach) onAttach(inst);
    return;
  }
  getCachedSpecialProp(cacheKey, fileName, buildProto)
    .then((inst) => {
      targetGroup.add(inst);
      if (onAttach) onAttach(inst);
    })
    .catch(() => {});
}

export function preloadCommonModels() {
  return Promise.all([
    loadWeaponGLTF('spectre').catch(() => null),
    loadAgentGLTF('jett').catch(() => null),
    loadSpecialGLTF('weapon_diamond_sword.glb').catch(() => null),
    loadSpecialGLTF('fp_freddy_claw.glb').catch(() => null),
    loadSpecialGLTF('fp_jett_knife.glb').catch(() => null),
    loadSpecialGLTF('fp_yoru_mask.glb').catch(() => null),
    loadSpecialGLTF('fp_miks_grenade.glb').catch(() => null),
    loadSpecialGLTF('fp_golden_apple.glb').catch(() => null),
    loadSpecialGLTF('raze_boombot.glb').catch(() => null),
  ]);
}

export function loadRazeBoombotMesh() {
  return getCachedSpecialProp('raze_boombot_world', 'raze_boombot.glb', (gltf) => {
    const clone = SkeletonUtils.clone(gltf.scene);
    clone.rotation.y = -Math.PI / 2;
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    const sz = new THREE.Vector3();
    const ctr = new THREE.Vector3();
    box.getSize(sz);
    box.getCenter(ctr);
    const sc = 0.92 / Math.max(0.01, sz.x, sz.y, sz.z);
    clone.scale.setScalar(sc);
    clone.position.set(-ctr.x * sc, -box.min.y * sc, -ctr.z * sc);
    return clone;
  });
}

export function loadMiksGrenadeMesh() {
  return getCachedSpecialProp('miks_grenade_world', 'fp_miks_grenade.glb', (gltf) => {
    const clone = SkeletonUtils.clone(gltf.scene);
    const box = new THREE.Box3().setFromObject(clone);
    const sz = new THREE.Vector3();
    const ctr = new THREE.Vector3();
    box.getSize(sz);
    box.getCenter(ctr);
    const sc = 0.65 / Math.max(0.01, sz.x, sz.y, sz.z);
    clone.scale.setScalar(sc);
    clone.position.set(-ctr.x * sc, -box.min.y * sc + 0.05, -ctr.z * sc);
    return clone;
  });
}

export function getContactShadowTexture() {
  if (contactShadowTex) return contactShadowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  contactShadowTex = new THREE.CanvasTexture(c);
  return contactShadowTex;
}

function getWeaponTextures() {
  if (weaponTexCache) return weaponTexCache;

  const mc = document.createElement('canvas');
  mc.width = 256;
  mc.height = 256;
  const mctx = mc.getContext('2d');
  mctx.fillStyle = '#8a94a6';
  mctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const v = 128 + Math.floor(Math.sin(y * 1.7) * 14 + ((y * 13) % 15));
    mctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    mctx.fillRect(0, y, 256, 1);
  }
  const metalTex = new THREE.CanvasTexture(mc);
  metalTex.colorSpace = THREE.SRGBColorSpace;

  const cc = document.createElement('canvas');
  cc.width = 128;
  cc.height = 128;
  const cctx = cc.getContext('2d');
  cctx.fillStyle = '#333b48';
  cctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      cctx.fillStyle = ((x + y) / 8) % 2 === 0 ? '#242b35' : '#404a5a';
      cctx.fillRect(x, y, 7, 7);
    }
  }
  const carbonTex = new THREE.CanvasTexture(cc);
  carbonTex.colorSpace = THREE.SRGBColorSpace;
  carbonTex.wrapS = THREE.RepeatWrapping;
  carbonTex.wrapT = THREE.RepeatWrapping;
  carbonTex.repeat.set(3, 2);

  weaponTexCache = { metalTex, carbonTex };
  return weaponTexCache;
}

function getSteveFaceTexture() {
  if (steveTexCache) return steveTexCache;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c68642';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#451a03';
  ctx.fillRect(0, 0, 64, 18);
  ctx.fillRect(0, 14, 10, 10);
  ctx.fillRect(54, 14, 10, 10);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(10, 28, 16, 8);
  ctx.fillRect(38, 28, 16, 8);
  ctx.fillStyle = '#4f46e5';
  ctx.fillRect(18, 28, 8, 8);
  ctx.fillRect(38, 28, 8, 8);
  ctx.fillStyle = '#78350f';
  ctx.fillRect(26, 36, 12, 8);
  ctx.fillStyle = '#451a03';
  ctx.fillRect(20, 48, 24, 10);
  steveTexCache = new THREE.CanvasTexture(c);
  steveTexCache.magFilter = THREE.NearestFilter;
  steveTexCache.colorSpace = THREE.SRGBColorSpace;
  return steveTexCache;
}

// Per-weapon exact ergonomic hand-anchor & framing specs (muzzle points down -Z!)
const FP_WEAPON_PROFILES = {
  spectre: {
    scale: 1.06,
    muzzleZ: -0.66,
    basePos: [0.22, -0.185, -0.34],
    adsPos: [0.0, -0.145, -0.26],
    baseRot: [0.015, 0.055, -0.015],
    rGrip: [0.012, -0.072, 0.022],
    lHand: [-0.012, -0.032, -0.25],
    handsOffset: [0, 0, 0],
    handsScale: 1.0,
  },
  bucky: {
    scale: 1.04,
    muzzleZ: -0.76,
    basePos: [0.225, -0.19, -0.33],
    adsPos: [0.0, -0.142, -0.25],
    baseRot: [0.015, 0.05, -0.01],
    rGrip: [0.012, -0.068, 0.024],
    lHand: [-0.012, -0.030, -0.32],
    handsOffset: [0, 0, 0],
    handsScale: 1.0,
  },
  judge: {
    scale: 1.00,
    muzzleZ: -0.75,
    basePos: [0.235, -0.195, -0.33],
    adsPos: [0.0, -0.148, -0.25],
    baseRot: [0.015, 0.05, -0.01],
    rGrip: [0.014, -0.074, 0.024],
    lHand: [-0.014, -0.038, -0.30],
    handsOffset: [0, 0, 0],
    handsScale: 1.0,
  },
  phantom: {
    scale: 1.02,
    muzzleZ: -0.84,
    basePos: [0.225, -0.185, -0.33],
    adsPos: [0.0, -0.14, -0.24],
    baseRot: [0.012, 0.048, -0.01],
    rGrip: [0.012, -0.070, 0.020],
    lHand: [-0.012, -0.032, -0.31],
    handsOffset: [0, 0, 0],
    handsScale: 1.0,
  },
  ares: {
    scale: 0.94,
    muzzleZ: -0.92,
    basePos: [0.245, -0.20, -0.32],
    adsPos: [0.0, -0.155, -0.24],
    baseRot: [0.015, 0.045, -0.015],
    rGrip: [0.014, -0.072, 0.036],
    lHand: [-0.018, -0.040, -0.33],
    handsOffset: [0, 0, 0],
    handsScale: 1.0,
  },
  odin: {
    scale: 0.90,
    muzzleZ: -0.94,
    basePos: [0.26, -0.215, -0.31],
    adsPos: [0.0, -0.168, -0.23],
    baseRot: [0.018, 0.042, -0.02],
    rGrip: [0.018, -0.080, 0.046],
    lHand: [-0.024, -0.046, -0.35],
    handsOffset: [0, 0, 0],
    handsScale: 1.0,
  },
  tour_de_force: {
    scale: 1.0,
    muzzleZ: -1.04,
    basePos: [0.24, -0.195, -0.34],
    adsPos: [0.0, -0.145, -0.25],
    baseRot: [0.01, 0.042, -0.008],
    rGrip: [0.012, -0.074, 0.018],
    lHand: [-0.014, -0.036, -0.34],
    handsOffset: [0, 0, 0],
    handsScale: 1.0,
  },
};

function getTacticalHandPBRTextures(agentColors) {
  const priHex = (agentColors?.primary ?? 0x1e293b) & 0xffffff;
  const secHex = (agentColors?.secondary ?? 0x334155) & 0xffffff;
  const accHex = (agentColors?.accent ?? 0x38bdf8) & 0xffffff;
  const skinHex = (agentColors?.skin ?? 0xe6b89c) & 0xffffff;
  const key = `${priHex.toString(16)}_${secHex.toString(16)}_${accHex.toString(16)}_${skinHex.toString(16)}`;
  if (_agentHandsTexCache.has(key)) return _agentHandsTexCache.get(key);

  const cPri = new THREE.Color(priHex);
  const cSec = new THREE.Color(secHex);
  const cAcc = new THREE.Color(accHex);
  const cSkin = new THREE.Color(skinHex);
  const rgbStr = (col, mul = 1, add = 0) => {
    const r = Math.max(0, Math.min(255, Math.round(col.r * 255 * mul + add)));
    const g = Math.max(0, Math.min(255, Math.round(col.g * 255 * mul + add)));
    const b = Math.max(0, Math.min(255, Math.round(col.b * 255 * mul + add)));
    return `rgb(${r},${g},${b})`;
  };

  // 1) High-detail 512x512 Tactical Ballistic Glove & Carbon Weave PBR Maps
  const gSize = 512;
  const gCol = document.createElement('canvas');
  gCol.width = gCol.height = gSize;
  const gx = gCol.getContext('2d');
  const gBump = document.createElement('canvas');
  gBump.width = gBump.height = gSize;
  const gbx = gBump.getContext('2d');

  gx.fillStyle = '#222733';
  gx.fillRect(0, 0, gSize, gSize);
  gbx.fillStyle = '#7c7c7c';
  gbx.fillRect(0, 0, gSize, gSize);

  // Subtle leather pebble grain + carbon diagonal weave across mid-band
  for (let y = 0; y < gSize; y += 4) {
    for (let x = 0; x < gSize; x += 4) {
      const hash = ((x * 73856093) ^ (y * 19349663)) & 255;
      const inWeave = y >= 150 && y <= 310;
      if (inWeave) {
        const diag = ((x + y) >> 3) & 1;
        const v = diag ? 46 + (hash % 12) : 28 + (hash % 10);
        gx.fillStyle = `rgb(${v},${v + 3},${v + 8})`;
        gbx.fillStyle = `rgb(${diag ? 195 : 95},${diag ? 195 : 95},${diag ? 195 : 95})`;
      } else {
        const v = 30 + (hash % 18);
        gx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
        const bv = 110 + (hash % 55);
        gbx.fillStyle = `rgb(${bv},${bv},${bv})`;
      }
      gx.fillRect(x, y, 4, 4);
      gbx.fillRect(x, y, 4, 4);
    }
  }
  // Stitched seams + accent piping
  gx.strokeStyle = 'rgba(226,232,240,0.28)';
  gx.lineWidth = 2;
  gx.setLineDash([6, 5]);
  gx.beginPath();
  gx.moveTo(0, 146); gx.lineTo(gSize, 146);
  gx.moveTo(0, 314); gx.lineTo(gSize, 314);
  gx.stroke();
  gx.setLineDash([]);
  gx.fillStyle = rgbStr(cAcc, 0.9, 10);
  gx.fillRect(0, 420, gSize, 16);

  const gloveMap = new THREE.CanvasTexture(gCol);
  gloveMap.colorSpace = THREE.SRGBColorSpace;
  gloveMap.anisotropy = 4;
  const gloveBump = new THREE.CanvasTexture(gBump);

  // 2) High-detail 512x512 Ripstop Tactical Sleeve PBR Maps (Agent Palette + Armored Seams)
  const sCol = document.createElement('canvas');
  sCol.width = sCol.height = gSize;
  const sx = sCol.getContext('2d');
  const sBump = document.createElement('canvas');
  sBump.width = sBump.height = gSize;
  const sbx = sBump.getContext('2d');

  sx.fillStyle = rgbStr(cPri, 0.88, 12);
  sx.fillRect(0, 0, gSize, gSize);
  sbx.fillStyle = '#808080';
  sbx.fillRect(0, 0, gSize, gSize);

  for (let y = 0; y < gSize; y += 6) {
    sx.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.08)';
    sx.fillRect(0, y, gSize, 2);
    sbx.fillStyle = y % 12 === 0 ? '#a8a8a8' : '#646464';
    sbx.fillRect(0, y, gSize, 2);
  }
  for (let x = 0; x < gSize; x += 6) {
    sx.fillStyle = x % 12 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.06)';
    sx.fillRect(x, 0, 2, gSize);
  }
  // Darker articulated panel + accent stripe
  sx.fillStyle = rgbStr(cSec, 0.78, 8);
  sx.fillRect(0, 340, gSize, 120);
  sx.fillStyle = rgbStr(cAcc, 0.95, 12);
  sx.fillRect(0, 324, gSize, 14);
  sx.strokeStyle = 'rgba(255,255,255,0.22)';
  sx.lineWidth = 2;
  sx.setLineDash([7, 6]);
  sx.beginPath();
  sx.moveTo(0, 320); sx.lineTo(gSize, 320);
  sx.moveTo(0, 342); sx.lineTo(gSize, 342);
  sx.stroke();

  const sleeveMap = new THREE.CanvasTexture(sCol);
  sleeveMap.colorSpace = THREE.SRGBColorSpace;
  sleeveMap.anisotropy = 4;
  const sleeveBump = new THREE.CanvasTexture(sBump);

  // 3) Natural Anatomical Skin Map (Knuckle Crease Shading + Micro-pore Relief)
  const kCol = document.createElement('canvas');
  kCol.width = kCol.height = 256;
  const kx = kCol.getContext('2d');
  const kGrad = kx.createLinearGradient(0, 0, 0, 256);
  kGrad.addColorStop(0, rgbStr(cSkin, 1.05, 8));
  kGrad.addColorStop(0.55, rgbStr(cSkin, 0.96, 0));
  kGrad.addColorStop(1, rgbStr(cSkin, 0.80, -8));
  kx.fillStyle = kGrad;
  kx.fillRect(0, 0, 256, 256);
  kx.fillStyle = 'rgba(130,65,45,0.16)';
  kx.fillRect(0, 118, 256, 8);
  kx.fillRect(0, 168, 256, 6);
  const skinMap = new THREE.CanvasTexture(kCol);
  skinMap.colorSpace = THREE.SRGBColorSpace;

  const out = { gloveMap, gloveBump, sleeveMap, sleeveBump, skinMap };
  _agentHandsTexCache.set(key, out);
  return out;
}

function buildJointedFinger(len1, len2, rad, matGlove, matSkin, curl1, curl2, tipCurlDir = 1) {
  const root = new THREE.Group();
  const prox = new THREE.Group();
  const pMesh = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.92, rad, len1, 10), matGlove);
  pMesh.position.y = len1 * 0.5;
  const knuckle = new THREE.Mesh(new THREE.SphereGeometry(rad * 1.02, 10, 8), matGlove);
  prox.add(knuckle, pMesh);
  prox.rotation.z = curl1 * tipCurlDir;

  const midPivot = new THREE.Group();
  midPivot.position.y = len1;
  const midMesh = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.80, rad * 0.88, len2, 10), matSkin);
  midMesh.position.y = len2 * 0.48;
  const tipCap = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.82, 10, 8), matSkin);
  tipCap.position.y = len2 * 0.96;
  const joint = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.90, 8, 8), matGlove);
  midPivot.add(joint, midMesh, tipCap);
  midPivot.rotation.z = curl2 * tipCurlDir;

  prox.add(midPivot);
  root.add(prox);
  return root;
}

function orientArmLimb(mesh, pFrom, pTo) {
  const diff = _vTmp.copy(pTo).sub(pFrom);
  const len = Math.max(0.01, diff.length());
  mesh.position.copy(pFrom).addScaledVector(diff, 0.5);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
}

function createDetailedFPHands(prof, agentColors) {
  const tex = getTacticalHandPBRTextures(agentColors);
  const matGlove = new THREE.MeshStandardMaterial({
    map: tex.gloveMap,
    bumpMap: tex.gloveBump,
    bumpScale: 0.0045,
    roughness: 0.54,
    metalness: 0.14,
  });
  const matKnuckle = new THREE.MeshStandardMaterial({
    color: 0x181c24,
    bumpMap: tex.gloveBump,
    bumpScale: 0.005,
    roughness: 0.34,
    metalness: 0.52,
  });
  const matSleeve = new THREE.MeshStandardMaterial({
    map: tex.sleeveMap,
    bumpMap: tex.sleeveBump,
    bumpScale: 0.005,
    roughness: 0.66,
    metalness: 0.08,
  });
  const matSkin = new THREE.MeshStandardMaterial({
    map: tex.skinMap,
    roughness: 0.56,
    metalness: 0.03,
  });
  const matAccent = new THREE.MeshStandardMaterial({
    color: agentColors?.accent ?? 0x38bdf8,
    emissive: agentColors?.accent ?? 0x38bdf8,
    emissiveIntensity: 0.25,
    roughness: 0.32,
    metalness: 0.45,
  });

  const handsGroup = new THREE.Group();

  // ==================== RIGHT TRIGGER HAND + SLEEVE ====================
  const rHandGroup = new THREE.Group();
  rHandGroup.position.set(...(prof.rGrip || [0.012, -0.072, 0.022]));
  handsGroup.add(rHandGroup);

  const rWrist = new THREE.Vector3(0.018, -0.016, 0.048);
  const rElbow = new THREE.Vector3(0.105, -0.125, 0.265);
  const rForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.046, 1.0, 18), matSleeve);
  orientArmLimb(rForearm, rWrist, rElbow);
  rHandGroup.add(rForearm);

  const rCuff = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.007, 8, 18), matKnuckle);
  rCuff.position.copy(rWrist);
  rCuff.lookAt(rElbow);
  const rStripe = new THREE.Mesh(new THREE.TorusGeometry(0.0355, 0.0032, 6, 18), matAccent);
  rStripe.position.copy(rWrist).lerp(rElbow, 0.14);
  rStripe.lookAt(rElbow);
  rHandGroup.add(rCuff, rStripe);

  const rPalm = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 14), matGlove);
  rPalm.scale.set(0.74, 0.96, 1.18);
  rPalm.position.set(0.016, 0.002, 0.008);
  const rKnuckleGuard = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.044, 0.052), matKnuckle);
  rKnuckleGuard.position.set(0.034, 0.012, -0.010);
  rKnuckleGuard.rotation.y = -0.18;
  rHandGroup.add(rPalm, rKnuckleGuard);

  // Trigger Index Finger (extends cleanly along right trigger guard side, curved inward at tip)
  const rIndex = buildJointedFinger(0.034, 0.026, 0.0085, matGlove, matSkin, 0.22, 0.65, 1);
  rIndex.position.set(0.024, 0.020, -0.022);
  rIndex.rotation.set(-Math.PI * 0.48, 0.08, 0.10);
  rHandGroup.add(rIndex);

  // Middle, Ring, Pinky tightly wrapped inward (-X) around the pistol grip
  for (let i = 0; i < 3; i++) {
    const f = buildJointedFinger(0.034 - i * 0.003, 0.025 - i * 0.002, 0.0085 - i * 0.0005, matGlove, matSkin, 0.85, 0.95, 1);
    f.position.set(0.022, 0.002 - i * 0.017, -0.018 + i * 0.004);
    f.rotation.set(-0.22, 0.35, Math.PI * 0.48);
    rHandGroup.add(f);
  }

  // Right Thumb braced cleanly on left backstrap (low enough never to poke into receiver)
  const rThumb = buildJointedFinger(0.028, 0.022, 0.0095, matGlove, matSkin, -0.25, -0.38, 1);
  rThumb.position.set(-0.012, 0.020, 0.010);
  rThumb.rotation.set(-Math.PI * 0.42, -0.30, -0.18);
  rHandGroup.add(rThumb);

  // ==================== LEFT FOREND SUPPORT HAND + SLEEVE ====================
  const lHandGroup = new THREE.Group();
  lHandGroup.position.set(...(prof.lHand || [-0.012, -0.032, -0.25]));
  handsGroup.add(lHandGroup);

  const lWrist = new THREE.Vector3(-0.024, -0.018, 0.044);
  const lElbow = new THREE.Vector3(-0.148, -0.138, 0.268);
  const lForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.046, 1.0, 18), matSleeve);
  orientArmLimb(lForearm, lWrist, lElbow);
  lHandGroup.add(lForearm);

  const lCuff = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.007, 8, 18), matKnuckle);
  lCuff.position.copy(lWrist);
  lCuff.lookAt(lElbow);
  const lStripe = new THREE.Mesh(new THREE.TorusGeometry(0.0355, 0.0032, 6, 18), matAccent);
  lStripe.position.copy(lWrist).lerp(lElbow, 0.14);
  lStripe.lookAt(lElbow);
  lHandGroup.add(lCuff, lStripe);

  // Flattened Palm cradling directly UNDER the forend (never piercing top rail)
  const lPalm = new THREE.Mesh(new THREE.SphereGeometry(0.038, 16, 14), matGlove);
  lPalm.scale.set(1.06, 0.56, 1.18);
  lPalm.position.set(-0.004, -0.016, 0.002);
  const lKnuckleBar = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.014, 0.044), matKnuckle);
  lKnuckleBar.position.set(-0.004, -0.034, -0.004);
  lHandGroup.add(lPalm, lKnuckleBar);

  // Left Thumb resting naturally along outer-left flank of handguard
  const lThumb = buildJointedFinger(0.024, 0.018, 0.0085, matGlove, matSkin, 0.10, 0.16, 1);
  lThumb.position.set(-0.022, -0.007, 0.006);
  lThumb.rotation.set(-Math.PI * 0.48, 0.04, 0.02);
  lHandGroup.add(lThumb);

  // Left 4 Fingers curled smoothly UNDER the handguard (pointed inward/right & wrapped tight below y = 0.008)
  for (let i = 0; i < 4; i++) {
    const f = buildJointedFinger(0.030, 0.022, 0.0082 - i * 0.0004, matGlove, matSkin, 0.72, 0.85, -1);
    f.position.set(0.018, -0.020, -0.026 + i * 0.016);
    f.rotation.set(0.10, 0, -Math.PI * 0.46);
    lHandGroup.add(f);
  }

  return { handsGroup, rHandGroup, lHandGroup };
}

// ==================== SOVA TECH COMPOUND BOW (MATCHING REFERENCE IMAGE) ====================
export function createSovaBowViewmodel(variant = 'shock') {
  const grp = new THREE.Group();
  const bowPivot = new THREE.Group();
  // Right-side Valorant FPS canted bow posture framed crisply to the right of crosshair
  bowPivot.position.set(0.22, -0.06, -0.38);
  bowPivot.rotation.set(0.05, 0.16, -0.22);
  bowPivot.scale.setScalar(0.76);
  grp.add(bowPivot);

  const matNavyArmor = new THREE.MeshStandardMaterial({ color: 0x162238, metalness: 0.72, roughness: 0.34 });
  const matSilverLimb = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.80, roughness: 0.26 });
  const matDarkSteel = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.78, roughness: 0.32 });
  const matBlueGlow = new THREE.MeshStandardMaterial({
    color: 0x3b82f6,
    emissive: 0x2563eb,
    emissiveIntensity: 1.55,
    roughness: 0.2,
    metalness: 0.25,
  });
  const matString = new THREE.MeshBasicMaterial({ color: 0x60a5fa });

  // Central Riser & Grip + gloved bow hand
  const riser = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.18, 0.056), matDarkSteel);
  const bowHand = new THREE.Mesh(
    new THREE.SphereGeometry(0.036, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.52, metalness: 0.18 })
  );
  bowHand.scale.set(1.05, 1.35, 1.15);
  bowHand.position.set(0, -0.045, 0.01);
  bowPivot.add(riser, bowHand);

  // Sight housing + glowing cyan sight core + 2 forward aiming prongs (exact match to reference)
  const sightBox = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.068, 0.075), matDarkSteel);
  sightBox.position.set(0, 0.035, -0.025);
  const sightCore = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.036, 0.080), matBlueGlow);
  sightCore.position.set(0, 0.035, -0.025);
  bowPivot.add(sightBox, sightCore);

  for (const py of [0.024, 0.048]) {
    const prong = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.010, 0.095), matNavyArmor);
    prong.position.set(-0.018, py, -0.088);
    bowPivot.add(prong);
  }

  // Symmetric sculpted angular riser shoulders + serrated outer limbs + neon-blue inner bevel trim
  for (const dir of [1, -1]) {
    const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.14, 0.072), matNavyArmor);
    shoulder.position.set(0, dir * 0.155, -0.014);
    shoulder.rotation.x = dir * 0.24;
    bowPivot.add(shoulder);

    const spur = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.075, 4), matNavyArmor);
    spur.position.set(0, dir * 0.125, -0.062);
    spur.rotation.x = -Math.PI / 2;
    bowPivot.add(spur);

    const innerGlow = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.16, 0.016), matBlueGlow);
    innerGlow.position.set(0, dir * 0.175, 0.024);
    innerGlow.rotation.x = dir * 0.24;
    bowPivot.add(innerGlow);

    const outerLimb = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.24, 0.048), matSilverLimb);
    outerLimb.position.set(0, dir * 0.33, 0.065);
    outerLimb.rotation.x = dir * -0.44;
    bowPivot.add(outerLimb);

    const limbSpine = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.20, 0.018), matNavyArmor);
    limbSpine.position.set(0, dir * 0.34, 0.045);
    limbSpine.rotation.x = dir * -0.44;
    bowPivot.add(limbSpine);

    // Circular electric-blue cam pulley at limb tip
    const camRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0055, 8, 18), matBlueGlow);
    camRing.rotation.y = Math.PI / 2;
    camRing.position.set(0, dir * 0.435, 0.132);
    bowPivot.add(camRing);
  }

  // Dynamic two-segment bowstring attached to top cam (+0.435), bottom cam (-0.435), and nock point
  const topCamPos = new THREE.Vector3(0, 0.435, 0.132);
  const botCamPos = new THREE.Vector3(0, -0.435, 0.132);
  const nockPos = new THREE.Vector3(0, 0.035, 0.135);
  const strGeo = new THREE.CylinderGeometry(0.0035, 0.0035, 1.0, 6);
  const strTop = new THREE.Mesh(strGeo, matString);
  const strBot = new THREE.Mesh(strGeo, matString);
  bowPivot.add(strTop, strBot);

  // Variant-colored energy arrow nocked on the bowstring
  const arrowGroup = new THREE.Group();
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.006, 0.56, 8),
    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.85, roughness: 0.25 })
  );
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = -0.24;
  arrowGroup.add(shaft);

  const tipColor = variant === 'recon' ? 0x38bdf8 : variant === 'fury' ? 0x60a5fa : 0x3b82f6;
  const tipMat = new THREE.MeshBasicMaterial({ color: tipColor });
  const warhead = new THREE.Mesh(new THREE.ConeGeometry(variant === 'fury' ? 0.028 : 0.018, 0.085, 6), tipMat);
  warhead.rotation.x = -Math.PI / 2;
  warhead.position.z = -0.54;
  arrowGroup.add(warhead);

  if (variant === 'recon') {
    const sonar = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 6, 16), tipMat);
    sonar.position.z = -0.48;
    arrowGroup.add(sonar);
  } else if (variant === 'shock') {
    for (const sx of [-0.012, 0.012]) {
      const boltWing = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.016, 0.055), tipMat);
      boltWing.position.set(sx, 0, -0.49);
      arrowGroup.add(boltWing);
    }
  } else {
    const coreGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending })
    );
    coreGlow.scale.set(0.14, 0.14, 1);
    coreGlow.position.z = -0.52;
    arrowGroup.add(coreGlow);
  }
  arrowGroup.position.copy(nockPos);
  bowPivot.add(arrowGroup);

  // Sleek gloved draw hand gripping the arrow nock
  const drawGlove = new THREE.Mesh(
    new THREE.SphereGeometry(0.032, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.2 })
  );
  drawGlove.scale.set(0.9, 1.1, 1.35);
  drawGlove.position.set(-0.025, -0.01, 0.02);
  arrowGroup.add(drawGlove);

  grp.userData = {
    bowPivot,
    strTop,
    strBot,
    topCamPos,
    botCamPos,
    nockPos,
    arrowGroup,
    restZ: 0.135,
  };
  setSovaBowDraw(grp, 0.15);
  return grp;
}

export function setSovaBowDraw(bowGrp, draw01 = 0) {
  const u = bowGrp?.userData;
  if (!u || !u.strTop || !u.strBot) return;
  const pull = Math.max(0, Math.min(1, draw01)) * 0.22;
  u.nockPos.set(0, 0.035, u.restZ + pull);
  u.arrowGroup.position.copy(u.nockPos);

  const orientSeg = (mesh, pA, pB) => {
    const diff = pB.clone().sub(pA);
    const len = Math.max(0.001, diff.length());
    mesh.position.copy(pA).addScaledVector(diff, 0.5);
    mesh.scale.set(1, len, 1);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
  };
  orientSeg(u.strTop, u.topCamPos, u.nockPos);
  orientSeg(u.strBot, u.botCamPos, u.nockPos);
}

// ==================== CHAMBER TOUR DE FORCE SNIPER (MATCHING REFERENCE IMAGE) ====================
export function createTourDeForceViewmodel(agentColors = null) {
  const prof = FP_WEAPON_PROFILES.tour_de_force;
  const g = new THREE.Group();
  const gunBody = new THREE.Group();
  g.add(gunBody);

  const matGold = new THREE.MeshStandardMaterial({ color: 0xe6b437, metalness: 0.86, roughness: 0.22 });
  const matBlack = new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.68, roughness: 0.34 });
  const matWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.10, roughness: 0.32 });
  const matLens = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  // Long matte black inner barrel + upper brushed-gold barrel shroud
  const innerBarrel = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.048, 0.94), matBlack);
  innerBarrel.position.set(0, 0.022, -0.54);
  const goldShroud = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.034, 0.84), matGold);
  goldShroud.position.set(0, 0.056, -0.50);
  const goldRails = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.018, 0.46), matGold);
  goldRails.position.set(0, -0.006, -0.52);

  // Crisp pure white angled lower underbarrel shroud (iconic Tour De Force contrast!)
  const whiteShroud = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.038, 0.34), matWhite);
  whiteShroud.position.set(0, -0.030, -0.44);
  const whiteBevel = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.026, 0.14), matWhite);
  whiteBevel.position.set(0, -0.020, -0.62);
  whiteBevel.rotation.x = 0.38;

  // Machined receiver & 3 golden vertical cooling louvers
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.095, 0.30), matBlack);
  receiver.position.set(0, 0.010, -0.10);
  const recGoldTop = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.055, 0.22), matGold);
  recGoldTop.position.set(0, 0.028, -0.14);
  for (let i = 0; i < 3; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.042, 0.018), matGold);
    rib.position.set(0, 0.030, -0.06 - i * 0.034);
    gunBody.add(rib);
  }

  // White trigger-guard / pistol grip frame & matte black inner grip
  const gripCore = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.125, 0.052), matWhite);
  gripCore.position.set(0, -0.068, 0.012);
  gripCore.rotation.x = -0.30;
  const triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.040, 0.072), matBlack);
  triggerGuard.position.set(0, -0.052, -0.055);

  // Geometric gold-black skeletonized stock + crisp white curved buttpad
  const stockBar = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.058, 0.24), matBlack);
  stockBar.position.set(0, 0.008, 0.14);
  const goldCheek = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.062, 0.14), matGold);
  goldCheek.position.set(0, 0.004, 0.26);
  const goldStrut = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.024, 0.22), matGold);
  goldStrut.position.set(0, -0.055, 0.18);
  goldStrut.rotation.x = -0.22;
  const whiteButtpad = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.115, 0.024), matWhite);
  whiteButtpad.position.set(0, -0.022, 0.34);

  // Top Sniper Scope (black tube + gold objective bell + glowing amber optics)
  const scopeMount = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.030, 0.12), matBlack);
  scopeMount.position.set(0, 0.078, -0.10);
  const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.28, 14), matBlack);
  scopeTube.rotation.x = Math.PI / 2;
  scopeTube.position.set(0, 0.102, -0.12);
  const scopeFrontBell = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.019, 0.068, 14), matGold);
  scopeFrontBell.rotation.x = Math.PI / 2;
  scopeFrontBell.position.set(0, 0.102, -0.26);
  const scopeEye = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.018, 0.045, 14), matBlack);
  scopeEye.rotation.x = Math.PI / 2;
  scopeEye.position.set(0, 0.102, 0.02);
  const lensDisc = new THREE.Mesh(new THREE.CircleGeometry(0.018, 12), matLens);
  lensDisc.position.set(0, 0.102, 0.044);

  gunBody.add(
    innerBarrel, goldShroud, goldRails, whiteShroud, whiteBevel,
    receiver, recGoldTop, gripCore, triggerGuard,
    stockBar, goldCheek, goldStrut, whiteButtpad,
    scopeMount, scopeTube, scopeFrontBell, scopeEye, lensDisc
  );

  const { handsGroup, rHandGroup, lHandGroup } = createDetailedFPHands(prof, agentColors);
  g.add(handsGroup);

  const flash = new THREE.Group();
  const flashSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getMuzzleFlashTexture(),
      color: 0xfef08a,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  flashSprite.scale.set(0.13, 0.13, 1);
  flash.add(flashSprite);
  flash.position.set(0, 0.032, prof.muzzleZ);
  flash.visible = false;
  g.add(flash);

  const basePos = new THREE.Vector3(...prof.basePos);
  const adsPos = new THREE.Vector3(...prof.adsPos);
  const baseRot = new THREE.Euler(...prof.baseRot);
  g.position.copy(basePos);
  g.rotation.copy(baseRot);
  g.userData = {
    isChamberUlt: true,
    flash,
    flashSprite,
    flashLightIntensity: 1.8,
    flashBaseOpacity: 0.92,
    basePos,
    adsPos,
    baseRot,
    handsGroup,
    rHandGroup,
    lHandGroup,
    lHandRestPos: lHandGroup.position.clone(),
    lHandRestZ: lHandGroup.position.z,
    muzzleLocalZ: prof.muzzleZ,
    pumpTimer: 0,
    swingTimer: 0,
    recoilKick: 0,
    recoilYaw: 0,
    equipTimer: 0.34,
  };
  return g;
}

// ==================== CHAMBER HEADHUNTER (Q) — ONE-HANDED RIGHT-HAND EXCLUSIVE PISTOL ====================
export function createChamberHeadhunterViewmodel(agentColors = null) {
  const g = new THREE.Group();
  const gunBody = new THREE.Group();
  g.add(gunBody);

  const matGold = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.88, roughness: 0.20 });
  const matSteel = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.82, roughness: 0.24 });
  const matDarkWood = new THREE.MeshStandardMaterial({ color: 0x1c1917, metalness: 0.38, roughness: 0.42 });
  const matJade = new THREE.MeshStandardMaterial({ color: 0x86efac, metalness: 0.08, roughness: 0.36 });
  const matCore = new THREE.MeshBasicMaterial({ color: 0xbae6fd });

  // Hình 3: Chamber Headhunter — silver-top barrel, ornate gold side filigree, dual V-horn rear sight, dark receiver & mint-jade grip
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.052, 0.32), matDarkWood);
  barrel.position.set(0, 0.020, -0.18);
  const silverTop = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.018, 0.30), matSteel);
  silverTop.position.set(0, 0.048, -0.19);
  const goldSideL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.042, 0.21), matGold);
  goldSideL.position.set(-0.021, 0.018, -0.20);
  const goldSideR = goldSideL.clone();
  goldSideR.position.x = 0.021;
  const goldCollar = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.026, 0.06), matGold);
  goldCollar.position.set(0, 0.048, -0.10);
  // Iconic V-shaped twin gold rear iron-sight horns
  const hornL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.036, 0.010), matGold);
  hornL.position.set(-0.018, 0.072, -0.10);
  hornL.rotation.z = 0.36;
  const hornR = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.036, 0.010), matGold);
  hornR.position.set(0.018, 0.072, -0.10);
  hornR.rotation.z = -0.36;
  const rearJewel = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.012, 0.032), matCore);
  rearJewel.position.set(0, 0.038, -0.025);
  const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.014, 0.018), matGold);
  frontSight.position.set(0, 0.062, -0.32);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.125, 0.052), matJade);
  grip.position.set(0, -0.068, 0.015);
  grip.rotation.x = -0.26;
  gunBody.add(barrel, silverTop, goldSideL, goldSideR, goldCollar, hornL, hornR, rearJewel, frontSight, grip);

  // Right hand ONLY gripping the pistol handle (NO left hand supporting!)
  const matGlove = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.2 });
  const matSleeve = new THREE.MeshStandardMaterial({ color: agentColors?.primary || 0x1e3a8a, roughness: 0.55 });
  const matCuff = new THREE.MeshStandardMaterial({ color: 0xe6b437, metalness: 0.7, roughness: 0.28 });
  const rArm = new THREE.Group();
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.050, 0.28, 12), matSleeve);
  sleeve.rotation.x = Math.PI * 0.44;
  sleeve.position.set(0.035, -0.125, 0.18);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.045, 0.026, 12), matCuff);
  cuff.rotation.x = Math.PI * 0.44;
  cuff.position.set(0.02, -0.088, 0.065);
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.075, 0.068), matGlove);
  palm.position.set(0.008, -0.068, 0.016);
  palm.rotation.x = -0.22;
  rArm.add(sleeve, cuff, palm);
  g.add(rArm);

  const flash = new THREE.Group();
  const flashSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending })
  );
  flashSprite.scale.set(0.16, 0.16, 1);
  flash.add(flashSprite);
  flash.position.set(0, 0.024, -0.44);
  flash.visible = false;
  g.add(flash);

  const basePos = new THREE.Vector3(0.22, -0.15, -0.42);
  const adsPos = new THREE.Vector3(0.0, -0.095, -0.34);
  const baseRot = new THREE.Euler(0.02, -0.04, 0);
  g.position.copy(basePos);
  g.rotation.copy(baseRot);
  g.userData = {
    isChamberQ: true,
    flash,
    flashSprite,
    flashLightIntensity: 1.4,
    basePos,
    adsPos,
    baseRot,
    recoilKick: 0,
    recoilYaw: 0,
    swingTimer: 0,
    equipTimer: 0.24,
  };
  return g;
}

// ==================== JETT BLADE STORM (X) — 5 KNIVES AT 1h, 4h, 6h, 8h, 11h (RADIAL OUTWARD) ====================
export function createJettKnivesViewmodel(count = 5) {
  const g = new THREE.Group();
  const knifeSlots = [];
  // Clock hours 1h, 4h, 6h, 8h, 11h around the screen center, blades flat & pointing radially outward
  const hours = [1, 4, 6, 8, 11];
  const radius = 0.25;
  const cx = 0.0;
  const cy = -0.02;
  const cz = -0.52;

  hours.forEach((hr, idx) => {
    const slot = new THREE.Group();
    const theta = (hr / 12) * Math.PI * 2;
    const kx = cx + radius * Math.sin(theta);
    const ky = cy + radius * Math.cos(theta);
    slot.position.set(kx, ky, cz);
    // Tip points radially outward (sin(theta), cos(theta)), handle inward toward center/Jett
    slot.rotation.set(0, 0, -theta - Math.PI / 2);
    slot.visible = idx < count;

    attachCachedSpecialProp(slot, 'jett_knife_fp', 'fp_jett_knife.glb', (gltf) => {
      const baseBox = new THREE.Box3().setFromObject(gltf.scene);
      const sz = new THREE.Vector3();
      const ctr = new THREE.Vector3();
      baseBox.getSize(sz);
      baseBox.getCenter(ctr);
      const sc = 0.20 / Math.max(0.01, sz.x, sz.y, sz.z);
      const clone = SkeletonUtils.clone(gltf.scene);
      clone.scale.setScalar(sc);
      clone.position.set(-ctr.x * sc, -ctr.y * sc, -ctr.z * sc);
      // Lay flat in XY plane with tip pointing along +Y (outward) and handle at -Y (inward)
      clone.rotation.set(-Math.PI / 2, 0, 0);
      return clone;
    });
    g.add(slot);
    knifeSlots.push(slot);
  });

  const basePos = new THREE.Vector3(0, 0, 0);
  g.position.copy(basePos);
  g.userData = {
    isJettKnives: true,
    knifeSlots,
    basePos,
    adsPos: basePos.clone(),
    baseRot: new THREE.Euler(0, 0, 0),
    recoilKick: 0,
    recoilYaw: 0,
    swingTimer: 0,
    equipTimer: 0.20,
  };
  return g;
}

// ==================== RAZE SHOWSTOPPER (X) — EXCLUSIVE 1-AMMO BAZOOKA (NO SPIN) ====================
export function createRazeShowstopperViewmodel() {
  const g = new THREE.Group();
  const matOrange = new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.42, roughness: 0.38 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x18181b, metalness: 0.72, roughness: 0.32 });
  const matYellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.55 });
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.082, 0.72, 16), matOrange);
  tube.rotation.x = Math.PI / 2;
  tube.position.set(0, 0.02, -0.16);
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.080, 0.10, 16), matDark);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.02, -0.52);
  const rocketTip = new THREE.Mesh(new THREE.ConeGeometry(0.062, 0.16, 10), matYellow);
  rocketTip.rotation.x = -Math.PI / 2;
  rocketTip.position.set(0, 0.02, -0.58);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.05), matDark);
  grip.position.set(0, -0.08, -0.05);
  g.add(tube, muzzle, rocketTip, grip);

  const basePos = new THREE.Vector3(0.24, -0.14, -0.34);
  g.position.copy(basePos);
  g.userData = {
    isRazeUlt: true,
    basePos,
    adsPos: basePos.clone(),
    baseRot: new THREE.Euler(0, 0, 0),
    recoilKick: 0,
    recoilYaw: 0,
    swingTimer: 0,
    equipTimer: 0.28,
  };
  return g;
}

// ==================== KILLJOY E TURRET (HÌNH 2) ====================
export function createKilljoyTurretMesh(isPreview = false) {
  const grp = new THREE.Group();
  const op = isPreview ? 0.58 : 1.0;
  const tr = isPreview;
  const mkMat = (hex, em = 0x000000, emI = 0) => new THREE.MeshStandardMaterial({
    color: hex, emissive: em, emissiveIntensity: emI, roughness: 0.4, metalness: 0.45,
    transparent: tr, opacity: op, depthWrite: !tr,
  });
  const matGrey = mkMat(0x64748b);
  const matLight = mkMat(0xd1d5db);
  const matDark = mkMat(0x1e293b);
  const matOrange = mkMat(0xd97706);
  const matYellow = mkMat(0xfacc15, isPreview ? 0xfacc15 : 0x713f12, isPreview ? 0.4 : 0.15);
  const matCyan = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: tr, opacity: op });

  // Bipedal legs + circular hip wheels
  for (const side of [-1, 1]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.09, 14), matLight);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(side * 0.24, 0.56, 0.04);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.10), matDark);
    leg.position.set(side * 0.22, 0.28, 0.08);
    leg.rotation.x = -0.22;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.26), matDark);
    foot.position.set(side * 0.22, 0.03, 0.16);
    grp.add(wheel, leg, foot);
  }
  // Center turret body & gun head pointing +Z
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.30, 0.36), matGrey);
  torso.position.set(0, 0.72, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.68), matLight);
  head.position.set(0, 1.02, 0.14);
  const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.56), matGrey);
  shroud.position.set(0, 1.15, 0.10);
  const muzzleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.10), matOrange);
  muzzleFrame.position.set(0, 1.00, 0.48);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.22, 10), matDark);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 1.02, 0.56);
  const sensor = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), matCyan);
  sensor.position.set(0, 0.85, 0.42);
  // Orange curved ammo feed belt
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 8, 14, Math.PI * 1.2), matOrange);
  belt.position.set(-0.18, 0.94, -0.06);
  belt.rotation.y = Math.PI / 2;
  // Iconic yellow cylindrical canister on back
  const canisterBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.32, 14), matLight);
  canisterBase.position.set(0, 1.02, -0.34);
  const canisterTop = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.26, 14), matYellow);
  canisterTop.position.set(0, 1.30, -0.34);
  grp.add(torso, head, shroud, muzzleFrame, barrel, sensor, belt, canisterBase, canisterTop);
  return grp;
}

// ==================== STEVE FISHING ROD (C — HÌNH 5, NO HAND, NO SPIN) ====================
export function createSteveFishingRodViewmodel() {
  const g = new THREE.Group();
  const matWood = new THREE.MeshStandardMaterial({ color: 0x7c4a2d, roughness: 0.72 });
  const matSpool = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45 });
  const matBand = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.65 });
  const matLeaf = new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.7 });
  const matHook = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.7, roughness: 0.25 });

  const rod = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.46, 0.042), matWood);
  rod.position.set(0, 0.06, -0.08);
  rod.rotation.set(-0.42, 0, 0.12);
  const spool = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.065, 0.062), matSpool);
  spool.position.set(-0.02, 0.16, -0.15);
  spool.rotation.set(-0.42, 0, 0.12);
  const band1 = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.045, 0.050), matBand);
  band1.position.set(0.015, -0.08, -0.02);
  band1.rotation.set(-0.42, 0, 0.12);
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.055, 0.018), matLeaf);
  leaf.position.set(-0.03, 0.26, -0.20);
  const stringMesh = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.22, 0.010), matSpool);
  stringMesh.position.set(-0.045, 0.04, -0.16);
  const hook = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.032, 0.014), matHook);
  hook.position.set(-0.045, -0.08, -0.16);
  g.add(rod, spool, band1, leaf, stringMesh, hook);

  const basePos = new THREE.Vector3(0.24, -0.16, -0.42);
  g.position.copy(basePos);
  g.userData = {
    isSteveRod: true,
    basePos,
    adsPos: basePos.clone(),
    baseRot: new THREE.Euler(0, 0, 0),
    recoilKick: 0,
    recoilYaw: 0,
    swingTimer: 0,
    equipTimer: 0.18,
  };
  return g;
}

// ==================== STEVE MINECRAFT SHIELD (Q — HÌNH 6 & 7, LEFT HAND) ====================
export function createSteveShieldMesh() {
  const g = new THREE.Group();
  const matIron = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.35 });
  const matPlank = new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.8 });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.44, 0.026), matIron);
  const plank = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.40, 0.030), matPlank);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.11, 0.065), matIron);
  handle.position.set(0, 0, 0.042);
  g.add(frame, plank, handle);
  for (const sx of [-0.075, 0.075]) {
    for (const sy of [-0.14, -0.05, 0.05, 0.14]) {
      const rivet = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.034), matIron);
      rivet.position.set(sx, sy, 0);
      g.add(rivet);
    }
  }
  g.position.set(-0.32, -0.18, -0.44);
  g.rotation.set(0.06, 0.42, -0.05);
  return g;
}

// ==================== STEVE GOLDEN APPLE (E — RIGHT HAND EXCLUSIVE) ====================
export function createSteveGoldenAppleViewmodel() {
  const g = new THREE.Group();
  const appleWrap = new THREE.Group();
  attachCachedSpecialProp(appleWrap, 'golden_apple_fp', 'fp_golden_apple.glb', (gltf) => {
    const clone = SkeletonUtils.clone(gltf.scene);
    const box = new THREE.Box3().setFromObject(clone);
    const sz = new THREE.Vector3();
    const ctr = new THREE.Vector3();
    box.getSize(sz);
    box.getCenter(ctr);
    const sc = 0.16 / Math.max(0.01, sz.x, sz.y, sz.z);
    clone.scale.setScalar(sc);
    clone.position.set(-ctr.x * sc, -ctr.y * sc, -ctr.z * sc);
    return clone;
  });
  g.add(appleWrap);

  const basePos = new THREE.Vector3(0.22, -0.15, -0.40);
  g.position.copy(basePos);
  g.userData = {
    isSteveApple: true,
    basePos,
    adsPos: new THREE.Vector3(0.08, -0.12, -0.32),
    baseRot: new THREE.Euler(0, 0, 0),
    recoilKick: 0,
    recoilYaw: 0,
    swingTimer: 0,
    equipTimer: 0.18,
  };
  return g;
}

// ==================== FIRST-PERSON ABILITY PROPS (ALL 27 VALORANT AGENTS) ====================
export function createFirstPersonAbilityProp(propType, agentColors = null, color = 0x38bdf8, params = {}) {
  if (propType === 'sova_bow') {
    return createSovaBowViewmodel(params.sovaBow || 'shock');
  }

  const grp = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.position.set(0.18, -0.18, -0.44);
  grp.add(pivot);

  const matPri = new THREE.MeshStandardMaterial({ color: agentColors?.primary ?? color, roughness: 0.42, metalness: 0.35 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.32, metalness: 0.78 });
  const matAcc = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.15, roughness: 0.22, metalness: 0.3 });

  if (propType === 'chamber_pistol') {
    // Headhunter Golden-Black Heavy Revolver
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.056, 0.24), matDark);
    const goldTop = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.026, 0.22), new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.88, roughness: 0.2 }));
    goldTop.position.set(0, 0.035, -0.02);
    const whiteGrip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.095, 0.044), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }));
    whiteGrip.position.set(0, -0.055, 0.07);
    whiteGrip.rotation.x = -0.28;
    pivot.add(frame, goldTop, whiteGrip);
  } else if (propType === 'chamber_card') {
    const card = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.008), new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.75, metalness: 0.85, roughness: 0.2 }));
    const seal = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.005, 8, 18), matDark);
    seal.position.z = 0.006;
    pivot.add(card, seal);
  } else if (propType === 'jett_knives') {
    for (let i = -2; i <= 2; i++) {
      const kunai = new THREE.Group();
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.16, 4), matAcc);
      blade.rotation.x = -Math.PI / 2;
      kunai.position.set(i * 0.055, Math.abs(i) * 0.018, -0.08 - Math.abs(i) * 0.02);
      kunai.rotation.z = -i * 0.12;
      kunai.add(blade);
      pivot.add(kunai);
    }
  } else if (propType === 'breach_gauntlet') {
    const fist = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.24), new THREE.MeshStandardMaterial({ color: 0xc2410c, metalness: 0.72, roughness: 0.3 }));
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.014, 8, 18), matAcc);
    coil.position.z = -0.09;
    pivot.add(fist, coil);
  } else if (propType === 'raze_bazooka') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.62, 14), new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.45, roughness: 0.4 }));
    tube.rotation.x = Math.PI / 2;
    const rocket = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.16, 8), matAcc);
    rocket.rotation.x = -Math.PI / 2;
    rocket.position.z = -0.34;
    pivot.add(tube, rocket);
  } else if (propType === 'raze_boombot') {
    const botWrap = new THREE.Group();
    pivot.add(botWrap);
    pivot.position.set(0.18, -0.18, -0.44);
    grp.userData.noSpin = true;
    grp.userData.noBob = true;
    attachCachedSpecialProp(botWrap, 'raze_boombot_fp', 'raze_boombot.glb', (gltf) => {
      const clone = SkeletonUtils.clone(gltf.scene);
      clone.rotation.y = -Math.PI / 2;
      clone.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(clone);
      const sz = new THREE.Vector3();
      const ctr = new THREE.Vector3();
      box.getSize(sz);
      box.getCenter(ctr);
      const sc = 0.24 / Math.max(0.01, sz.x, sz.y, sz.z);
      clone.scale.setScalar(sc);
      clone.position.set(-ctr.x * sc, -ctr.y * sc, -ctr.z * sc);
      return clone;
    });
  } else if (propType === 'kj_alarmbot') {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.13), matPri);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 10), matAcc);
    eye.position.set(0, 0.01, -0.068);
    pivot.add(chassis, eye);
  } else if (propType === 'sova_drone' || propType === 'tejo_drone') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.04, 0.15), matDark);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 10), matAcc);
    core.position.z = -0.07;
    pivot.add(body, core);
    for (const [rx, rz] of [[-0.08, -0.06], [0.08, -0.06], [-0.08, 0.06], [0.08, 0.06]]) {
      const rotor = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.005, 6, 14), matAcc);
      rotor.rotation.x = Math.PI / 2;
      rotor.position.set(rx, 0.025, rz);
      pivot.add(rotor);
    }
  } else if (propType === 'miks_grenade') {
    const grenWrap = new THREE.Group();
    pivot.add(grenWrap);
    pivot.position.set(0.18, -0.18, -0.44);
    attachCachedSpecialProp(grenWrap, 'miks_grenade_fp', 'fp_miks_grenade.glb', (gltf) => {
      const clone = SkeletonUtils.clone(gltf.scene);
      const box = new THREE.Box3().setFromObject(clone);
      const sz = new THREE.Vector3();
      const ctr = new THREE.Vector3();
      box.getSize(sz);
      box.getCenter(ctr);
      const sc = 0.22 / Math.max(0.01, sz.x, sz.y, sz.z);
      clone.scale.setScalar(sc);
      clone.position.set(-ctr.x * sc, -ctr.y * sc, -ctr.z * sc);
      return clone;
    });
  } else if (propType === 'yoru_mask') {
    const maskWrap = new THREE.Group();
    pivot.add(maskWrap);
    pivot.position.set(0.18, -0.10, -0.44);
    grp.userData.noSpin = true;
    grp.userData.noBob = true;
    attachCachedSpecialProp(maskWrap, 'yoru_mask_fp', 'fp_yoru_mask.glb', (gltf) => {
      const clone = SkeletonUtils.clone(gltf.scene);
      clone.rotation.set(-Math.PI / 2, 0, 0);
      clone.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(clone);
      const sz = new THREE.Vector3();
      box.getSize(sz);
      const sc = 0.26 / Math.max(0.01, sz.x, sz.y, sz.z);
      clone.scale.setScalar(sc);
      clone.updateMatrixWorld(true);
      const sBox = new THREE.Box3().setFromObject(clone);
      const ctr = new THREE.Vector3();
      sBox.getCenter(ctr);
      clone.position.set(-ctr.x, -ctr.y, -ctr.z);
      const faceCam = new THREE.Group();
      faceCam.add(clone);
      faceCam.rotation.set(0, 0, -Math.PI / 2);
      const turnToScreen = new THREE.Group();
      turnToScreen.add(faceCam);
      turnToScreen.rotation.y = -Math.PI / 2 + 0.42;
      const uprightRoll = new THREE.Group();
      uprightRoll.add(turnToScreen);
      uprightRoll.rotation.z = Math.PI / 2;
      return uprightRoll;
    });
  } else if (propType === 'gekko_wingman' || propType === 'gekko_mosh' || propType === 'gekko_dizzy' || propType === 'gekko_thrash') {
    const creature = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 12), matAcc);
    const belly = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.05, 0.14), matPri);
    belly.position.z = -0.04;
    pivot.add(creature, belly);
  } else if (propType === 'skye_wolf' || propType === 'skye_hawk' || propType === 'skye_totem' || propType === 'skye_seekers') {
    const carve = new THREE.Mesh(new THREE.DodecahedronGeometry(0.09, 0), new THREE.MeshStandardMaterial({ color: 0x15803d, emissive: 0x4ade80, emissiveIntensity: 0.9, roughness: 0.4 }));
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.010, 6, 18), matAcc);
    pivot.add(carve, halo);
  } else if (propType === 'kayo_knife' || propType === 'kayo_frag' || propType === 'kayo_flash') {
    if (propType === 'kayo_knife') {
      // Hình 4: KAY/O Zero/Point Knife — black grip + cyan-to-magenta gradient energy blade + twin side fins
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.11, 0.020), matDark);
      grip.position.set(0, -0.075, 0);
      const lowerBlade = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.095, 0.012), new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 1.15, roughness: 0.15 }));
      lowerBlade.position.set(0, 0.025, 0);
      const upperTip = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.11, 4), new THREE.MeshStandardMaterial({ color: 0xe879f9, emissive: 0xd946ef, emissiveIntensity: 1.2, roughness: 0.15 }));
      upperTip.position.set(0, 0.125, 0);
      upperTip.rotation.y = Math.PI / 4;
      const finL = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.14, 0.010), new THREE.MeshStandardMaterial({ color: 0xa855f7, emissive: 0x38bdf8, emissiveIntensity: 0.95 }));
      finL.position.set(-0.030, 0.035, 0);
      const finR = finL.clone();
      finR.position.x = 0.030;
      pivot.add(grip, lowerBlade, upperTip, finL, finR);
    } else {
      const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.12, 12), matDark);
      blade.rotation.x = -Math.PI * 0.35;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.008, 8, 18), matAcc);
      pivot.add(blade, ring);
    }
  } else if (propType === 'brim_bracer' || propType === 'tejo_tablet') {
    const isTejo = propType === 'tejo_tablet';
    const bodyCol = isTejo ? 0xf97316 : 0x0f172a;
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(isTejo ? 0.095 : 0.15, 0.014, isTejo ? 0.16 : 0.11),
      new THREE.MeshStandardMaterial({ color: bodyCol, roughness: 0.35, metalness: 0.45 })
    );
    pad.rotation.x = isTejo ? 0.48 : -0.42;
    const holo = new THREE.Mesh(
      new THREE.PlaneGeometry(isTejo ? 0.078 : 0.12, isTejo ? 0.135 : 0.08),
      new THREE.MeshBasicMaterial({ color: isTejo ? 0xfdba74 : color, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    holo.rotation.x = isTejo ? -Math.PI / 2 + 0.48 : -Math.PI / 2 - 0.42;
    holo.position.y = 0.010;
    pivot.add(pad, holo);
    if (isTejo) grp.userData.noSpin = true;
  } else {
    // Elemental Orb / Channeling Construct (Omen shadow orb, Sage ice orb, Astra star, Clove butterfly orb, etc.)
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 1), matAcc);
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.008, 8, 22), matAcc);
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.007, 8, 22), matPri);
    ringA.rotation.x = Math.PI / 3;
    ringB.rotation.y = Math.PI / 3;
    pivot.add(core, ringA, ringB);
  }

  // Stylized gloved left/right channel cuff at bottom edge for first-person continuity
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), matDark);
  palm.scale.set(1.0, 0.72, 1.35);
  palm.position.set(0.02, -0.095, 0.06);
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.010, 8, 16), matPri);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(0.03, -0.115, 0.14);
  pivot.add(palm, cuff);

  Object.assign(grp.userData, { pivot, isAbilityProp: true });
  return grp;
}

let _muzzleTexCache = null;
function getMuzzleFlashTexture() {
  if (_muzzleTexCache) return _muzzleTexCache;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.save();
  ctx.translate(64, 64);
  // Crisp compact tactical 4-spike muzzle burst (NO giant yellow sun!)
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    const g = ctx.createLinearGradient(0, 0, 0, -56);
    g.addColorStop(0, 'rgba(255,255,245,0.92)');
    g.addColorStop(0.38, 'rgba(255,214,130,0.58)');
    g.addColorStop(1, 'rgba(255,140,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-7, 0);
    ctx.lineTo(0, -56);
    ctx.lineTo(7, 0);
    ctx.closePath();
    ctx.fill();
  }
  const core = ctx.createRadialGradient(0, 0, 1, 0, 0, 22);
  core.addColorStop(0, 'rgba(255,255,255,0.95)');
  core.addColorStop(0.45, 'rgba(255,235,180,0.55)');
  core.addColorStop(1, 'rgba(255,180,80,0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _muzzleTexCache = tex;
  return tex;
}

// ==================== NEON OVERDRIVE LIGHTNING HANDS VIEWMODEL ====================
export function createNeonUltHandsViewmodel() {
  const g = new THREE.Group();
  const matSkin = new THREE.MeshStandardMaterial({ color: 0xd9a077, roughness: 0.55 });
  const matGlove = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.35 });
  const matElec = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const fingers = [];
  // Right hand ONLY for Neon Overdrive continuous straight laser
  {
    const side = 1;
    const hWrap = new THREE.Group();
    hWrap.position.set(0.20, -0.10, -0.38);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.28, 12), matGlove);
    arm.rotation.x = Math.PI * 0.44;
    arm.position.set(side * 0.04, -0.06, 0.14);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 12), matSkin);
    palm.scale.set(0.95, 0.7, 1.2);
    hWrap.add(arm, palm);
    for (let f = -1.5; f <= 1.5; f += 1) {
      const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.010, 0.075, 8), matSkin);
      fin.rotation.x = Math.PI * 0.48;
      fin.position.set(f * 0.016, 0.006, -0.06);
      const tipSpark = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), matElec);
      tipSpark.position.set(f * 0.016, 0.008, -0.102);
      hWrap.add(fin, tipSpark);
      fingers.push(tipSpark);
    }
    const arcRing = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.005, 6, 18), matElec);
    arcRing.position.set(0, 0, -0.05);
    hWrap.add(arcRing);
    g.add(hWrap);
  }
  const flash = new THREE.Group();
  const flashOrb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 }));
  flash.add(flashOrb);
  flash.position.set(0, -0.04, -0.45);
  flash.visible = false;
  g.add(flash);

  const basePos = new THREE.Vector3(0, 0, 0);
  g.userData = {
    isNeonUlt: true,
    isNoGun: true,
    weaponMode: 'neon_laser',
    flash,
    fingers,
    basePos,
    adsPos: basePos.clone(),
    baseRot: new THREE.Euler(0, 0, 0),
    swingTimer: 0,
    equipTimer: 0.22,
  };
  return g;
}

// ==================== VALORANT 6 GUNS + SPECIAL CROSSOVER RIGHT-HAND VIEWMODELS ====================
export function createFirstPersonWeapon(gunId = 'spectre', agentOrColors = null, isFirstPerson = true) {
  const agent = agentOrColors && agentOrColors.id ? agentOrColors : null;
  const agentColors = agent?.colors || agentOrColors || null;

  // Non-gun crossover champions: RIGHT-HAND ONLY viewmodel (NO left hand!)
  if (isFirstPerson && agent?.noGun) {
    const g = new THREE.Group();
    const mode = agent.weaponMode || 'fist';
    const flash = new THREE.Group();
    const fCol = mode === 'kirby_orb' ? 0xf472b6 : mode === 'sword' ? 0x22d3ee : 0xfacc15;
    const fOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 12, 10),
      new THREE.MeshBasicMaterial({ color: fCol, transparent: true, opacity: 0.9 })
    );
    flash.add(fOrb);
    flash.position.set(0, 0.04, -0.28);
    flash.visible = false;
    g.add(flash);

    if (mode === 'sword') {
      // Steve Diamond Sword: hilt resting in Steve's right hand, tip pointing upward and tilted forward
      const armPivot = new THREE.Group();
      const sleeve = new THREE.Mesh(
        new THREE.BoxGeometry(0.095, 0.095, 0.28),
        new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.65, metalness: 0.08 })
      );
      sleeve.position.set(0.07, -0.09, 0.18);
      sleeve.rotation.set(0.38, -0.22, -0.12);
      const hand = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.09, 0.105),
        new THREE.MeshStandardMaterial({ color: 0xd9a077, roughness: 0.62, metalness: 0.05 })
      );
      hand.position.set(0.01, -0.01, 0.03);
      hand.rotation.set(0.28, -0.2, 0.06);
      armPivot.add(sleeve, hand);

      const swordWrap = new THREE.Group();
      swordWrap.position.set(0.01, -0.01, 0.03);
      // Tilt upright sword forward (-Z) and slightly inward toward view center
      swordWrap.rotation.set(-0.38, -0.25, 0.12);
      const fbBlade = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.56, 0.028),
        new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x0891b2, emissiveIntensity: 0.45, roughness: 0.22, metalness: 0.55 })
      );
      fbBlade.position.y = 0.26;
      swordWrap.add(fbBlade);
      loadSpecialGLTF('weapon_diamond_sword.glb')
        .then((gltf) => {
          const clone = gltf.scene.clone();
          const box = new THREE.Box3().setFromObject(clone);
          const sz = new THREE.Vector3();
          box.getSize(sz);
          const sc = 0.52 / Math.max(0.1, Math.max(sz.x, sz.y, sz.z));
          clone.scale.setScalar(sc);
          // 1) Stand flat XZ sword up into XY plane (hilt at +X, tip at -X)
          clone.rotation.set(-Math.PI / 2, 0, 0);
          // 2) Rotate around Z by -90deg so tip (-X) points UP (+Y) and hilt (+X) is at BOTTOM (-Y)
          const upright = new THREE.Group();
          upright.add(clone);
          upright.rotation.z = -Math.PI / 2;
          upright.updateMatrixWorld(true);
          const rBox = new THREE.Box3().setFromObject(upright);
          upright.position.set(
            -(rBox.min.x + rBox.max.x) * 0.5,
            -rBox.min.y - 0.04,
            -(rBox.min.z + rBox.max.z) * 0.5
          );
          clone.traverse((o) => {
            if (o.isMesh && o.material) {
              o.material.metalness = 0.38;
              o.material.roughness = 0.24;
            }
          });
          swordWrap.clear();
          swordWrap.add(upright);
        })
        .catch(() => {});
      armPivot.add(swordWrap);
      g.add(armPivot);
    } else if (mode === 'claw') {
      // Right-hand Freddy animatronic open palm + 4 curved claws clearly framed forward-upward!
      const clawWrap = new THREE.Group();
      const rArm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.048, 0.056, 0.28, 14),
        new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.58, metalness: 0.22 })
      );
      rArm.rotation.x = Math.PI * 0.42;
      rArm.position.set(0.06, -0.09, 0.16);
      const rPalm = new THREE.Mesh(
        new THREE.BoxGeometry(0.105, 0.042, 0.115),
        new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.52, metalness: 0.25 })
      );
      rPalm.rotation.set(-0.45, -0.25, 0.35);
      rPalm.position.set(0.0, -0.02, -0.03);
      clawWrap.add(rArm, rPalm);
      const matClawSteel = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.88, roughness: 0.22 });
      for (let i = 0; i < 4; i++) {
        const finger = new THREE.Group();
        finger.position.set(-0.036 + i * 0.024, 0.012, -0.08);
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.013, 0.055, 8), rPalm.material);
        seg.rotation.x = Math.PI * 0.35;
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.010, 0.075, 8), matClawSteel);
        claw.position.set(0, 0.025, -0.045);
        claw.rotation.x = -Math.PI * 0.42;
        finger.add(seg, claw);
        rPalm.add(finger);
      }
      const thumb = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.065, 8), matClawSteel);
      thumb.position.set(-0.065, 0.012, -0.02);
      thumb.rotation.set(-Math.PI * 0.25, 0, Math.PI * 0.38);
      rPalm.add(thumb);

      loadSpecialGLTF('fp_freddy_claw.glb')
        .then((gltf) => {
          const clone = SkeletonUtils.clone(gltf.scene);
          clone.updateMatrixWorld(true);
          const box = new THREE.Box3();
          const vPos = new THREE.Vector3();
          clone.traverse((obj) => {
            if (obj.isSkinnedMesh) {
              obj.frustumCulled = false;
              if (obj.skeleton) obj.skeleton.update();
            }
            if (obj.isMesh) {
              obj.frustumCulled = false;
              if (obj.material) {
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                mats.forEach((m) => {
                  if ('envMapIntensity' in m) m.envMapIntensity = 1.3;
                });
              }
              if (obj.geometry?.attributes?.position) {
                const posAttr = obj.geometry.attributes.position;
                obj.updateWorldMatrix(true, false);
                const step = Math.max(1, Math.floor(posAttr.count / 1200));
                for (let i = 0; i < posAttr.count; i += step) {
                  vPos.fromBufferAttribute(posAttr, i).applyMatrix4(obj.matrixWorld);
                  box.expandByPoint(vPos);
                }
              }
            }
          });
          if (box.isEmpty()) box.setFromObject(clone);
          const sz = new THREE.Vector3();
          const ctr = new THREE.Vector3();
          box.getSize(sz);
          box.getCenter(ctr);
          const maxD = Math.max(0.01, sz.x, sz.y, sz.z);
          const sc = 0.48 / maxD;
          const wrap = new THREE.Group();
          clone.scale.setScalar(sc);
          clone.position.set(-ctr.x * sc, -ctr.y * sc, -ctr.z * sc);
          wrap.add(clone);
          // Flip Y +180deg so curved hook tips point outward/forward away from player
          wrap.rotation.set(-0.22, Math.PI + 0.18, 0);
          clawWrap.clear();
          clawWrap.add(wrap);
        })
        .catch(() => {});
      g.add(clawWrap);
    } else if (mode === 'fist') {
      const sleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(0.062, 0.072, 0.28, 16),
        new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.48 })
      );
      sleeve.rotation.x = Math.PI * 0.45;
      sleeve.position.set(0.04, -0.07, 0.14);
      const cuff = new THREE.Mesh(
        new THREE.TorusGeometry(0.065, 0.018, 10, 20),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 })
      );
      cuff.position.set(0.02, -0.04, 0.01);
      const fist = new THREE.Mesh(
        new THREE.SphereGeometry(0.088, 20, 18),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.32, metalness: 0.05 })
      );
      fist.scale.set(1.05, 0.95, 1.15);
      fist.position.set(0.01, -0.02, -0.09);
      const thumb = new THREE.Mesh(
        new THREE.SphereGeometry(0.044, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.34 })
      );
      thumb.position.set(-0.065, 0.015, -0.08);
      g.add(sleeve, cuff, fist, thumb);
    } else {
      const pinkOrbHand = new THREE.Mesh(
        new THREE.SphereGeometry(0.118, 28, 22),
        new THREE.MeshStandardMaterial({
          color: 0xffb3c8,
          emissive: 0xf472b6,
          emissiveIntensity: 0.18,
          roughness: 0.14,
          metalness: 0.06,
        })
      );
      pinkOrbHand.position.set(0, -0.01, -0.05);
      g.add(pinkOrbHand);
    }

    const basePos = mode === 'claw'
      ? new THREE.Vector3(0.20, -0.14, -0.44)
      : mode === 'sword'
        ? new THREE.Vector3(0.30, -0.25, -0.46)
        : new THREE.Vector3(0.30, -0.22, -0.44);
    g.position.copy(basePos);
    g.userData = {
      flash,
      basePos,
      adsPos: basePos.clone(),
      baseRot: new THREE.Euler(0, 0, 0),
      isNoGun: true,
      weaponMode: mode,
      swingTimer: 0,
      equipTimer: 0.25,
    };
    return g;
  }

  const gun = WEAPONS[gunId] || WEAPONS.spectre;
  const prof = FP_WEAPON_PROFILES[gun.id] || FP_WEAPON_PROFILES.spectre;
  const g = new THREE.Group();
  const gunBody = new THREE.Group();
  gunBody.scale.setScalar(isFirstPerson ? prof.scale : 1.0);
  g.add(gunBody);

  // Clean metallic fallback silhouette while GLB streams (<20ms)
  const wTex = getWeaponTextures();
  const matReceiver = new THREE.MeshStandardMaterial({ color: gun.color, map: wTex.metalTex, roughness: 0.34, metalness: 0.68 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.28, metalness: 0.85 });
  const matAcc = new THREE.MeshStandardMaterial({ color: gun.accent, emissive: gun.accent, emissiveIntensity: 0.55, roughness: 0.25 });
  const fbBody = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.09, 0.54), matReceiver);
  fbBody.position.set(0, 0.0, -0.22);
  const fbBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.34, 14), matDark);
  fbBarrel.rotation.x = Math.PI / 2;
  fbBarrel.position.set(0, 0.02, -0.58);
  const fbStrip = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.016, 0.26), matAcc);
  fbStrip.position.set(0, 0.036, -0.26);
  gunBody.add(fbBody, fbBarrel, fbStrip);

  // Load real repaired & forward-aligned (-Z) 3D weapon GLB
  loadWeaponGLTF(gun.id)
    .then((gltf) => {
      const clone = gltf.scene.clone();
      clone.traverse((o) => {
        if (o.isMesh && o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => {
            if ('envMapIntensity' in m) m.envMapIntensity = 1.45;
            if ('roughness' in m) m.roughness = Math.min(0.45, m.roughness ?? 0.35);
            if ('metalness' in m) m.metalness = Math.max(0.35, m.metalness ?? 0.55);
          });
        }
      });
      gunBody.clear();
      gunBody.add(clone);
      if (isFirstPerson) {
        window.dispatchEvent(new CustomEvent('lov-asset-attached'));
      }
    })
    .catch(() => {});

  if (isFirstPerson) {
    const { handsGroup, rHandGroup, lHandGroup } = createDetailedFPHands(prof, agentColors);
    g.add(handsGroup);

    // Compact tactical muzzle spark (silenced guns get ultra-subtle faint gas flicker, NO yellow sun!
    // NOTE: Dynamic PointLight lives permanently on GameEngine.camera so toggling flash never triggers shader recompile!)
    const flash = new THREE.Group();
    const isSilenced = !!gun.silenced;
    const flashSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getMuzzleFlashTexture(),
        color: isSilenced ? 0xe2e8f0 : 0xffe4a3,
        transparent: true,
        opacity: isSilenced ? 0.36 : 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const fScale = isSilenced ? 0.048 : 0.105;
    flashSprite.scale.set(fScale, fScale, 1);
    flash.add(flashSprite);
    flash.position.set(0, 0.025, prof.muzzleZ * prof.scale);
    flash.visible = false;
    g.add(flash);

    const basePos = new THREE.Vector3(...prof.basePos);
    const adsPos = new THREE.Vector3(...prof.adsPos);
    const baseRot = new THREE.Euler(...prof.baseRot);
    g.position.copy(basePos);
    g.rotation.copy(baseRot);
    g.userData = {
      flash,
      flashSprite,
      flashLightIntensity: isSilenced ? 0.45 : 1.45,
      flashBaseOpacity: isSilenced ? 0.36 : 0.78,
      basePos,
      adsPos,
      baseRot,
      handsGroup,
      handsRestPos: handsGroup.position.clone(),
      rHandGroup,
      lHandGroup,
      lHandRestPos: lHandGroup.position.clone(),
      lHandRestZ: lHandGroup.position.z,
      muzzleLocalZ: prof.muzzleZ * prof.scale,
      pumpTimer: 0,
      swingTimer: 0,
      recoilKick: 0,
      recoilYaw: 0,
      equipTimer: 0.28,
    };
  }

  return g;
}

// ==================== UNIVERSAL BONE BINDER (UE VALORANT + MIXAMO + DOOM + ARTICULATED) ====================
function findCharacterBones(modelRoot) {
  const byKey = {};
  const patterns = [
    ['pelvis', [/^Pelvis(_\d+)?$/i, /^mixamorig:Hips/i, /^hips(_\d+)?$/i]],
    ['spine1', [/^Spine1(_\d+)?$/i, /^mixamorig:Spine(_|$)/i, /^spine(_\d+)?$/i]],
    ['spine2', [/^Spine2(_\d+)?$/i, /^mixamorig:Spine1/i, /^spine1(_\d+)?$/i]],
    ['spine3', [/^Spine3(_\d+)?$/i, /^mixamorig:Spine2/i, /^spine2(_\d+)?$/i]],
    ['neck', [/^Neck(_\d+)?$/i, /^mixamorig:Neck/i, /^neck(_\d+)?$/i]],
    ['head', [/^Head(_\d+)?$/i, /^mixamorig:Head(_|$)/i, /^head(_\d+)?$/i]],
    ['lClav', [/^L_Clavicle(_\d+)?$/i, /^mixamorig:LeftShoulder/i, /^leftshoulder(_\d+)?$/i]],
    ['rClav', [/^R_Clavicle(_\d+)?$/i, /^mixamorig:RightShoulder/i, /^rightshoulder(_\d+)?$/i]],
    ['lHip', [/^L_Hip(_\d+)?$/i, /^mixamorig:LeftUpLeg/i, /^leftupleg(_\d+)?$/i]],
    ['rHip', [/^R_Hip(_\d+)?$/i, /^mixamorig:RightUpLeg/i, /^rightupleg(_\d+)?$/i]],
    ['lKnee', [/^L_Knee(_\d+)?$/i, /^mixamorig:LeftLeg/i, /^leftleg(_\d+)?$/i]],
    ['rKnee', [/^R_Knee(_\d+)?$/i, /^mixamorig:RightLeg/i, /^rightleg(_\d+)?$/i]],
    ['lFoot', [/^L_Foot(_\d+)?$/i, /^mixamorig:LeftFoot/i, /^leftfoot(_\d+)?$/i]],
    ['rFoot', [/^R_Foot(_\d+)?$/i, /^mixamorig:RightFoot/i, /^rightfoot(_\d+)?$/i]],
    ['lShoulder', [/^L_Shoulder(_\d+)?$/i, /^mixamorig:LeftArm/i, /^leftarm(_\d+)?$/i]],
    ['rShoulder', [/^R_Shoulder(_\d+)?$/i, /^mixamorig:RightArm/i, /^rightarm(_\d+)?$/i]],
    ['lElbow', [/^L_Elbow(_\d+)?$/i, /^mixamorig:LeftForeArm/i, /^leftforearm(_\d+)?$/i]],
    ['rElbow', [/^R_Elbow(_\d+)?$/i, /^mixamorig:RightForeArm/i, /^rightforearm(_\d+)?$/i]],
    ['lHand', [/^L_Hand(_\d+)?$/i, /^mixamorig:LeftHand/i, /^lefthand(_\d+)?$/i]],
    ['rHand', [/^R_Hand(_\d+)?$/i, /^mixamorig:RightHand/i, /^righthand(_\d+)?$/i]],
  ];

  // Also detect our articulated crossover / static part nodes (`Body`, `Head`, `ArmL`, `ArmR`, `LegL`, `LegR`)
  const partMap = {};

  modelRoot.updateMatrixWorld(true);
  modelRoot.traverse((obj) => {
    const nm = obj.name || '';
    if (['Body', 'Head', 'ArmL', 'ArmR', 'LegL', 'LegR'].includes(nm) && !obj.isBone) {
      partMap[nm] = {
        node: obj,
        restRotX: obj.rotation.x,
        restRotY: obj.rotation.y,
        restRotZ: obj.rotation.z,
        restPosY: obj.position.y,
      };
    }
    for (const [key, rxList] of patterns) {
      if (byKey[key]) continue;
      if (rxList.some((rx) => rx.test(nm))) {
        const parentQ = new THREE.Quaternion();
        const parentInvQ = new THREE.Quaternion();
        if (obj.parent) {
          obj.parent.getWorldQuaternion(parentQ);
          parentInvQ.copy(parentQ).invert();
        }
        const boneWorldQ = new THREE.Quaternion();
        obj.getWorldQuaternion(boneWorldQ);
        byKey[key] = {
          bone: obj,
          restQ: obj.quaternion.clone(),
          restPos: obj.position.clone(),
          parentQ,
          parentInvQ,
          restWorldQ: boneWorldQ,
        };
      }
    }
  });
  return { bones: byKey, parts: Object.keys(partMap).length >= 3 ? partMap : null };
}

// Smooth character-space rotation conjugated cleanly into bone parent space (with physiological clamp)
function applyCharPose(rec, rx = 0, ry = 0, rz = 0) {
  if (!rec) return;
  const cx = Math.max(-1.65, Math.min(1.65, rx));
  const cy = Math.max(-1.35, Math.min(1.35, ry));
  const cz = Math.max(-1.45, Math.min(1.45, rz));
  _eChar.set(cx, cy, cz, 'YXZ');
  _qChar.setFromEuler(_eChar);
  _qLocal.copy(rec.parentInvQ).multiply(_qChar).multiply(rec.parentQ);
  rec.bone.quaternion.copy(_qLocal).multiply(rec.restQ);
}

function resetCharPose(rec) {
  if (!rec) return;
  rec.bone.quaternion.copy(rec.restQ);
}

// Orient a 3rd-person weapon cleanly forward (+Z in character space!) regardless of bone local axes or scale!
function setRigWeapon(root, gunId) {
  if (!root || !root.userData.weaponMount) return;
  const u = root.userData;
  const mount = u.weaponMount;

  // Special case: Steve carries his real 3D Diamond Sword in 3rd-person right arm!
  if (u.agentId === 'steve' && u.parts?.ArmR) {
    if (!u.steveSwordMounted) {
      u.steveSwordMounted = true;
      const swordAnchor = new THREE.Group();
      swordAnchor.position.set(0.0, -0.58, 0.16);
      swordAnchor.rotation.set(0.35, Math.PI * 0.5, 0.1);
      u.parts.ArmR.node.add(swordAnchor);
      loadSpecialGLTF('weapon_diamond_sword.glb')
        .then((gltf) => {
          const clone = gltf.scene.clone();
          const box = new THREE.Box3().setFromObject(clone);
          const sz = new THREE.Vector3();
          box.getSize(sz);
          const sc = 1.05 / Math.max(0.1, Math.max(sz.x, sz.y, sz.z));
          clone.scale.setScalar(sc);
          clone.position.set(-box.min.x * sc * 0.25, -box.min.y * sc * 0.15, 0);
          swordAnchor.add(clone);
        })
        .catch(() => {});
    }
    return;
  }

  if (!u.showWeapon || !gunId) {
    if (u.currentGunId) {
      mount.clear();
      u.currentGunId = null;
    }
    return;
  }
  if (u.currentGunId === gunId) return;
  u.currentGunId = gunId;
  mount.clear();

  const weap = createFirstPersonWeapon(gunId, null, false);
  // Compute TRUE accumulated world scale of weaponMount so guns NEVER blow up 100x on Kayo/Tejo/Waylay/Chamber!
  root.updateMatrixWorld(true);
  mount.getWorldScale(_vTmp);
  const trueScale = Math.max(0.0005, (_vTmp.x + _vTmp.y + _vTmp.z) / 3);
  const gunWorldScale = 1.08;
  weap.scale.setScalar(gunWorldScale / trueScale);

  // Align gun (-Z muzzle, +Y top) to point straight forward (+Z in character space, +Y up)!
  // Remember weapon is mounted on chest-level tactical weaponAnchor OR rHand!
  // Using body-mounted weaponAnchor synced smoothly to rHand guarantees ZERO crooked/floor-pointing guns!
  if (u.weaponAnchorIsBody) {
    weap.rotation.set(0, Math.PI, 0); // maps gun -Z muzzle -> +Z character forward!
    weap.position.set(0, 0, 0);
  } else if (u.isGLB && u.bones?.rHand) {
    // Rotate from hand bone local space into character forward (+Z)
    mount.getWorldQuaternion(_qWorld);
    // In character space we want gun rotated by PI around Y (so -Z muzzle points along +Z)
    _qDesired.setFromEuler(new THREE.Euler(0, Math.PI, 0));
    weap.quaternion.copy(_qWorld).invert().multiply(_qDesired);
    weap.position.set(0, 0, 0);
  } else {
    weap.position.set(0, -0.32, 0.14);
    weap.rotation.set(0, Math.PI, 0);
  }
  mount.add(weap);
}

// ==================== SMOOTH ANATOMICAL PBR RIGS (FALLBACK WHILE GLB STREAMS) ====================
function createSmoothPBRHumanoid(agent) {
  const c = agent.colors;
  const pbrCloth = new THREE.MeshStandardMaterial({ color: c.primary, roughness: 0.54, metalness: 0.18 });
  const pbrSec = new THREE.MeshStandardMaterial({ color: c.secondary, roughness: 0.58, metalness: 0.25 });
  const pbrAcc = new THREE.MeshStandardMaterial({ color: c.accent, emissive: c.accent, emissiveIntensity: 0.4, roughness: 0.28, metalness: 0.62 });
  const pbrSkin = new THREE.MeshStandardMaterial({ color: c.skin, roughness: 0.58, metalness: 0.04 });
  const pbrHair = new THREE.MeshStandardMaterial({ color: c.hair, roughness: 0.48, metalness: 0.08 });
  const pbrMetal = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.24, metalness: 0.85 });

  const grp = new THREE.Group();
  const makeLeg = (xSign) => {
    const leg = new THREE.Group();
    leg.position.set(xSign * 0.16, 0.88, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.28, 6, 12), pbrSec);
    thigh.position.y = -0.22;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.26, 6, 12), pbrSec);
    shin.position.y = -0.58;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.15, 0.28), pbrCloth);
    boot.position.set(0, -0.80, 0.045);
    leg.add(thigh, shin, boot);
    return leg;
  };
  const leftLeg = makeLeg(1);
  const rightLeg = makeLeg(-1);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 0.65, 14), pbrCloth);
  torso.position.y = 1.28;
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.195, 0.08, 14), pbrMetal);
  belt.position.y = 1.0;

  const head = new THREE.Group();
  head.position.y = 1.82;
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), pbrSkin);
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.192, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), pbrHair);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.06), pbrAcc);
  visor.position.set(0, 0.02, 0.165);
  head.add(cranium, hairCap, visor);

  const makeArm = (xSign) => {
    const arm = new THREE.Group();
    arm.position.set(xSign * 0.32, 1.54, 0);
    const uArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.44, 6, 10), pbrCloth);
    uArm.position.y = -0.24;
    arm.add(uArm);
    return arm;
  };
  const leftArm = makeArm(1);
  const rightArm = makeArm(-1);

  grp.add(leftLeg, rightLeg, torso, belt, head, leftArm, rightArm);
  return { grp, leftLeg, rightLeg, leftArm, rightArm, head };
}

// ==================== VISIBLE 3D STATUS EFFECTS RIG (ALL PLAYERS) ====================
function createStatusEffectRig() {
  const rig = new THREE.Group();

  // 1. Flash / Blind: 2 glowing yellow suns on eyes
  const flashSuns = new THREE.Group();
  const sunMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide });
  for (const sx of [-0.11, 0.11]) {
    const sun = new THREE.Group();
    sun.position.set(sx, 1.74, 0.24);
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.065, 12), sunMat);
    const rays = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.115, 8), sunMat);
    sun.add(core, rays);
    flashSuns.add(sun);
  }
  flashSuns.visible = false;

  // 2. Nearsight (Mù): 2 black circles on eyes
  const nearEyes = new THREE.Group();
  const blkMat = new THREE.MeshBasicMaterial({ color: 0x020617, side: THREE.DoubleSide });
  for (const sx of [-0.11, 0.11]) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.075, 14), blkMat);
    disc.position.set(sx, 1.74, 0.24);
    nearEyes.add(disc);
  }
  nearEyes.visible = false;

  // 3. Fragile (Mong manh): green membrane covering torso/limbs (y=0.12..1.48, excluding head)
  const fragileShell = new THREE.Mesh(
    new THREE.CylinderGeometry(0.48, 0.44, 1.36, 14, 1, false),
    new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  fragileShell.position.y = 0.80;
  fragileShell.visible = false;

  // 4. Stun (Choáng): spinning yellow spiral rings above head
  const stunSpiral = new THREE.Group();
  stunSpiral.position.y = 2.26;
  const spMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
  const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.032, 8, 20), spMat);
  r1.rotation.x = Math.PI / 2;
  const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.026, 8, 16), spMat);
  r2.rotation.x = Math.PI / 2;
  r2.position.y = 0.08;
  stunSpiral.add(r1, r2);
  stunSpiral.visible = false;

  // 5. Root (Trói chân): glowing metallic chains locked around ankles
  const rootChains = new THREE.Group();
  const chMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.8, metalness: 0.8 });
  for (const cy of [0.22, 0.42]) {
    const link = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 8, 18), chMat);
    link.rotation.x = Math.PI / 2;
    link.position.y = cy;
    rootChains.add(link);
  }
  rootChains.visible = false;

  // 6. Slow (Làm chậm): icy snow cuffs covering lower legs/shins
  const slowSnow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.44, 0.50, 0.58, 14, 1, false),
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x7dd3fc,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.68,
      roughness: 0.3,
    })
  );
  slowSnow.position.y = 0.32;
  slowSnow.visible = false;

  // 7. Hinder (Trì Trệ - Waylay): golden prismatic rings & floating light shards orbiting body
  const hinderPrism = new THREE.Group();
  hinderPrism.position.y = 1.05;
  const hRingMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.85 });
  const hRingA = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.024, 8, 28), hRingMat);
  hRingA.rotation.x = Math.PI * 0.42;
  hRingA.rotation.y = 0.35;
  const hRingB = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.022, 8, 28), new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85 }));
  hRingB.rotation.x = -Math.PI * 0.38;
  hRingB.rotation.z = 0.4;
  hinderPrism.add(hRingA, hRingB);
  const shardMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), shardMat);
    shard.position.set(Math.cos(a) * 0.64, (i % 2 === 0 ? 0.22 : -0.22), Math.sin(a) * 0.64);
    hinderPrism.add(shard);
  }
  hinderPrism.visible = false;

  rig.add(flashSuns, nearEyes, fragileShell, stunSpiral, rootChains, slowSnow, hinderPrism);
  rig.userData = { flashSuns, nearEyes, fragileShell, stunSpiral, rootChains, slowSnow, hinderPrism };
  return rig;
}

// ==================== PUBLIC API: createChampionMesh & animateChampionMesh ====================
export function createChampionMesh(agent, team = 'blue', opts = {}) {
  const showWeapon = opts.showWeapon !== false && !agent?.noGun;
  const root = new THREE.Group();
  const ringCol = team === 'blue' ? 0x0ac8b9 : 0xe84057;

  // Soft ground contact shadow disc (makes every champion look grounded with UE5-style depth)
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.15, 2.15),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.76, 0.94, 28),
    new THREE.MeshBasicMaterial({ color: ringCol, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  root.add(ring);

  const shieldBubble = new THREE.Mesh(
    new THREE.SphereGeometry(1.18, 18, 14),
    new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.22, wireframe: true })
  );
  shieldBubble.position.y = 1.15;
  shieldBubble.visible = false;
  root.add(shieldBubble);

  // Recall magic aura ring
  const recallAura = new THREE.Mesh(
    new THREE.CylinderGeometry(1.05, 1.05, 2.4, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  recallAura.position.y = 1.2;
  recallAura.visible = false;
  root.add(recallAura);

  // Visible 3D Status Effects Rig (seen by ALL players on affected champions)
  const ccRig = createStatusEffectRig();
  root.add(ccRig);

  const body = new THREE.Group();
  root.add(body);

  // Dedicated body-space tactical weapon anchor (positioned at chest/hand height, guaranteed horizontal forward +Z!)
  const weaponAnchor = new THREE.Group();
  weaponAnchor.position.set(-0.22, 1.36, 0.36);
  body.add(weaponAnchor);

  const hasGLB = GLB_AVAILABLE_AGENTS.has(agent.id);
  const skipFallback = !!opts.noFallback && hasGLB;
  const fallback = skipFallback ? null : createSmoothPBRHumanoid(agent);
  if (fallback) body.add(fallback.grp);

  root.userData = {
    agentId: agent.id,
    body,
    leftLeg: fallback?.leftLeg || null,
    rightLeg: fallback?.rightLeg || null,
    leftArm: fallback?.leftArm || null,
    rightArm: fallback?.rightArm || null,
    head: fallback?.head || null,
    ring,
    contactShadow,
    shieldBubble,
    recallAura,
    ccRig,
    weaponAnchor,
    weaponMount: weaponAnchor,
    weaponAnchorIsBody: true,
    showWeapon,
    isGLB: false,
    bones: null,
    parts: null,
    normalWrap: null,
    normalBones: null,
    normalParts: null,
    ultWrap: null,
    ultBones: null,
    ultActive: false,
    isTPose: agent.id === 'veto',
    isMixamo: agent.id === 'chamber',
    isDoom: agent.id === 'doomslayer',
    deathProgress: 0,
    landTimer: 0,
    wasInAir: false,
    walkPhase: 0,
    throwPhase: 0,
    meleePhase: 0,
    hitFlashTimer: 0,
    lastHitStamp: -99,
    idlePhase: Math.random() * Math.PI * 2,
    currentGunId: null,
    desiredGunId: 'spectre',
    meshMats: [],
  };

  if (showWeapon) setRigWeapon(root, 'spectre');

  const prepareGLBWrap = (gltf, modelId, isUltGlow = false) => {
    const clone = SkeletonUtils.clone(gltf.scene);
    const alignWrap = new THREE.Group();

    if (FLIP_Y_AGENTS.has(modelId)) {
      clone.rotation.y = Math.PI;
    } else if (ROTATE_Y_BY_AGENT[modelId] !== undefined) {
      clone.rotation.y = ROTATE_Y_BY_AGENT[modelId];
    }
    alignWrap.add(clone);
    alignWrap.updateMatrixWorld(true);

    // Force every SkinnedMesh skeleton update BEFORE measuring bounding box!
    const mats = [];
    const holoColor = opts.hologramColor || null;
    const holoMat = holoColor
      ? new THREE.MeshStandardMaterial({
          color: holoColor,
          emissive: holoColor,
          emissiveIntensity: 0.72,
          roughness: 0.3,
          metalness: 0.15,
          transparent: true,
          opacity: 0.58,
          depthWrite: false,
        })
      : null;
    clone.traverse((obj) => {
      if (obj.isSkinnedMesh) {
        obj.frustumCulled = false;
        if (obj.skeleton) obj.skeleton.update();
      }
      if (obj.isMesh) {
        obj.castShadow = !holoMat;
        obj.receiveShadow = !holoMat;
        if (holoMat) {
          obj.material = holoMat;
          mats.push(holoMat);
        } else if (obj.material) {
          const list = Array.isArray(obj.material) ? obj.material : [obj.material];
          const clonedList = list.map((m) => {
            const cm = m.clone();
            if ('envMapIntensity' in cm) cm.envMapIntensity = 1.35;
            if ('roughness' in cm && cm.metalness > 0.85 && cm.roughness < 0.2) cm.roughness = 0.26;
            if (isUltGlow && 'emissive' in cm) {
              cm.emissive.setHex(0x6d28d9);
              cm.emissiveIntensity = 0.38;
            }
            cm.userData.baseEmissive = cm.emissive ? cm.emissive.getHex() : 0x000000;
            cm.userData.baseEmissiveIntensity = cm.emissiveIntensity ?? 0;
            mats.push(cm);
            return cm;
          });
          obj.material = Array.isArray(obj.material) ? clonedList : clonedList[0];
        }
      }
    });

    // Measure accurate bounds using transformed rest vertices / bones
    alignWrap.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const vPos = new THREE.Vector3();
    clone.traverse((obj) => {
      if (obj.isMesh && obj.geometry?.attributes?.position) {
        const posAttr = obj.geometry.attributes.position;
        obj.updateWorldMatrix(true, false);
        const step = Math.max(1, Math.floor(posAttr.count / 1200));
        for (let i = 0; i < posAttr.count; i += step) {
          if (obj.isSkinnedMesh && obj.getVertexPosition) {
            obj.getVertexPosition(i, vPos).applyMatrix4(obj.matrixWorld);
          } else {
            vPos.fromBufferAttribute(posAttr, i).applyMatrix4(obj.matrixWorld);
          }
          box.expandByPoint(vPos);
        }
      }
    });

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const targetHeight = isUltGlow ? 2.24 : (TARGET_HEIGHT_BY_AGENT[modelId] || 2.05);
    const scale = targetHeight / Math.max(0.1, size.y);
    alignWrap.scale.setScalar(scale);
    alignWrap.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    alignWrap.updateMatrixWorld(true);

    const { bones, parts } = findCharacterBones(alignWrap);
    return { alignWrap, bones, parts, scale, mats };
  };

  if (hasGLB) {
    loadAgentGLTF(agent.id)
      .then((gltf) => {
        const { alignWrap, bones, parts, mats } = prepareGLBWrap(gltf, agent.id, false);
        if (fallback?.grp) body.remove(fallback.grp);
        body.add(alignWrap);

        root.userData.isGLB = true;
        root.userData.bones = Object.keys(bones).length >= 5 ? bones : null;
        root.userData.parts = parts;
        root.userData.normalWrap = alignWrap;
        root.userData.normalBones = root.userData.bones;
        root.userData.normalParts = parts;
        root.userData.meshMats = mats;
        root.userData.currentGunId = null;

        if (root.userData.ultWrap) {
          body.add(root.userData.ultWrap);
        }

        // Re-sync weapon (or Steve's Diamond Sword)
        setRigWeapon(root, root.userData.desiredGunId || 'spectre');
      })
      .catch(() => {});

    if (agent.id === 'veto') {
      loadAgentGLTF('veto_ult')
        .then((ultGltf) => {
          const { alignWrap: uWrap, bones: uBones } = prepareGLBWrap(ultGltf, 'veto', true);
          uWrap.visible = !!root.userData.ultActive;
          root.userData.ultWrap = uWrap;
          root.userData.ultBones = uBones;
          if (root.userData.normalWrap) {
            body.add(uWrap);
          }
        })
        .catch(() => {});
    }
  }

  return root;
}

export function animateChampionMesh(mesh, dt, state) {
  if (!mesh || !mesh.userData.body) return;
  const u = mesh.userData;

  if (u.normalWrap && u.ultWrap) {
    const wantUlt = !!state.ultFormActive;
    if (wantUlt !== u.ultActive) {
      u.ultActive = wantUlt;
      u.normalWrap.visible = !wantUlt;
      u.ultWrap.visible = wantUlt;
      u.bones = wantUlt ? u.ultBones : u.normalBones;
    }
  }

  if (state.showWeapon !== undefined) {
    u.showWeapon = !!state.showWeapon;
  }
  if (!u.showWeapon) {
    setRigWeapon(mesh, null);
  } else if (state.gunId) {
    u.desiredGunId = state.gunId;
    setRigWeapon(mesh, state.gunId);
  }

  // Hit-react flash + torso flinch
  if (state.hitStamp && state.hitStamp !== u.lastHitStamp) {
    u.lastHitStamp = state.hitStamp;
    u.hitFlashTimer = 0.16;
  }
  if (u.hitFlashTimer > 0) {
    u.hitFlashTimer = Math.max(0, u.hitFlashTimer - dt);
    const f = u.hitFlashTimer / 0.16;
    for (const m of u.meshMats || []) {
      if (m.emissive) {
        m.emissive.setHex(f > 0.05 ? 0xff4d4d : m.userData.baseEmissive);
        m.emissiveIntensity = f > 0.05 ? f * 0.55 : m.userData.baseEmissiveIntensity;
      }
    }
  }

  if (u.shieldBubble) {
    u.shieldBubble.visible = !!state.alive && (!!state.hasShield || !!state.stasis);
    if (u.shieldBubble.visible) {
      u.shieldBubble.material.color.setHex(state.stasis ? 0xfacc15 : 0xf8fafc);
      u.shieldBubble.rotation.y += dt * 1.6;
    }
  }
  if (u.recallAura) {
    u.recallAura.visible = !!state.alive && !!state.recalling;
    if (u.recallAura.visible) {
      u.recallAura.rotation.y += dt * 3.5;
    }
  }
  if (u.ccRig) {
    const cf = state.ccFlags || {};
    const alive = !!state.alive;
    const ud = u.ccRig.userData;
    ud.flashSuns.visible = alive && !!cf.blind;
    ud.nearEyes.visible = alive && !!cf.nearsight;
    ud.fragileShell.visible = alive && !!cf.fragile;
    ud.stunSpiral.visible = alive && !!cf.stun;
    ud.rootChains.visible = alive && !!cf.root;
    ud.slowSnow.visible = alive && !!cf.slow;
    if (ud.hinderPrism) {
      ud.hinderPrism.visible = alive && !!cf.hinder;
      if (ud.hinderPrism.visible) ud.hinderPrism.rotation.y += dt * 3.2;
    }
    if (ud.flashSuns.visible) ud.flashSuns.children.forEach((s) => { s.rotation.z += dt * 4.0; });
    if (ud.stunSpiral.visible) ud.stunSpiral.rotation.y += dt * 5.5;
  }

  mesh.visible = state.visible !== false;

  if (u.wasInAir && !state.inAir && state.alive) {
    u.landTimer = 0.22;
  }
  u.wasInAir = !!state.inAir;
  if (u.landTimer > 0) u.landTimer = Math.max(0, u.landTimer - dt);

  if (!state.alive) {
    u.deathProgress = Math.min(1, u.deathProgress + dt * 2.6);
  } else {
    u.deathProgress = Math.max(0, u.deathProgress - dt * 4.5);
  }

  const dP = u.deathProgress;
  if (dP > 0.01) {
    u.body.rotation.x = -dP * (Math.PI * 0.48);
    u.body.rotation.z = dP * 0.15;
    u.body.position.y = dP * 0.18;
    if (u.weaponAnchor) u.weaponAnchor.visible = false;
    if (u.isGLB && u.bones) {
      const b = u.bones;
      applyCharPose(b.lKnee, dP * 0.65, 0, 0);
      applyCharPose(b.rKnee, dP * 0.50, 0, 0);
      applyCharPose(b.lShoulder, 0, 0, dP * 0.45);
      applyCharPose(b.rShoulder, 0, 0, -dP * 0.45);
      applyCharPose(b.head, -dP * 0.25, 0, 0);
    } else if (u.parts) {
      const p = u.parts;
      if (p.ArmL) p.ArmL.node.rotation.z = p.ArmL.restRotZ + dP * 0.8;
      if (p.ArmR) p.ArmR.node.rotation.z = p.ArmR.restRotZ - dP * 0.8;
    }
    return;
  }

  const flinch = u.hitFlashTimer > 0 ? Math.sin((u.hitFlashTimer / 0.16) * Math.PI) * 0.12 : 0;
  u.body.rotation.x = -flinch;
  u.body.rotation.z = 0;
  u.body.position.y = 0;

  u.idlePhase += dt * 2.5;
  if (state.throwing) u.throwPhase = Math.min(1, u.throwPhase + dt * 6.0);
  else u.throwPhase = Math.max(0, u.throwPhase - dt * 6.0);
  const throwSwing = Math.sin(u.throwPhase * Math.PI);

  if (state.meleeSwing) u.meleePhase = Math.min(1, u.meleePhase + dt * 7.5);
  else u.meleePhase = Math.max(0, u.meleePhase - dt * 7.0);
  const meleeArc = Math.sin(u.meleePhase * Math.PI);

  const isReload = !!state.reloading;
  const isShooting = !!state.shooting;
  const recoil = isShooting ? Math.sin(u.idlePhase * 16) * 0.06 + 0.06 : 0;

  // Position 3rd-person tactical weapon anchor cleanly in front of chest, aligned horizontally forward!
  if (u.weaponAnchor) {
    u.weaponAnchor.visible = u.showWeapon && state.alive;
    if (u.weaponAnchor.visible) {
      const bobY = state.moving ? Math.abs(Math.sin(u.walkPhase)) * 0.045 : Math.sin(u.idlePhase) * 0.015;
      const swayX = state.moving ? Math.cos(u.walkPhase) * 0.025 : 0;
      const reloadTilt = isReload ? 0.55 : 0;
      const reloadDip = isReload ? -0.14 : 0;
      u.weaponAnchor.position.set(
        -0.19 + swayX,
        1.34 + bobY + reloadDip + recoil * 0.18,
        0.38 - recoil * 0.45
      );
      u.weaponAnchor.rotation.set(
        -recoil * 0.65 - (isReload ? 0.35 : 0),
        0.04,
        reloadTilt
      );
    }
  }

  // ==================== PATH A: SKINNED GLB CHAMPIONS (29 VALORANT + DOOM SLAYER) ====================
  if (u.isGLB && u.bones) {
    const b = u.bones;
    const tShOff = u.isTPose ? 0.82 : 0;
    const breath = Math.sin(u.idlePhase) * 0.028;

    // Recall channeling levitation
    if (state.recalling) {
      u.body.position.y = 0.18 + Math.sin(u.idlePhase * 2.2) * 0.08;
      applyCharPose(b.spine1, -0.06, 0, 0);
      applyCharPose(b.spine2, 0, Math.sin(u.idlePhase) * 0.1, 0);
      applyCharPose(b.head, -0.14, 0, 0);
      applyCharPose(b.lHip, -0.18, 0, 0.08);
      applyCharPose(b.rHip, -0.18, 0, -0.08);
      applyCharPose(b.lKnee, 0.35, 0, 0);
      applyCharPose(b.rKnee, 0.35, 0, 0);
      applyCharPose(b.lShoulder, -0.55, -0.25, 0.25 + tShOff);
      applyCharPose(b.rShoulder, -0.55, 0.25, -0.25 - tShOff);
      resetCharPose(b.lElbow);
      resetCharPose(b.rElbow);
      return;
    }

    // Two-handed tactical weapon holding arm pose (keeps arms naturally cradling the chest weaponAnchor!)
    const applyWeaponArms = (runSwingL = 0, runSwingR = 0) => {
      if (!u.showWeapon) {
        if (tShOff > 0) {
          applyCharPose(b.rShoulder, runSwingR * 0.24, 0, -tShOff);
          applyCharPose(b.lShoulder, runSwingL * 0.24 - throwSwing * 0.55, 0, tShOff);
        } else {
          applyCharPose(b.rShoulder, runSwingR * 0.26, 0, 0);
          applyCharPose(b.lShoulder, runSwingL * 0.26 - throwSwing * 0.55, 0, 0);
        }
        resetCharPose(b.rElbow);
        resetCharPose(b.lElbow);
        resetCharPose(b.lClav);
        resetCharPose(b.rClav);
        return;
      }
      // Subtle clavicle assist prevents shoulder-pad stretching!
      applyCharPose(b.rClav, -0.08, 0.06, 0);
      applyCharPose(b.lClav, -0.08, -0.10, 0);

      // Right arm raised forward holding grip/trigger (keep elbows in bind crease so twist bones NEVER stretch on Jett/Neon/Reyna!)
      applyCharPose(
        b.rShoulder,
        -0.74 - recoil * 0.65 + breath + runSwingR * 0.06,
        0.24,
        -0.12 - tShOff
      );
      resetCharPose(b.rElbow);

      // Left arm reaching forward & across to support forend (or dropping during reload / throwing ability)
      const leftThrow = throwSwing * 0.62;
      const leftReload = isReload ? Math.sin(u.idlePhase * 4.5) * 0.35 + 0.25 : 0;
      applyCharPose(
        b.lShoulder,
        -0.70 - leftThrow + leftReload + breath + runSwingL * 0.06,
        -0.44,
        0.12 + tShOff
      );
      resetCharPose(b.lElbow);
    };

    if (state.inAir) {
      const rise = Math.max(-1, Math.min(1, (state.velY || 0) / 8));
      applyCharPose(b.lHip, -0.52 - rise * 0.14, 0, 0);
      applyCharPose(b.rHip, -0.28 - rise * 0.10, 0, 0);
      applyCharPose(b.lKnee, 0.92, 0, 0);
      applyCharPose(b.rKnee, 0.62, 0, 0);
      applyCharPose(b.lFoot, 0.18, 0, 0);
      applyCharPose(b.rFoot, 0.18, 0, 0);
      applyCharPose(b.spine1, 0.14, 0, 0);
      applyCharPose(b.spine2, 0.06, throwSwing * 0.25, 0);
      applyCharPose(b.head, -0.08, 0, 0);
      applyWeaponArms(0, 0);
    } else if (state.moving) {
      u.walkPhase += dt * 11.2;
      const w = u.walkPhase;
      const lSwing = Math.sin(w);
      const rSwing = Math.sin(w + Math.PI);

      // Clean athletic stride (clamped knee/foot angles so boots NEVER deform!)
      applyCharPose(b.lHip, -lSwing * 0.56, 0, 0);
      applyCharPose(b.rHip, -rSwing * 0.56, 0, 0);
      applyCharPose(b.lKnee, Math.max(0.06, -lSwing * 0.78 + 0.32), 0, 0);
      applyCharPose(b.rKnee, Math.max(0.06, -rSwing * 0.78 + 0.32), 0, 0);
      applyCharPose(b.lFoot, lSwing * 0.12, 0, 0);
      applyCharPose(b.rFoot, rSwing * 0.12, 0, 0);

      u.body.position.y = Math.abs(Math.sin(w)) * 0.065;
      applyCharPose(b.spine1, 0.13 + flinch, 0, 0);
      applyCharPose(b.spine2, 0.04, lSwing * 0.08 + throwSwing * 0.22, 0);
      applyCharPose(b.head, -0.08, 0, 0);
      applyWeaponArms(lSwing, rSwing);
    } else {
      const squash = u.landTimer > 0 ? Math.sin((u.landTimer / 0.22) * Math.PI) * 0.22 : 0;
      u.body.position.y = -squash * 0.22;

      applyCharPose(b.lHip, -squash * 0.52, 0, 0);
      applyCharPose(b.rHip, -squash * 0.52, 0, 0);
      applyCharPose(b.lKnee, squash * 0.98, 0, 0);
      applyCharPose(b.rKnee, squash * 0.98, 0, 0);
      resetCharPose(b.lFoot);
      resetCharPose(b.rFoot);

      applyCharPose(b.spine1, breath + squash * 0.16 - recoil * 0.25, 0, 0);
      applyCharPose(b.spine2, 0, Math.sin(u.idlePhase * 0.55) * 0.04 + throwSwing * 0.22, 0);
      applyCharPose(b.head, 0, Math.sin(u.idlePhase * 0.42) * 0.08, 0);
      applyWeaponArms(0, 0);
    }
    return;
  }

  // ==================== PATH B: ARTICULATED CROSSOVERS (Steve, Mario, Freddy, Kirby) ====================
  if (u.isGLB && u.parts) {
    const p = u.parts;
    const breath = Math.sin(u.idlePhase) * 0.04;
    if (state.moving) u.walkPhase += dt * 11.2;
    const w = u.walkPhase;
    const lSwing = state.moving ? Math.sin(w) : 0;
    const rSwing = state.moving ? Math.sin(w + Math.PI) : 0;

    if (state.recalling) {
      u.body.position.y = 0.2 + Math.sin(u.idlePhase * 2.5) * 0.08;
      if (p.ArmL) p.ArmL.node.rotation.z = p.ArmL.restRotZ + 0.9;
      if (p.ArmR) p.ArmR.node.rotation.z = p.ArmR.restRotZ - 0.9;
      return;
    }

    if (state.inAir) {
      if (p.LegL) p.LegL.node.rotation.x = p.LegL.restRotX - 0.55;
      if (p.LegR) p.LegR.node.rotation.x = p.LegR.restRotX + 0.25;
      if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.restRotX - 0.75;
      if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.restRotX - 0.95;
    } else {
      u.body.position.y = state.moving ? Math.abs(Math.sin(w)) * 0.08 : 0;
      if (p.Body) p.Body.node.position.y = p.Body.restPosY + breath * 0.35;
      if (p.Head) p.Head.node.rotation.y = p.Head.restRotY + Math.sin(u.idlePhase * 0.5) * 0.12;
      if (p.LegL) p.LegL.node.rotation.x = p.LegL.restRotX + lSwing * 0.62;
      if (p.LegR) p.LegR.node.rotation.x = p.LegR.restRotX + rSwing * 0.62;

      if (u.showWeapon) {
        if (p.ArmR) {
          p.ArmR.node.rotation.x = p.ArmR.restRotX - 1.18 - recoil * 0.6;
          p.ArmR.node.rotation.y = p.ArmR.restRotY + 0.16;
          p.ArmR.node.rotation.z = p.ArmR.restRotZ;
        }
        if (p.ArmL) {
          p.ArmL.node.rotation.x = p.ArmL.restRotX - 1.08 - throwSwing * 0.5;
          p.ArmL.node.rotation.y = p.ArmL.restRotY - 0.34;
          p.ArmL.node.rotation.z = p.ArmL.restRotZ;
        }
      } else {
        // Unique interactive crossover attack animations: Steve sword cleave, Freddy claw swipe, Mario punch, Kirby orb burst!
        const atkSwing = meleeArc * 1.45 + (isShooting ? 0.65 : 0);
        if (p.ArmR) {
          p.ArmR.node.rotation.x = p.ArmR.restRotX + rSwing * 0.52 - atkSwing;
          p.ArmR.node.rotation.z = p.ArmR.restRotZ - meleeArc * 0.38;
        }
        if (p.ArmL) {
          p.ArmL.node.rotation.x = p.ArmL.restRotX + lSwing * 0.52 - throwSwing * 0.95;
          p.ArmL.node.rotation.z = p.ArmL.restRotZ + breath * 0.6;
        }
      }
    }
    return;
  }

  // ==================== PATH C: FALLBACK PROCEDURAL RIG ====================
  if (!u.leftLeg || !u.rightLeg || !u.leftArm || !u.rightArm) return;
  if (state.inAir) {
    u.leftLeg.rotation.x = -0.55;
    u.rightLeg.rotation.x = -0.25;
    u.leftArm.rotation.x = -1.1;
    u.rightArm.rotation.x = -1.35;
  } else if (state.moving) {
    u.walkPhase += dt * 11;
    const swing = Math.sin(u.walkPhase) * 0.55;
    u.leftLeg.rotation.x = swing;
    u.rightLeg.rotation.x = -swing;
    u.leftArm.rotation.x = -swing * 0.6;
    u.rightArm.rotation.x = (u.showWeapon ? -1.1 : 0) + swing * 0.15;
  } else {
    u.leftLeg.rotation.x *= 0.8;
    u.rightLeg.rotation.x *= 0.8;
    u.leftArm.rotation.x *= 0.8;
    u.rightArm.rotation.x = u.showWeapon ? -1.1 : 0;
  }
}
