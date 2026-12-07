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
const specialGltfParsedCache = new Map();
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
  const p = loadCachedGLTF(url)
    .then((gltf) => {
      specialGltfParsedCache.set(fileName, gltf);
      return gltf;
    })
    .catch((err) => {
      specialGlbCache.delete(fileName);
      throw err;
    });
  specialGlbCache.set(fileName, p);
  return p;
}

export function preloadAgentGLB(agentId) {
  if (agentId === 'gekko') {
    loadGekkoWingmanMesh(false).catch(() => null);
    loadGekkoWingmanMesh(true).catch(() => null);
    loadGekkoDizzyMesh(false).catch(() => null);
    loadGekkoDizzyMesh(true).catch(() => null);
    loadSpecialGLTF('gekko/thrash.glb').catch(() => null);
  }
  if (agentId === 'chamber') {
    loadTourDeForceMesh().catch(() => null);
  }
  if (agentId === 'killjoy') {
    loadKilljoyTurretGLB().catch(() => null);
  }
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
    loadSpecialGLTF('vision_ward.glb').catch(() => null),
    loadTourDeForceMesh().catch(() => null),
    loadGekkoWingmanMesh(false).catch(() => null),
    loadGekkoWingmanMesh(true).catch(() => null),
    loadGekkoDizzyMesh(false).catch(() => null),
    loadGekkoDizzyMesh(true).catch(() => null),
    loadSpecialGLTF('gekko/thrash.glb').catch(() => null),
    loadKilljoyTurretGLB().catch(() => null),
  ]);
}

export function loadTourDeForceMesh() {
  return getCachedSpecialProp('chamber_tour_de_force', 'chamber/tour_de_force.glb', (gltf) => {
    const clone = SkeletonUtils.clone(gltf.scene);
    clone.rotation.y = -Math.PI / 2;
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    const sz = new THREE.Vector3();
    box.getSize(sz);
    const sc = 1.24 / Math.max(0.1, sz.z);
    const offsetZ = 0.25 - box.max.z * sc;
    const wrap = new THREE.Group();
    clone.scale.setScalar(sc);
    clone.position.set(0, -0.014, offsetZ);
    clone.traverse((o) => {
      if (o.isMesh) {
        o.frustumCulled = false;
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => {
            if ('envMapIntensity' in m) m.envMapIntensity = 1.45;
            if ('roughness' in m) m.roughness = Math.min(0.55, m.roughness ?? 0.35);
          });
        }
      }
    });
    wrap.add(clone);
    wrap.updateMatrixWorld(true);
    const normBox = new THREE.Box3().setFromObject(wrap);
    wrap.userData.muzzleLocalPos = new THREE.Vector3(0, 0.020, normBox.min.z - 0.005);
    wrap.userData.preserveSharedAssets = true;
    return wrap;
  });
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

function buildNormalizedGekkoStatic(gltf, { targetSize = 1.0, groundBottom = false, rotY = 0, rotX = 0, rotZ = 0 } = {}) {
  const clone = SkeletonUtils.clone(gltf.scene);
  clone.rotation.set(rotX, rotY, rotZ);
  clone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(clone);
  const sz = new THREE.Vector3();
  const ctr = new THREE.Vector3();
  box.getSize(sz);
  box.getCenter(ctr);
  const sc = targetSize / Math.max(0.01, sz.x, sz.y, sz.z);
  clone.scale.setScalar(sc);
  clone.position.set(-ctr.x * sc, groundBottom ? -box.min.y * sc : -ctr.y * sc, -ctr.z * sc);
  clone.userData.preserveSharedAssets = true;
  return clone;
}

function buildAnimatedGekkoThrash(gltf, { targetSize = 1.45, groundBottom = true, rotY = 0, rotX = 0, clipName = 'Walk Forward In Place' } = {}) {
  const clone = SkeletonUtils.clone(gltf.scene);
  clone.rotation.set(rotX, rotY, 0);
  clone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(clone);
  const sz = new THREE.Vector3();
  const ctr = new THREE.Vector3();
  box.getSize(sz);
  box.getCenter(ctr);
  const sc = targetSize / Math.max(0.01, sz.x, sz.y, sz.z);
  clone.scale.setScalar(sc);
  clone.position.set(-ctr.x * sc, groundBottom ? -box.min.y * sc : -ctr.y * sc, -ctr.z * sc);

  const root = new THREE.Group();
  root.add(clone);
  root.userData.preserveSharedAssets = true;

  const clips = gltf.animations || [];
  if (clips.length > 0) {
    const mixer = new THREE.AnimationMixer(clone);
    const clip = clips.find((c) => c.name === clipName) || clips.find((c) => /walk/i.test(c.name)) || clips[0];
    if (clip) {
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.play();
      mixer.update(0.01);
    }
    root.userData.mixer = mixer;
    root.userData.clips = clips;
  }
  return root;
}

export function loadGekkoWingmanMesh(isFirstPerson = false) {
  const key = isFirstPerson ? 'gekko_wingman_fp' : 'gekko_wingman_world';
  return getCachedSpecialProp(key, 'gekko/wingman.glb', (gltf) =>
    buildNormalizedGekkoStatic(gltf, {
      targetSize: isFirstPerson ? 0.22 : 1.15,
      groundBottom: !isFirstPerson,
      rotY: isFirstPerson ? Math.PI : -Math.PI / 2,
    })
  );
}

export function loadGekkoDizzyMesh(isFirstPerson = false) {
  const key = isFirstPerson ? 'gekko_dizzy_fp' : 'gekko_dizzy_world';
  return getCachedSpecialProp(key, 'gekko/dizzy.glb', (gltf) =>
    buildNormalizedGekkoStatic(gltf, {
      targetSize: isFirstPerson ? 0.20 : 0.95,
      groundBottom: false,
      rotY: isFirstPerson ? Math.PI : -Math.PI / 2,
    })
  );
}

function getGekkoThrashOpts(isFirstPerson = false) {
  return {
    targetSize: isFirstPerson ? 0.22 : 1.45,
    groundBottom: !isFirstPerson,
    rotY: isFirstPerson ? 0.4 : 0,
    clipName: 'Walk Forward In Place',
  };
}

export function loadGekkoThrashMesh(isFirstPerson = false) {
  const opts = getGekkoThrashOpts(isFirstPerson);
  const cachedGltf = specialGltfParsedCache.get('gekko/thrash.glb');
  if (cachedGltf) {
    return Promise.resolve(buildAnimatedGekkoThrash(cachedGltf, opts));
  }
  return loadSpecialGLTF('gekko/thrash.glb').then((gltf) => buildAnimatedGekkoThrash(gltf, opts));
}

export function attachGekkoCreatureMesh(targetGroup, petType, fallbackGroup = null, isFirstPerson = false, mixerTarget = null) {
  const applyMesh = (inst) => {
    if (fallbackGroup) fallbackGroup.visible = false;
    inst.userData.preserveSharedAssets = true;
    targetGroup.add(inst);
    if (inst.userData?.mixer) {
      targetGroup.userData.mixer = inst.userData.mixer;
      if (mixerTarget) mixerTarget.userData.mixer = inst.userData.mixer;
    }
    if (!isFirstPerson) {
      targetGroup.userData.legs = null;
      targetGroup.userData.wings = null;
      targetGroup.userData.tail = null;
    }
  };

  if (petType === 'gekko_wingman') {
    const key = isFirstPerson ? 'gekko_wingman_fp' : 'gekko_wingman_world';
    if (specialPropProtoCache.has(key)) {
      applyMesh(SkeletonUtils.clone(specialPropProtoCache.get(key)));
      return;
    }
    loadGekkoWingmanMesh(isFirstPerson).then(applyMesh).catch(() => {});
  } else if (petType === 'gekko_dizzy') {
    const key = isFirstPerson ? 'gekko_dizzy_fp' : 'gekko_dizzy_world';
    if (specialPropProtoCache.has(key)) {
      applyMesh(SkeletonUtils.clone(specialPropProtoCache.get(key)));
      return;
    }
    loadGekkoDizzyMesh(isFirstPerson).then(applyMesh).catch(() => {});
  } else if (petType === 'gekko_thrash') {
    const opts = getGekkoThrashOpts(isFirstPerson);
    const cachedGltf = specialGltfParsedCache.get('gekko/thrash.glb');
    if (cachedGltf) {
      applyMesh(buildAnimatedGekkoThrash(cachedGltf, opts));
      return;
    }
    loadGekkoThrashMesh(isFirstPerson).then(applyMesh).catch(() => {});
  }
}

export function loadControlWardMesh() {
  return loadSpecialGLTF('vision_ward.glb');
}

export function getCachedControlWardGLTF() {
  return specialGltfParsedCache.get('vision_ward.glb') || null;
}

export function buildControlWardInstance(gltf, team = 'blue') {
  if (!gltf?.scene) return null;
  const clone = SkeletonUtils.clone(gltf.scene);
  const isBlue = team !== 'red';
  const tintColor = new THREE.Color(isBlue ? 0x38bdf8 : 0xfb7185);

  clone.traverse((obj) => {
    if (obj.isSkinnedMesh) {
      obj.frustumCulled = false;
      if (obj.skeleton) obj.skeleton.update();
    }
    if (obj.isMesh) {
      obj.frustumCulled = false;
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.material) {
        const list = Array.isArray(obj.material) ? obj.material : [obj.material];
        const clonedList = list.map((m) => {
          if (!m) return m;
          const cm = m.clone();
          if (cm.color) cm.color.lerp(tintColor, 0.24);
          if ('envMapIntensity' in cm) cm.envMapIntensity = 1.2;
          return cm;
        });
        obj.material = Array.isArray(obj.material) ? clonedList : clonedList[0];
      }
    }
  });

  clone.updateMatrixWorld(true);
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
  if (box.isEmpty()) {
    box.setFromObject(clone);
  }

  const sz = new THREE.Vector3();
  const ctr = new THREE.Vector3();
  box.getSize(sz);
  box.getCenter(ctr);
  const sc = 1.35 / Math.max(0.01, sz.y);
  clone.scale.setScalar(sc);
  clone.position.set(-ctr.x * sc, -box.min.y * sc, -ctr.z * sc);
  clone.updateMatrixWorld(true);

  const inst = new THREE.Group();
  inst.add(clone);
  inst.userData.preserveSharedAssets = true;

  const clips = gltf.animations || [];
  if (clips.length > 0) {
    const idleClip = clips.find((c) => c.name === 'Idle1') || clips.find((c) => /idle/i.test(c.name));
    if (idleClip) {
      const mixer = new THREE.AnimationMixer(clone);
      const action = mixer.clipAction(idleClip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.play();
      mixer.update(0.01);
      inst.userData.mixer = mixer;
    }
  }

  return inst;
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
    basePos: [0.215, -0.180, -0.42],
    adsPos: [0.0, -0.140, -0.28],
    baseRot: [0.008, 0.036, -0.008],
    rGrip: [-0.010, -0.060, -0.055],
    lHand: [-0.004, -0.056, -0.34],
    handsOffset: [0, 0, 0],
    handsScale: 1.0,
  },
};

export const AGENT_FP_HAND_STYLES = {
  breach: {
    skinHex: 0xe6b89c, sleevePrimaryHex: 0xc2410c, sleeveSecondaryHex: 0x3b2314,
    gloveHex: 0x9a3412, accentHex: 0xfacc15, sleeveStyle: 'hydraulic', gloveType: 'robot_claw',
  },
  clove: {
    skinHex: 0xf1d2c2, sleevePrimaryHex: 0xdb2777, sleeveSecondaryHex: 0x3b0764,
    gloveHex: 0x2e1065, accentHex: 0x38bdf8, sleeveStyle: 'hoodie', gloveType: 'fingerless',
  },
  phoenix: {
    skinHex: 0x8d5524, sleevePrimaryHex: 0x1e293b, sleeveSecondaryHex: 0xf97316,
    gloveHex: 0x18181b, accentHex: 0xfde047, sleeveStyle: 'tactical', gloveType: 'fingerless',
  },
  veto: {
    skinHex: 0x6b4226, sleevePrimaryHex: 0x3b1764, sleeveSecondaryHex: 0x18181b,
    gloveHex: 0x1e1b2e, accentHex: 0x22d3ee, sleeveStyle: 'armor_plate', gloveType: 'fingerless', veinHex: 0x22d3ee,
  },
  kayo: {
    skinHex: 0x64748b, sleevePrimaryHex: 0x475569, sleeveSecondaryHex: 0x1e293b,
    gloveHex: 0x334155, accentHex: 0x38bdf8, sleeveStyle: 'robotic', gloveType: 'robot_claw',
  },
  harbor: {
    skinHex: 0xa1623b, sleevePrimaryHex: 0x0369a1, sleeveSecondaryHex: 0x0f172a,
    gloveHex: 0x1e293b, accentHex: 0x5eead4, sleeveStyle: 'armor_plate', gloveType: 'fingerless', cuffHex: 0xeab308,
  },
  steve: {
    skinHex: 0xc68642, sleevePrimaryHex: 0x06b6d4, sleeveSecondaryHex: 0x0891b2,
    gloveHex: 0xc68642, accentHex: 0x22d3ee, sleeveStyle: 'blocky', gloveType: 'bare_hand',
  },
  brimstone: {
    skinHex: 0xd9a077, sleevePrimaryHex: 0xea580c, sleeveSecondaryHex: 0x1e293b,
    gloveHex: 0x1f2937, accentHex: 0xf97316, sleeveStyle: 'armor_plate', gloveType: 'fingerless',
  },
  chamber: {
    skinHex: 0xf3d4be, sleevePrimaryHex: 0x1e293b, sleeveSecondaryHex: 0xf8fafc,
    gloveHex: 0xf3d4be, accentHex: 0xeab308, sleeveStyle: 'suit_cuff', gloveType: 'bare_hand', cuffHex: 0xf8fafc, watchHex: 0xeab308,
  },
  iso: {
    skinHex: 0xf1d2be, sleevePrimaryHex: 0x4c1d95, sleeveSecondaryHex: 0x0f172a,
    gloveHex: 0x1e1b4b, accentHex: 0x22d3ee, sleeveStyle: 'tactical', gloveType: 'fingerless',
  },
  raze: {
    skinHex: 0xc68642, sleevePrimaryHex: 0xf97316, sleeveSecondaryHex: 0x0f766e,
    gloveHex: 0x1e293b, accentHex: 0xfacc15, sleeveStyle: 'tactical', gloveType: 'fingerless',
  },
  reyna: {
    skinHex: 0xc68642, sleevePrimaryHex: 0x581c87, sleeveSecondaryHex: 0x1e1b4b,
    gloveHex: 0x2e1065, accentHex: 0xf43f5e, sleeveStyle: 'tactical', gloveType: 'fingerless',
  },
  sova: {
    skinHex: 0xf3d4be, sleevePrimaryHex: 0x1e3a8a, sleeveSecondaryHex: 0x334155,
    gloveHex: 0x1e293b, accentHex: 0x38bdf8, sleeveStyle: 'hoodie', gloveType: 'fingerless', furTrimHex: 0xd6d3d1, goldTrimHex: 0xeab308,
  },
  sage: {
    skinHex: 0xf3d4be, sleevePrimaryHex: 0x0f766e, sleeveSecondaryHex: 0xf1f5f9,
    gloveHex: 0x134e4a, accentHex: 0x5eead4, sleeveStyle: 'hoodie', gloveType: 'fingerless',
  },
  skye: {
    skinHex: 0xf1d2be, sleevePrimaryHex: 0x15803d, sleeveSecondaryHex: 0x78350f,
    gloveHex: 0x3f2e21, accentHex: 0x84cc16, sleeveStyle: 'tactical', gloveType: 'fingerless',
  },
  gekko: {
    skinHex: 0xe6b89c, sleevePrimaryHex: 0x65a30d, sleeveSecondaryHex: 0x1e293b,
    gloveHex: 0x1e293b, accentHex: 0xc084fc, sleeveStyle: 'tactical', gloveType: 'fingerless',
  },
  fade: {
    skinHex: 0xe6b89c, sleevePrimaryHex: 0x1e293b, sleeveSecondaryHex: 0x450a0a,
    gloveHex: 0x0f172a, accentHex: 0x38bdf8, sleeveStyle: 'hoodie', gloveType: 'fingerless',
  },
  miks: {
    skinHex: 0xf3d4be, sleevePrimaryHex: 0x0891b2, sleeveSecondaryHex: 0x1e1b4b,
    gloveHex: 0x0f172a, accentHex: 0x4ade80, sleeveStyle: 'tactical', gloveType: 'fingerless',
  },
  kirby: {
    skinHex: 0xffb3c8, sleevePrimaryHex: 0xf472b6, sleeveSecondaryHex: 0xef4444,
    gloveHex: 0xffb3c8, accentHex: 0xfacc15, sleeveStyle: 'bare_forearm', gloveType: 'bare_hand',
  },
  astra: {
    skinHex: 0x5c3a21, sleevePrimaryHex: 0x581c87, sleeveSecondaryHex: 0x1e1b4b,
    gloveHex: 0x5c3a21, accentHex: 0xfacc15, sleeveStyle: 'bare_forearm', gloveType: 'bare_hand', cuffHex: 0xfacc15,
  },
  viper: {
    skinHex: 0xf1d2be, sleevePrimaryHex: 0x14532d, sleeveSecondaryHex: 0x090d12,
    gloveHex: 0x0f291e, accentHex: 0x4ade80, sleeveStyle: 'tactical', gloveType: 'full_glove',
  },
  killjoy: {
    skinHex: 0xf3d4be, sleevePrimaryHex: 0xeab308, sleeveSecondaryHex: 0x1e293b,
    gloveHex: 0x1e293b, accentHex: 0xa855f7, sleeveStyle: 'tactical', gloveType: 'fingerless',
  },
  deadlock: {
    skinHex: 0xf3d4be, sleevePrimaryHex: 0x64748b, sleeveSecondaryHex: 0x0f172a,
    gloveHex: 0x334155, accentHex: 0x38bdf8, sleeveStyle: 'prosthetic_left', gloveType: 'fingerless',
    leftSleeveHex: 0x94a3b8, leftGloveHex: 0x475569,
  },
  tejo: {
    skinHex: 0xc68642, sleevePrimaryHex: 0x92400e, sleeveSecondaryHex: 0x1e293b,
    gloveHex: 0x1c1917, accentHex: 0xfacc15, sleeveStyle: 'armor_plate', gloveType: 'fingerless',
  },
  mario: {
    skinHex: 0xf3d4be, sleevePrimaryHex: 0xdc2626, sleeveSecondaryHex: 0x1d4ed8,
    gloveHex: 0xf8fafc, accentHex: 0xfacc15, sleeveStyle: 'hoodie', gloveType: 'full_glove', cuffHex: 0xf8fafc,
  },
  jett: {
    skinHex: 0xf3d4be, sleevePrimaryHex: 0x0284c7, sleeveSecondaryHex: 0xf8fafc,
    gloveHex: 0x1e293b, accentHex: 0x38bdf8, sleeveStyle: 'hoodie', gloveType: 'fingerless',
  },
  neon: {
    skinHex: 0xd9a077, sleevePrimaryHex: 0x06b6d4, sleeveSecondaryHex: 0x1e3a8a,
    gloveHex: 0x0f172a, accentHex: 0xfacc15, sleeveStyle: 'tactical', gloveType: 'wrapped', cuffHex: 0xfacc15,
  },
  omen: {
    skinHex: 0x1e1b4b, sleevePrimaryHex: 0x312e81, sleeveSecondaryHex: 0x0f172a,
    gloveHex: 0x1e1b4b, accentHex: 0x818cf8, sleeveStyle: 'bandage', gloveType: 'wrapped',
  },
  yoru: {
    skinHex: 0xf1d2be, sleevePrimaryHex: 0x1d4ed8, sleeveSecondaryHex: 0x0f172a,
    gloveHex: 0x1e293b, accentHex: 0xf97316, sleeveStyle: 'tactical', gloveType: 'fingerless',
  },
  waylay: {
    skinHex: 0xe6b89c, sleevePrimaryHex: 0x312e81, sleeveSecondaryHex: 0xeab308,
    gloveHex: 0x1e1b4b, accentHex: 0x22d3ee, sleeveStyle: 'tactical', gloveType: 'fingerless',
  },
  freddy: {
    skinHex: 0x92400e, sleevePrimaryHex: 0x78350f, sleeveSecondaryHex: 0x18181b,
    gloveHex: 0x92400e, accentHex: 0xfacc15, sleeveStyle: 'robotic', gloveType: 'full_glove', cuffHex: 0x64748b,
  },
};

function inferAgentIdFromProp(propType) {
  if (!propType || typeof propType !== 'string') return null;
  if (propType.startsWith('kj_')) return 'killjoy';
  if (propType.startsWith('brim_')) return 'brimstone';
  const idx = propType.indexOf('_');
  if (idx > 0) {
    const prefix = propType.slice(0, idx);
    if (AGENT_FP_HAND_STYLES[prefix]) return prefix;
  }
  return AGENT_FP_HAND_STYLES[propType] ? propType : null;
}

function resolveAgentHandProfile(agentOrColors, fallbackId = null) {
  const directId = typeof agentOrColors === 'string'
    ? agentOrColors
    : (agentOrColors?.id && AGENT_FP_HAND_STYLES[agentOrColors.id] ? agentOrColors.id : null);
  const resolvedId = directId || (fallbackId && AGENT_FP_HAND_STYLES[fallbackId] ? fallbackId : null);
  if (resolvedId && AGENT_FP_HAND_STYLES[resolvedId]) {
    return { id: resolvedId, ...AGENT_FP_HAND_STYLES[resolvedId] };
  }
  const c = (agentOrColors && typeof agentOrColors === 'object')
    ? (agentOrColors.colors || agentOrColors)
    : {};
  return {
    id: agentOrColors?.id || 'default',
    skinHex: c.skin ?? 0xe6b89c,
    sleevePrimaryHex: c.primary ?? 0x1e293b,
    sleeveSecondaryHex: c.secondary ?? 0x334155,
    gloveHex: 0x1e293b,
    accentHex: c.accent ?? 0x38bdf8,
    sleeveStyle: 'tactical',
    gloveType: 'fingerless',
  };
}

function getTacticalHandPBRTextures(agentOrColors, fallbackId = null) {
  const st = resolveAgentHandProfile(agentOrColors, fallbackId);
  const priHex = (st.sleevePrimaryHex ?? 0x1e293b) & 0xffffff;
  const secHex = (st.sleeveSecondaryHex ?? 0x334155) & 0xffffff;
  const glvHex = (st.gloveHex ?? 0x222733) & 0xffffff;
  const accHex = (st.accentHex ?? 0x38bdf8) & 0xffffff;
  const skinHex = (st.skinHex ?? 0xe6b89c) & 0xffffff;
  const styleKey = `${st.sleeveStyle}_${st.gloveType}`;
  const key = `${priHex.toString(16)}_${secHex.toString(16)}_${glvHex.toString(16)}_${accHex.toString(16)}_${skinHex.toString(16)}_${styleKey}`;
  if (_agentHandsTexCache.has(key)) return _agentHandsTexCache.get(key);

  const cPri = new THREE.Color(priHex);
  const cSec = new THREE.Color(secHex);
  const cGlv = new THREE.Color(glvHex);
  const cAcc = new THREE.Color(accHex);
  const cSkin = new THREE.Color(skinHex);
  const rgbStr = (col, mul = 1, add = 0) => {
    const r = Math.max(0, Math.min(255, Math.round(col.r * 255 * mul + add)));
    const g = Math.max(0, Math.min(255, Math.round(col.g * 255 * mul + add)));
    const b = Math.max(0, Math.min(255, Math.round(col.b * 255 * mul + add)));
    return `rgb(${r},${g},${b})`;
  };

  // 1) High-detail 512x512 Agent-Matched Glove PBR Maps
  const gSize = 512;
  const gCol = document.createElement('canvas');
  gCol.width = gCol.height = gSize;
  const gx = gCol.getContext('2d');
  const gBump = document.createElement('canvas');
  gBump.width = gBump.height = gSize;
  const gbx = gBump.getContext('2d');

  gx.fillStyle = rgbStr(cGlv, 1.0, 0);
  gx.fillRect(0, 0, gSize, gSize);
  gbx.fillStyle = '#7c7c7c';
  gbx.fillRect(0, 0, gSize, gSize);

  const isRobotGlv = st.gloveType === 'robot_claw' || st.sleeveStyle === 'robotic' || st.sleeveStyle === 'hydraulic';
  const isWrapped = st.gloveType === 'wrapped' || st.sleeveStyle === 'bandage';
  for (let y = 0; y < gSize; y += 4) {
    for (let x = 0; x < gSize; x += 4) {
      const hash = ((x * 73856093) ^ (y * 19349663)) & 255;
      if (isRobotGlv) {
        const seam = (y % 48) < 6 || (x % 64) < 4;
        const mul = seam ? 0.65 : 1.05 + (hash % 10) * 0.01;
        gx.fillStyle = rgbStr(cGlv, mul, seam ? -10 : 6);
        gbx.fillStyle = seam ? '#383838' : '#b8b8b8';
      } else if (isWrapped) {
        const band = ((x + y * 2) >> 5) & 1;
        gx.fillStyle = rgbStr(cGlv, band ? 1.12 : 0.84, 0);
        gbx.fillStyle = band ? '#b0b0b0' : '#666666';
      } else {
        const inWeave = y >= 150 && y <= 310;
        if (inWeave) {
          const diag = ((x + y) >> 3) & 1;
          gx.fillStyle = rgbStr(cGlv, diag ? 1.16 : 0.82, hash % 8);
          gbx.fillStyle = `rgb(${diag ? 195 : 95},${diag ? 195 : 95},${diag ? 195 : 95})`;
        } else {
          gx.fillStyle = rgbStr(cGlv, 0.94 + (hash % 14) * 0.01, 0);
          const bv = 110 + (hash % 55);
          gbx.fillStyle = `rgb(${bv},${bv},${bv})`;
        }
      }
      gx.fillRect(x, y, 4, 4);
      gbx.fillRect(x, y, 4, 4);
    }
  }
  gx.strokeStyle = 'rgba(226,232,240,0.28)';
  gx.lineWidth = 2;
  gx.setLineDash([6, 5]);
  gx.beginPath();
  gx.moveTo(0, 146); gx.lineTo(gSize, 146);
  gx.moveTo(0, 314); gx.lineTo(gSize, 314);
  gx.stroke();
  gx.setLineDash([]);
  gx.fillStyle = rgbStr(cAcc, 0.95, 10);
  gx.fillRect(0, 420, gSize, 16);

  const gloveMap = new THREE.CanvasTexture(gCol);
  gloveMap.colorSpace = THREE.SRGBColorSpace;
  gloveMap.anisotropy = 4;
  const gloveBump = new THREE.CanvasTexture(gBump);

  // 2) High-detail 512x512 Agent-Matched Sleeve PBR Maps
  const sCol = document.createElement('canvas');
  sCol.width = sCol.height = gSize;
  const sx = sCol.getContext('2d');
  const sBump = document.createElement('canvas');
  sBump.width = sBump.height = gSize;
  const sbx = sBump.getContext('2d');

  sx.fillStyle = rgbStr(cPri, 0.94, 8);
  sx.fillRect(0, 0, gSize, gSize);
  sbx.fillStyle = '#808080';
  sbx.fillRect(0, 0, gSize, gSize);

  if (st.sleeveStyle === 'blocky') {
    // Crisp 16x16 Minecraft pixel blocks
    for (let y = 0; y < gSize; y += 32) {
      for (let x = 0; x < gSize; x += 32) {
        const h = (((x >> 5) * 37 + (y >> 5) * 17) % 5) - 2;
        sx.fillStyle = rgbStr(cPri, 1.0 + h * 0.05, 0);
        sx.fillRect(x, y, 32, 32);
      }
    }
  } else if (st.sleeveStyle === 'bandage') {
    for (let y = 0; y < gSize; y += 28) {
      sx.fillStyle = (y / 28) % 2 === 0 ? rgbStr(cPri, 0.95, 0) : rgbStr(cSec, 0.95, 0);
      sx.fillRect(0, y, gSize, 24);
      sbx.fillStyle = (y / 28) % 2 === 0 ? '#a8a8a8' : '#585858';
      sbx.fillRect(0, y, gSize, 24);
    }
  } else {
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
  }
  sx.fillStyle = rgbStr(cSec, 0.86, 6);
  sx.fillRect(0, 340, gSize, 120);
  sx.fillStyle = rgbStr(cAcc, 0.95, 12);
  sx.fillRect(0, 324, gSize, 14);
  if (st.veinHex) {
    sx.strokeStyle = rgbStr(new THREE.Color(st.veinHex), 1.0, 20);
    sx.lineWidth = 5;
    sx.beginPath();
    sx.moveTo(40, 20); sx.lineTo(140, 140); sx.lineTo(110, 290);
    sx.moveTo(320, 10); sx.lineTo(260, 170); sx.lineTo(350, 310);
    sx.stroke();
  }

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
  kx.fillStyle = 'rgba(0,0,0,0.14)';
  kx.fillRect(0, 118, 256, 8);
  kx.fillRect(0, 168, 256, 6);
  const skinMap = new THREE.CanvasTexture(kCol);
  skinMap.colorSpace = THREE.SRGBColorSpace;

  const out = { gloveMap, gloveBump, sleeveMap, sleeveBump, skinMap, style: st };
  _agentHandsTexCache.set(key, out);
  return out;
}

function buildJointedFinger(len1, len2, rad, matProx, matTip, curl1, curl2, tipCurlDir = 1, matJoint = null) {
  const root = new THREE.Group();
  const prox = new THREE.Group();
  const jMat = matJoint || matProx;
  const pMesh = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.92, rad, len1, 10), matProx);
  pMesh.position.y = len1 * 0.5;
  const knuckle = new THREE.Mesh(new THREE.SphereGeometry(rad * 1.02, 10, 8), jMat);
  prox.add(knuckle, pMesh);
  prox.rotation.z = curl1 * tipCurlDir;

  const midPivot = new THREE.Group();
  midPivot.position.y = len1;
  const midMesh = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.80, rad * 0.88, len2, 10), matTip);
  midMesh.position.y = len2 * 0.48;
  const tipCap = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.82, 10, 8), matTip);
  tipCap.position.y = len2 * 0.96;
  const joint = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.90, 8, 8), jMat);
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

function buildArmStyleDetails(handGroup, pWrist, pElbow, st, matArmor, matAccent, side = 'right') {
  const dir = _vTmp.copy(pElbow).sub(pWrist).normalize();
  const sStyle = st.sleeveStyle;
  if (sStyle === 'robotic' || sStyle === 'hydraulic' || (sStyle === 'prosthetic_left' && side === 'left')) {
    const isHyd = sStyle === 'hydraulic';
    const plateCol = isHyd ? 0xd97706 : 0x94a3b8;
    const matPlate = new THREE.MeshStandardMaterial({ color: plateCol, metalness: 0.82, roughness: 0.26 });
    for (const t of [0.16, 0.42, 0.68]) {
      const seg = new THREE.Mesh(new THREE.TorusGeometry(0.039 + t * 0.008, 0.006, 8, 16), matPlate);
      seg.position.copy(pWrist).lerp(pElbow, t);
      seg.lookAt(pElbow);
      handGroup.add(seg);
    }
    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.085), matAccent);
    ledStrip.position.copy(pWrist).lerp(pElbow, 0.25).add(new THREE.Vector3(0, 0.036, 0));
    ledStrip.lookAt(pElbow.clone().add(new THREE.Vector3(0, 0.036, 0)));
    handGroup.add(ledStrip);
    if (isHyd) {
      const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.16, 8), matArmor);
      piston.position.copy(pWrist).lerp(pElbow, 0.42).add(new THREE.Vector3(side === 'right' ? 0.038 : -0.038, 0.01, 0));
      piston.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      handGroup.add(piston);
    }
  } else if (sStyle === 'suit_cuff') {
    const matWhiteCuff = new THREE.MeshStandardMaterial({ color: st.cuffHex || 0xf8fafc, roughness: 0.35, metalness: 0.04 });
    const matGold = new THREE.MeshStandardMaterial({ color: st.watchHex || 0xeab308, metalness: 0.88, roughness: 0.22 });
    const shirtCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.048, 16), matWhiteCuff);
    shirtCuff.position.copy(pWrist).lerp(pElbow, 0.08);
    shirtCuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const cufflink = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.012), matGold);
    cufflink.position.copy(pWrist).lerp(pElbow, 0.08).add(new THREE.Vector3(side === 'right' ? 0.036 : -0.036, 0, 0));
    handGroup.add(shirtCuff, cufflink);
    if (side === 'left') {
      const watchBand = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.005, 8, 18), matGold);
      watchBand.position.copy(pWrist).lerp(pElbow, 0.02);
      watchBand.lookAt(pElbow);
      const watchFace = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 14), matGold);
      watchFace.position.copy(pWrist).lerp(pElbow, 0.02).add(new THREE.Vector3(0, 0.036, 0));
      handGroup.add(watchBand, watchFace);
    }
  } else if (sStyle === 'hoodie' && st.furTrimHex) {
    const furCuff = new THREE.Mesh(
      new THREE.TorusGeometry(0.042, 0.013, 8, 16),
      new THREE.MeshStandardMaterial({ color: st.furTrimHex, roughness: 0.92 })
    );
    furCuff.position.copy(pWrist).lerp(pElbow, 0.12);
    furCuff.lookAt(pElbow);
    handGroup.add(furCuff);
    if (st.goldTrimHex) {
      const goldBand = new THREE.Mesh(
        new THREE.TorusGeometry(0.039, 0.004, 6, 16),
        new THREE.MeshStandardMaterial({ color: st.goldTrimHex, metalness: 0.85, roughness: 0.25 })
      );
      goldBand.position.copy(pWrist).lerp(pElbow, 0.20);
      goldBand.lookAt(pElbow);
      handGroup.add(goldBand);
    }
  } else if (sStyle === 'bare_forearm') {
    const matGold = new THREE.MeshStandardMaterial({ color: st.cuffHex || st.accentHex || 0xfacc15, metalness: 0.82, roughness: 0.24 });
    const bangle = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 8, 16), matGold);
    bangle.position.copy(pWrist).lerp(pElbow, 0.12);
    bangle.lookAt(pElbow);
    const armlet = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.008, 8, 16), matGold);
    armlet.position.copy(pWrist).lerp(pElbow, 0.56);
    armlet.lookAt(pElbow);
    handGroup.add(bangle, armlet);
  } else if (sStyle === 'bandage') {
    const matBand = new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.82 });
    for (const t of [0.10, 0.26, 0.44, 0.62]) {
      const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.037 + t * 0.006, 0.0055, 6, 14), matBand);
      wrap.position.copy(pWrist).lerp(pElbow, t);
      wrap.lookAt(pElbow);
      handGroup.add(wrap);
    }
    const armorPlate = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.012, 0.11), matArmor);
    armorPlate.position.copy(pWrist).lerp(pElbow, 0.35).add(new THREE.Vector3(0, 0.036, 0));
    armorPlate.lookAt(pElbow.clone().add(new THREE.Vector3(0, 0.036, 0)));
    handGroup.add(armorPlate);
  } else if (sStyle === 'armor_plate') {
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.014, 0.115), matArmor);
    guard.position.copy(pWrist).lerp(pElbow, 0.32).add(new THREE.Vector3(0, 0.036, 0));
    guard.lookAt(pElbow.clone().add(new THREE.Vector3(0, 0.036, 0)));
    handGroup.add(guard);
    if (st.id === 'veto') {
      const vein = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.008, 0.13), matAccent);
      vein.position.copy(pWrist).lerp(pElbow, 0.38).add(new THREE.Vector3(0, 0.042, 0));
      vein.lookAt(pElbow.clone().add(new THREE.Vector3(0, 0.042, 0)));
      handGroup.add(vein);
    }
  }
}

export function createDetailedFPHands(prof, agentOrColors = null, opts = {}) {
  const st = resolveAgentHandProfile(agentOrColors, opts.fallbackId || null);
  const tex = getTacticalHandPBRTextures(st);

  const isBare = st.sleeveStyle === 'bare_forearm' || st.gloveType === 'bare_hand';
  const isRobot = st.sleeveStyle === 'robotic' || st.sleeveStyle === 'hydraulic';
  const isFullGlove = st.gloveType === 'full_glove' || st.gloveType === 'robot_claw' || st.gloveType === 'wrapped';

  const matSkin = new THREE.MeshStandardMaterial({
    map: tex.skinMap,
    roughness: 0.56,
    metalness: 0.03,
  });
  const matGlove = isBare
    ? matSkin
    : new THREE.MeshStandardMaterial({
        map: tex.gloveMap,
        bumpMap: tex.gloveBump,
        bumpScale: 0.0045,
        roughness: isRobot ? 0.32 : 0.52,
        metalness: isRobot ? 0.68 : 0.16,
      });
  const matKnuckle = new THREE.MeshStandardMaterial({
    color: isRobot ? st.gloveHex : (st.id === 'mario' ? 0xf8fafc : st.sleeveSecondaryHex || 0x181c24),
    bumpMap: tex.gloveBump,
    bumpScale: 0.005,
    roughness: isRobot ? 0.28 : 0.36,
    metalness: isRobot ? 0.78 : 0.42,
  });
  const matSleeve = st.sleeveStyle === 'bare_forearm'
    ? matSkin
    : new THREE.MeshStandardMaterial({
        map: tex.sleeveMap,
        bumpMap: tex.sleeveBump,
        bumpScale: 0.005,
        roughness: isRobot ? 0.34 : 0.62,
        metalness: isRobot ? 0.64 : 0.10,
      });
  const matAccent = new THREE.MeshStandardMaterial({
    color: st.accentHex ?? 0x38bdf8,
    emissive: st.accentHex ?? 0x38bdf8,
    emissiveIntensity: 0.35,
    roughness: 0.28,
    metalness: 0.48,
  });

  // Special Deadlock left prosthetic material
  const matLeftSleeve = st.sleeveStyle === 'prosthetic_left'
    ? new THREE.MeshStandardMaterial({ color: st.leftSleeveHex || 0x94a3b8, metalness: 0.84, roughness: 0.24 })
    : matSleeve;
  const matLeftGlove = st.sleeveStyle === 'prosthetic_left'
    ? new THREE.MeshStandardMaterial({ color: st.leftGloveHex || 0x475569, metalness: 0.86, roughness: 0.22 })
    : matGlove;

  const rTipMat = isFullGlove ? matGlove : matSkin;
  const lTipMat = st.sleeveStyle === 'prosthetic_left' ? matLeftGlove : (isFullGlove ? matGlove : matSkin);

  const handsGroup = new THREE.Group();

  // ==================== RIGHT TRIGGER HAND + SLEEVE ====================
  const rHandGroup = new THREE.Group();
  rHandGroup.position.set(...(prof.rGrip || [0.012, -0.072, 0.022]));
  handsGroup.add(rHandGroup);

  const rWrist = new THREE.Vector3(0.018, -0.016, 0.048);
  const rElbow = new THREE.Vector3(0.105, -0.125, 0.265);
  const rForearmGeo = st.sleeveStyle === 'blocky'
    ? new THREE.BoxGeometry(0.082, 1.0, 0.082)
    : new THREE.CylinderGeometry(0.035, 0.046, 1.0, 18);
  const rForearm = new THREE.Mesh(rForearmGeo, matSleeve);
  orientArmLimb(rForearm, rWrist, rElbow);
  rHandGroup.add(rForearm);

  const rCuffMat = st.cuffHex
    ? new THREE.MeshStandardMaterial({ color: st.cuffHex, roughness: 0.36, metalness: 0.22 })
    : matKnuckle;
  const rCuff = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.007, 8, 18), rCuffMat);
  rCuff.position.copy(rWrist);
  rCuff.lookAt(rElbow);
  const rStripe = new THREE.Mesh(new THREE.TorusGeometry(0.0355, 0.0032, 6, 18), matAccent);
  rStripe.position.copy(rWrist).lerp(rElbow, 0.14);
  rStripe.lookAt(rElbow);
  rHandGroup.add(rCuff, rStripe);
  buildArmStyleDetails(rHandGroup, rWrist, rElbow, st, matKnuckle, matAccent, 'right');

  const rPalm = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 14), matGlove);
  rPalm.scale.set(0.74, 0.96, 1.18);
  rPalm.position.set(0.016, 0.002, 0.008);
  const rKnuckleGuard = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.044, 0.052), isBare ? matSkin : matKnuckle);
  rKnuckleGuard.position.set(0.034, 0.012, -0.010);
  rKnuckleGuard.rotation.y = -0.18;
  rHandGroup.add(rPalm, rKnuckleGuard);

  const rIndex = buildJointedFinger(0.034, 0.026, 0.0085, matGlove, rTipMat, 0.22, 0.65, 1, matKnuckle);
  rIndex.position.set(0.024, 0.020, -0.022);
  rIndex.rotation.set(-Math.PI * 0.48, 0.08, 0.10);
  rHandGroup.add(rIndex);

  for (let i = 0; i < 3; i++) {
    const f = buildJointedFinger(0.034 - i * 0.003, 0.025 - i * 0.002, 0.0085 - i * 0.0005, matGlove, rTipMat, 0.85, 0.95, 1, matKnuckle);
    f.position.set(0.022, 0.002 - i * 0.017, -0.018 + i * 0.004);
    f.rotation.set(-0.22, 0.35, Math.PI * 0.48);
    rHandGroup.add(f);
  }

  const rThumb = buildJointedFinger(0.028, 0.022, 0.0095, matGlove, rTipMat, -0.25, -0.38, 1, matKnuckle);
  rThumb.position.set(-0.012, 0.020, 0.010);
  rThumb.rotation.set(-Math.PI * 0.42, -0.30, -0.18);
  rHandGroup.add(rThumb);

  // ==================== LEFT FOREND SUPPORT HAND + SLEEVE ====================
  const lHandGroup = new THREE.Group();
  lHandGroup.position.set(...(prof.lHand || [-0.012, -0.032, -0.25]));
  handsGroup.add(lHandGroup);

  const lWrist = new THREE.Vector3(-0.024, -0.018, 0.044);
  const lElbow = new THREE.Vector3(-0.148, -0.138, 0.268);
  const lForearmGeo = st.sleeveStyle === 'blocky'
    ? new THREE.BoxGeometry(0.082, 1.0, 0.082)
    : new THREE.CylinderGeometry(0.035, 0.046, 1.0, 18);
  const lForearm = new THREE.Mesh(lForearmGeo, matLeftSleeve);
  orientArmLimb(lForearm, lWrist, lElbow);
  lHandGroup.add(lForearm);

  const lCuff = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.007, 8, 18), st.sleeveStyle === 'prosthetic_left' ? matLeftGlove : rCuffMat);
  lCuff.position.copy(lWrist);
  lCuff.lookAt(lElbow);
  const lStripe = new THREE.Mesh(new THREE.TorusGeometry(0.0355, 0.0032, 6, 18), matAccent);
  lStripe.position.copy(lWrist).lerp(lElbow, 0.14);
  lStripe.lookAt(lElbow);
  lHandGroup.add(lCuff, lStripe);
  buildArmStyleDetails(lHandGroup, lWrist, lElbow, st, matKnuckle, matAccent, 'left');

  const lPalm = new THREE.Mesh(new THREE.SphereGeometry(0.038, 16, 14), matLeftGlove);
  lPalm.scale.set(1.06, 0.56, 1.18);
  lPalm.position.set(-0.004, -0.016, 0.002);
  const lKnuckleBar = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.014, 0.044), st.sleeveStyle === 'prosthetic_left' ? matLeftGlove : (isBare ? matSkin : matKnuckle));
  lKnuckleBar.position.set(-0.004, -0.034, -0.004);
  lHandGroup.add(lPalm, lKnuckleBar);

  const lThumb = buildJointedFinger(0.024, 0.018, 0.0085, matLeftGlove, lTipMat, 0.10, 0.16, 1, matKnuckle);
  lThumb.position.set(-0.022, -0.007, 0.006);
  lThumb.rotation.set(-Math.PI * 0.48, 0.04, 0.02);
  lHandGroup.add(lThumb);

  for (let i = 0; i < 4; i++) {
    const f = buildJointedFinger(0.030, 0.022, 0.0082 - i * 0.0004, matLeftGlove, lTipMat, 0.72, 0.85, -1, matKnuckle);
    f.position.set(0.018, -0.020, -0.026 + i * 0.016);
    f.rotation.set(0.10, 0, -Math.PI * 0.46);
    lHandGroup.add(f);
  }

  return { handsGroup, rHandGroup, lHandGroup };
}

// ==================== SOVA TECH COMPOUND BOW (MATCHED SOVA SLEEVES & GLOVES) ====================
export function createSovaBowViewmodel(variant = 'shock', agentOrColors = null) {
  const st = resolveAgentHandProfile(agentOrColors, 'sova');
  const tex = getTacticalHandPBRTextures(st);

  const grp = new THREE.Group();
  const bowPivot = new THREE.Group();
  bowPivot.position.set(0.22, -0.06, -0.38);
  bowPivot.rotation.set(0.05, 0.16, -0.22);
  bowPivot.scale.setScalar(0.76);
  grp.add(bowPivot);

  const matNavyArmor = new THREE.MeshStandardMaterial({ color: 0x162238, metalness: 0.72, roughness: 0.34 });
  const matSilverLimb = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.80, roughness: 0.26 });
  const matDarkSteel = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.78, roughness: 0.32 });
  const matBlueGlow = new THREE.MeshStandardMaterial({
    color: 0x3b82f6, emissive: 0x2563eb, emissiveIntensity: 1.55, roughness: 0.2, metalness: 0.25,
  });
  const matString = new THREE.MeshBasicMaterial({ color: 0x60a5fa });
  const matSleeve = new THREE.MeshStandardMaterial({ map: tex.sleeveMap, bumpMap: tex.sleeveBump, bumpScale: 0.004, roughness: 0.58 });
  const matGlove = new THREE.MeshStandardMaterial({ map: tex.gloveMap, bumpMap: tex.gloveBump, bumpScale: 0.004, roughness: 0.48, metalness: 0.22 });
  const matSkin = new THREE.MeshStandardMaterial({ map: tex.skinMap, roughness: 0.56 });
  const matFur = new THREE.MeshStandardMaterial({ color: st.furTrimHex || 0xd6d3d1, roughness: 0.92 });
  const matGold = new THREE.MeshStandardMaterial({ color: st.goldTrimHex || 0xeab308, metalness: 0.86, roughness: 0.24 });

  // Central Riser & Grip + Sova's articulated left bow hand & fur-trimmed navy sleeve
  const riser = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.18, 0.056), matDarkSteel);
  bowPivot.add(riser);

  const bowArm = new THREE.Group();
  bowArm.position.set(0.006, -0.048, 0.015);
  const lWrist = new THREE.Vector3(-0.018, -0.02, 0.048);
  const lElbow = new THREE.Vector3(-0.14, -0.22, 0.28);
  const lForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 1.0, 16), matSleeve);
  orientArmLimb(lForearm, lWrist, lElbow);
  const lFurCuff = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.014, 8, 16), matFur);
  lFurCuff.position.copy(lWrist).lerp(lElbow, 0.14);
  lFurCuff.lookAt(lElbow);
  const lGoldTrim = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.004, 6, 16), matGold);
  lGoldTrim.position.copy(lWrist).lerp(lElbow, 0.24);
  lGoldTrim.lookAt(lElbow);
  const bowPalm = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 12), matGlove);
  bowPalm.scale.set(0.85, 1.15, 1.12);
  bowArm.add(lForearm, lFurCuff, lGoldTrim, bowPalm);
  for (let i = 0; i < 4; i++) {
    const f = buildJointedFinger(0.030, 0.022, 0.0085, matGlove, matSkin, 0.82, 0.92, -1);
    f.position.set(0.022, 0.022 - i * 0.017, -0.014);
    f.rotation.set(0.05, 0.22, -Math.PI * 0.45);
    bowArm.add(f);
  }
  bowPivot.add(bowArm);

  // Sight housing + glowing cyan sight core + 2 forward aiming prongs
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

    const camRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0055, 8, 18), matBlueGlow);
    camRing.rotation.y = Math.PI / 2;
    camRing.position.set(0, dir * 0.435, 0.132);
    bowPivot.add(camRing);
  }

  const topCamPos = new THREE.Vector3(0, 0.435, 0.132);
  const botCamPos = new THREE.Vector3(0, -0.435, 0.132);
  const nockPos = new THREE.Vector3(0, 0.035, 0.135);
  const strGeo = new THREE.CylinderGeometry(0.0035, 0.0035, 1.0, 6);
  const strTop = new THREE.Mesh(strGeo, matString);
  const strBot = new THREE.Mesh(strGeo, matString);
  bowPivot.add(strTop, strBot);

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

  // Sova's articulated right draw hand + fur-trimmed navy sleeve pulling the nock
  const drawHand = new THREE.Group();
  drawHand.position.set(-0.028, -0.012, 0.018);
  const drawPalm = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), matGlove);
  drawPalm.scale.set(0.85, 1.05, 1.25);
  const rWrist = new THREE.Vector3(-0.015, -0.015, 0.042);
  const rElbow = new THREE.Vector3(-0.14, -0.20, 0.28);
  const rForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.044, 1.0, 14), matSleeve);
  orientArmLimb(rForearm, rWrist, rElbow);
  const rFurCuff = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.013, 8, 14), matFur);
  rFurCuff.position.copy(rWrist).lerp(rElbow, 0.14);
  rFurCuff.lookAt(rElbow);
  drawHand.add(drawPalm, rForearm, rFurCuff);
  for (let i = 0; i < 3; i++) {
    const f = buildJointedFinger(0.028, 0.020, 0.0078, matGlove, matSkin, 0.72, 0.85, 1);
    f.position.set(0.018, 0.016 - i * 0.014, -0.012);
    f.rotation.set(0, 0.15, Math.PI * 0.45);
    drawHand.add(f);
  }
  arrowGroup.add(drawHand);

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

// ==================== CHAMBER TOUR DE FORCE SNIPER (GLB MODEL + PROCEDURAL FALLBACK + CHAMBER SUIT HANDS) ====================
function buildProceduralTourDeForceBody() {
  const fb = new THREE.Group();

  const matGold = new THREE.MeshStandardMaterial({ color: 0xe6b437, metalness: 0.88, roughness: 0.20 });
  const matBlack = new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.68, roughness: 0.34 });
  const matWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.10, roughness: 0.32 });
  const matAmberCore = new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xf59e0b, emissiveIntensity: 1.5, roughness: 0.18 });
  const matLens = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  const innerBarrel = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.048, 0.94), matBlack);
  innerBarrel.position.set(0, 0.022, -0.54);
  const goldShroud = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.034, 0.84), matGold);
  goldShroud.position.set(0, 0.056, -0.50);
  const goldRails = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.018, 0.46), matGold);
  goldRails.position.set(0, -0.006, -0.52);

  // Ornate fluted muzzle brake
  const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.054, 0.10), matGold);
  muzzleBrake.position.set(0, 0.032, -1.00);
  fb.add(muzzleBrake);

  const whiteShroud = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.038, 0.34), matWhite);
  whiteShroud.position.set(0, -0.030, -0.44);
  const whiteBevel = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.026, 0.14), matWhite);
  whiteBevel.position.set(0, -0.020, -0.62);
  whiteBevel.rotation.x = 0.38;

  // Machined receiver + glowing amber radianite chamber core + right-side bolt-action knob
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.095, 0.30), matBlack);
  receiver.position.set(0, 0.010, -0.10);
  const recGoldTop = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.055, 0.22), matGold);
  recGoldTop.position.set(0, 0.028, -0.14);
  const radCore = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.024, 0.09), matAmberCore);
  radCore.position.set(0, 0.006, -0.16);
  const boltStem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.052, 8), matGold);
  boltStem.rotation.z = Math.PI / 2;
  boltStem.position.set(0.042, 0.024, -0.06);
  const boltKnob = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), matGold);
  boltKnob.position.set(0.068, 0.018, -0.06);
  for (let i = 0; i < 3; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.042, 0.018), matGold);
    rib.position.set(0, 0.030, -0.06 - i * 0.034);
    fb.add(rib);
  }

  const gripCore = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.125, 0.052), matWhite);
  gripCore.position.set(0, -0.068, 0.012);
  gripCore.rotation.x = -0.30;
  const triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.040, 0.072), matBlack);
  triggerGuard.position.set(0, -0.052, -0.055);

  const stockBar = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.058, 0.24), matBlack);
  stockBar.position.set(0, 0.008, 0.14);
  const goldCheek = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.062, 0.14), matGold);
  goldCheek.position.set(0, 0.004, 0.26);
  const goldStrut = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.024, 0.22), matGold);
  goldStrut.position.set(0, -0.055, 0.18);
  goldStrut.rotation.x = -0.22;
  const whiteButtpad = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.115, 0.024), matWhite);
  whiteButtpad.position.set(0, -0.022, 0.34);

  // Top Sniper Scope + elevation/windage turret dials
  const scopeMount = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.030, 0.12), matBlack);
  scopeMount.position.set(0, 0.078, -0.10);
  const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.28, 14), matBlack);
  scopeTube.rotation.x = Math.PI / 2;
  scopeTube.position.set(0, 0.102, -0.12);
  const scopeTurretTop = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.016, 10), matGold);
  scopeTurretTop.position.set(0, 0.124, -0.12);
  const scopeTurretSide = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.016, 10), matGold);
  scopeTurretSide.rotation.z = Math.PI / 2;
  scopeTurretSide.position.set(0.022, 0.102, -0.12);
  const scopeFrontBell = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.019, 0.068, 14), matGold);
  scopeFrontBell.rotation.x = Math.PI / 2;
  scopeFrontBell.position.set(0, 0.102, -0.26);
  const scopeEye = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.018, 0.045, 14), matBlack);
  scopeEye.rotation.x = Math.PI / 2;
  scopeEye.position.set(0, 0.102, 0.02);
  const lensDisc = new THREE.Mesh(new THREE.CircleGeometry(0.018, 12), matLens);
  lensDisc.position.set(0, 0.102, 0.044);

  fb.add(
    innerBarrel, goldShroud, goldRails, whiteShroud, whiteBevel,
    receiver, recGoldTop, radCore, boltStem, boltKnob, gripCore, triggerGuard,
    stockBar, goldCheek, goldStrut, whiteButtpad,
    scopeMount, scopeTube, scopeTurretTop, scopeTurretSide, scopeFrontBell, scopeEye, lensDisc
  );
  return fb;
}

function attachTourDeForceBody(gunBody, isFirstPerson = true, onAttached = null) {
  if (specialPropProtoCache.has('chamber_tour_de_force')) {
    const inst = SkeletonUtils.clone(specialPropProtoCache.get('chamber_tour_de_force'));
    gunBody.add(inst);
    if (onAttached) onAttached(inst);
    return;
  }
  const fb = buildProceduralTourDeForceBody();
  gunBody.add(fb);
  loadTourDeForceMesh()
    .then((inst) => {
      if (!gunBody.parent) return;
      fb.visible = false;
      gunBody.remove(fb);
      gunBody.add(inst);
      if (onAttached) onAttached(inst);
      if (isFirstPerson) {
        window.dispatchEvent(new CustomEvent('lov-asset-attached'));
      }
    })
    .catch(() => {});
}

export function createTourDeForceViewmodel(agentOrColors = null) {
  const prof = FP_WEAPON_PROFILES.tour_de_force;
  const g = new THREE.Group();
  const gunBody = new THREE.Group();
  g.add(gunBody);

  const { handsGroup, rHandGroup, lHandGroup } = createDetailedFPHands(prof, agentOrColors, { fallbackId: 'chamber' });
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

  attachTourDeForceBody(gunBody, true, (inst) => {
    const mp = inst?.userData?.muzzleLocalPos;
    if (mp) flash.position.copy(mp);
    else flash.position.set(0, 0.020, -0.995);
    if (g.userData) g.userData.muzzleLocalZ = flash.position.z;
  });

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
    muzzleLocalZ: flash.position.z,
    pumpTimer: 0,
    swingTimer: 0,
    recoilKick: 0,
    recoilYaw: 0,
    equipTimer: 0.34,
  };
  return g;
}

// ==================== CHAMBER HEADHUNTER (Q) — ONE-HANDED RIGHT-HAND EXCLUSIVE PISTOL ====================
export function createChamberHeadhunterViewmodel(agentOrColors = null) {
  const st = resolveAgentHandProfile(agentOrColors, 'chamber');
  const tex = getTacticalHandPBRTextures(st);

  const g = new THREE.Group();
  const gunBody = new THREE.Group();
  g.add(gunBody);

  const matGold = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.88, roughness: 0.20 });
  const matSteel = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.82, roughness: 0.24 });
  const matDarkWood = new THREE.MeshStandardMaterial({ color: 0x1c1917, metalness: 0.38, roughness: 0.42 });
  const matJade = new THREE.MeshStandardMaterial({ color: 0x86efac, metalness: 0.08, roughness: 0.36 });
  const matCore = new THREE.MeshBasicMaterial({ color: 0xbae6fd });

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

  // Articulated Right Hand + crisp white shirt cuff + gold cufflink & watch + tailored blazer sleeve
  const matSkin = new THREE.MeshStandardMaterial({ map: tex.skinMap, roughness: 0.54 });
  const matSleeve = new THREE.MeshStandardMaterial({ map: tex.sleeveMap, bumpMap: tex.sleeveBump, bumpScale: 0.004, roughness: 0.62 });
  const matShirt = new THREE.MeshStandardMaterial({ color: st.cuffHex || 0xf8fafc, roughness: 0.35 });
  const matWatch = new THREE.MeshStandardMaterial({ color: st.watchHex || 0xeab308, metalness: 0.88, roughness: 0.22 });

  const rArm = new THREE.Group();
  rArm.position.set(0.012, -0.065, 0.018);
  const rWrist = new THREE.Vector3(0.018, -0.012, 0.048);
  const rElbow = new THREE.Vector3(0.095, -0.115, 0.255);
  const blazerSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.048, 1.0, 16), matSleeve);
  orientArmLimb(blazerSleeve, rWrist.clone().lerp(rElbow, 0.16), rElbow);
  const whiteCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.048, 16), matShirt);
  whiteCuff.position.copy(rWrist).lerp(rElbow, 0.08);
  whiteCuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), rElbow.clone().sub(rWrist).normalize());
  const cufflink = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.012), matWatch);
  cufflink.position.copy(rWrist).lerp(rElbow, 0.08).add(new THREE.Vector3(0.036, 0, 0));
  const watchBand = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.0045, 8, 16), matWatch);
  watchBand.position.copy(rWrist);
  watchBand.lookAt(rElbow);

  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 12), matSkin);
  palm.scale.set(0.76, 0.96, 1.15);
  palm.position.set(0.015, 0.002, 0.008);
  rArm.add(blazerSleeve, whiteCuff, cufflink, watchBand, palm);

  const rIndex = buildJointedFinger(0.034, 0.025, 0.0082, matSkin, matSkin, 0.24, 0.62, 1);
  rIndex.position.set(0.022, 0.020, -0.022);
  rIndex.rotation.set(-Math.PI * 0.48, 0.08, 0.10);
  rArm.add(rIndex);
  for (let i = 0; i < 3; i++) {
    const f = buildJointedFinger(0.033 - i * 0.003, 0.024 - i * 0.002, 0.0082 - i * 0.0004, matSkin, matSkin, 0.85, 0.95, 1);
    f.position.set(0.020, 0.002 - i * 0.017, -0.016 + i * 0.004);
    f.rotation.set(-0.22, 0.35, Math.PI * 0.48);
    rArm.add(f);
  }
  const rThumb = buildJointedFinger(0.026, 0.020, 0.0092, matSkin, matSkin, -0.22, -0.35, 1);
  rThumb.position.set(-0.012, 0.018, 0.008);
  rThumb.rotation.set(-Math.PI * 0.42, -0.28, -0.18);
  rArm.add(rThumb);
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
    rHandGroup: rArm,
    recoilKick: 0,
    recoilYaw: 0,
    swingTimer: 0,
    equipTimer: 0.24,
  };
  return g;
}

// ==================== JETT BLADE STORM (X) — 5 KNIVES AT 1h, 4h, 6h, 8h, 11h + JETT WIND HAND ====================
export function createJettKnivesViewmodel(count = 5, agentOrColors = null) {
  const st = resolveAgentHandProfile(agentOrColors, 'jett');
  const tex = getTacticalHandPBRTextures(st);

  const g = new THREE.Group();
  const knifeSlots = [];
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
      clone.rotation.set(-Math.PI / 2, 0, 0);
      return clone;
    });
    g.add(slot);
    knifeSlots.push(slot);
  });

  // Subtle Jett right-hand wind-channeling pose at bottom-right
  const matSleeve = new THREE.MeshStandardMaterial({ map: tex.sleeveMap, roughness: 0.58 });
  const matGlove = new THREE.MeshStandardMaterial({ map: tex.gloveMap, roughness: 0.46 });
  const matSkin = new THREE.MeshStandardMaterial({ map: tex.skinMap, roughness: 0.56 });
  const matWind = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.68 });
  const rHand = new THREE.Group();
  rHand.position.set(0.24, -0.22, -0.40);
  rHand.rotation.set(0.18, -0.32, 0.22);
  const rWrist = new THREE.Vector3(0.01, -0.01, 0.04);
  const rElbow = new THREE.Vector3(0.11, -0.14, 0.24);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 1.0, 14), matSleeve);
  orientArmLimb(sleeve, rWrist, rElbow);
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), matGlove);
  palm.scale.set(0.85, 0.65, 1.15);
  const windLoop = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.004, 6, 18), matWind);
  windLoop.rotation.x = Math.PI * 0.42;
  windLoop.position.set(-0.01, 0.02, -0.04);
  rHand.add(sleeve, palm, windLoop);
  for (let i = 0; i < 4; i++) {
    const f = buildJointedFinger(0.028, 0.020, 0.0072, matGlove, matSkin, 0.25, 0.35, 1);
    f.position.set(-0.020 + i * 0.013, 0.006, -0.030);
    f.rotation.set(-Math.PI * 0.44, 0, 0);
    rHand.add(f);
  }
  g.add(rHand);

  const basePos = new THREE.Vector3(0, 0, 0);
  g.position.copy(basePos);
  g.userData = {
    isJettKnives: true,
    knifeSlots,
    rHandGroup: rHand,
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

// ==================== RAZE SHOWSTOPPER (X) — VALORANT RPG LAUNCHER + RAZE HANDS ====================
export function createRazeShowstopperViewmodel(agentOrColors = null) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);

  const matOlive = new THREE.MeshStandardMaterial({ color: 0x3f4d3b, metalness: 0.48, roughness: 0.46 });
  const matOrange = new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.38, roughness: 0.38 });
  const matTeal = new THREE.MeshStandardMaterial({ color: 0x0d9488, metalness: 0.42, roughness: 0.40 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x18181b, metalness: 0.78, roughness: 0.30 });
  const matYellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.38, roughness: 0.32 });
  const matRedTip = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xb91c1c, emissiveIntensity: 0.45, roughness: 0.28 });

  // Main olive-drab launch tube
  const mainTube = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.074, 0.68, 18), matOlive);
  mainTube.rotation.x = Math.PI / 2;
  mainTube.position.set(0, 0.025, -0.18);

  // Orange painted mid-barrel sleeve + teal/yellow hazard stripes
  const orangeJacket = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.076, 0.26, 18), matOrange);
  orangeJacket.rotation.x = Math.PI / 2;
  orangeJacket.position.set(0, 0.025, -0.26);
  const tealBand = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.055, 18), matTeal);
  tealBand.rotation.x = Math.PI / 2;
  tealBand.position.set(0, 0.025, -0.08);
  const hazardRing = new THREE.Mesh(new THREE.CylinderGeometry(0.079, 0.079, 0.024, 18), matYellow);
  hazardRing.rotation.x = Math.PI / 2;
  hazardRing.position.set(0, 0.025, -0.40);

  // Heavy flared muzzle collar + flared rear exhaust cone
  const muzzleCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.090, 0.076, 0.11, 18), matDark);
  muzzleCollar.rotation.x = Math.PI / 2;
  muzzleCollar.position.set(0, 0.025, -0.52);
  const rearExhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.094, 0.14, 18), matDark);
  rearExhaust.rotation.x = Math.PI / 2;
  rearExhaust.position.set(0, 0.025, 0.20);

  // Top & side tactical rails + flip-up front iron sight
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.018, 0.36), matDark);
  topRail.position.set(0, 0.102, -0.24);
  const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.028, 0.26), matDark);
  sideRail.position.set(-0.078, 0.025, -0.24);
  const frontSightFrame = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.045, 0.018), matDark);
  frontSightFrame.position.set(0, 0.125, -0.47);
  const sightPin = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.026, 0.010), matYellow);
  sightPin.position.set(0, 0.128, -0.47);

  // Protruding finned yellow-red Showstopper rocket warhead at muzzle
  const rocketBody = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.11, 14), matYellow);
  rocketBody.rotation.x = Math.PI / 2;
  rocketBody.position.set(0, 0.025, -0.57);
  const rocketNose = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.13, 14), matRedTip);
  rocketNose.rotation.x = -Math.PI / 2;
  rocketNose.position.set(0, 0.025, -0.68);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.044, 0.075), matOrange);
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    fin.position.set(Math.cos(ang) * 0.052, 0.025 + Math.sin(ang) * 0.052, -0.55);
    fin.rotation.z = ang;
    body.add(fin);
  }

  // Trigger grip + forward angled fore-grip
  const triggerGrip = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.12, 0.052), matDark);
  triggerGrip.position.set(0, -0.082, -0.01);
  triggerGrip.rotation.x = -0.24;
  const foreGrip = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.10, 0.048), matTeal);
  foreGrip.position.set(0, -0.076, -0.28);
  foreGrip.rotation.x = 0.16;

  body.add(
    mainTube, orangeJacket, tealBand, hazardRing,
    muzzleCollar, rearExhaust, topRail, sideRail, frontSightFrame, sightPin,
    rocketBody, rocketNose, triggerGrip, foreGrip
  );

  // Raze's matched FP hands gripping trigger and fore-grip
  const rpgProf = {
    rGrip: [0.012, -0.075, -0.005],
    lHand: [-0.012, -0.055, -0.28],
  };
  const { handsGroup, rHandGroup, lHandGroup } = createDetailedFPHands(rpgProf, agentOrColors, { fallbackId: 'raze' });
  g.add(handsGroup);

  const basePos = new THREE.Vector3(0.24, -0.15, -0.34);
  const baseRot = new THREE.Euler(0.02, 0.04, 0);
  g.position.copy(basePos);
  g.rotation.copy(baseRot);
  g.userData = {
    isRazeUlt: true,
    handsGroup,
    rHandGroup,
    lHandGroup,
    lHandRestPos: lHandGroup.position.clone(),
    basePos,
    adsPos: new THREE.Vector3(0.16, -0.13, -0.32),
    baseRot,
    recoilKick: 0,
    recoilYaw: 0,
    swingTimer: 0,
    equipTimer: 0.28,
  };
  return g;
}

// ==================== KILLJOY E TURRET (HÌNH 2) ====================
function buildKilljoyTurretProto(gltf) {
  const clone = SkeletonUtils.clone(gltf.scene);
  clone.rotation.y = -Math.PI / 2;
  clone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(clone);
  const sz = new THREE.Vector3();
  const ctr = new THREE.Vector3();
  box.getSize(sz);
  box.getCenter(ctr);
  const sc = 1.30 / Math.max(0.01, sz.y);
  clone.scale.setScalar(sc);
  clone.position.set(-ctr.x * sc, -box.min.y * sc, -ctr.z * sc);
  clone.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          if ('envMapIntensity' in m) m.envMapIntensity = 1.25;
          if ('roughness' in m && m.roughness > 0.75) m.roughness = 0.6;
        });
      }
    }
  });
  const wrap = new THREE.Group();
  wrap.add(clone);
  wrap.userData.preserveSharedAssets = true;
  return wrap;
}

export function loadKilljoyTurretGLB() {
  return getCachedSpecialProp('killjoy_turret_world', 'killjoy/turret.glb', buildKilljoyTurretProto);
}

export function createKilljoyTurretMesh(isPreview = false) {
  const grp = new THREE.Group();
  grp.userData.preserveSharedAssets = true;

  const applyInstance = (inst) => {
    if (isPreview) {
      inst.traverse((o) => {
        if (o.isMesh && o.material) {
          if (Array.isArray(o.material)) {
            o.material = o.material.map((m) => {
              const cm = m.clone();
              cm.transparent = true;
              cm.opacity = 0.58;
              cm.depthWrite = false;
              return cm;
            });
          } else {
            const cm = o.material.clone();
            cm.transparent = true;
            cm.opacity = 0.58;
            cm.depthWrite = false;
            o.material = cm;
          }
        }
      });
    }
    inst.userData.preserveSharedAssets = true;
    grp.add(inst);
    grp.userData.hasTurretGLB = true;
  };

  if (specialPropProtoCache.has('killjoy_turret_world')) {
    applyInstance(SkeletonUtils.clone(specialPropProtoCache.get('killjoy_turret_world')));
    return grp;
  }

  const fallbackGrp = new THREE.Group();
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

  // Bipedal legs + circular hip wheels (fallback while GLB loads)
  for (const side of [-1, 1]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.09, 14), matLight);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(side * 0.24, 0.56, 0.04);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.10), matDark);
    leg.position.set(side * 0.22, 0.28, 0.08);
    leg.rotation.x = -0.22;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.26), matDark);
    foot.position.set(side * 0.22, 0.03, 0.16);
    fallbackGrp.add(wheel, leg, foot);
  }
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
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 8, 14, Math.PI * 1.2), matOrange);
  belt.position.set(-0.18, 0.94, -0.06);
  belt.rotation.y = Math.PI / 2;
  const canisterBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.32, 14), matLight);
  canisterBase.position.set(0, 1.02, -0.34);
  const canisterTop = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.26, 14), matYellow);
  canisterTop.position.set(0, 1.30, -0.34);
  fallbackGrp.add(torso, head, shroud, muzzleFrame, barrel, sensor, belt, canisterBase, canisterTop);
  grp.add(fallbackGrp);

  loadKilljoyTurretGLB()
    .then((inst) => {
      if (fallbackGrp.parent === grp) {
        grp.remove(fallbackGrp);
        fallbackGrp.traverse((o) => {
          if (o.isMesh) {
            o.geometry?.dispose?.();
            if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose?.());
            else o.material?.dispose?.();
          }
        });
      }
      applyInstance(inst);
    })
    .catch(() => {});

  return grp;
}

// ==================== STEVE FISHING ROD (C — MATCHED BLOCKY STEVE ARM + NO SPIN) ====================
export function createSteveFishingRodViewmodel(agentOrColors = null) {
  const st = resolveAgentHandProfile(agentOrColors, 'steve');
  const g = new THREE.Group();
  const matWood = new THREE.MeshStandardMaterial({ color: 0x7c4a2d, roughness: 0.72 });
  const matSpool = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45 });
  const matBand = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.65 });
  const matLeaf = new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.7 });
  const matHook = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.7, roughness: 0.25 });
  const matSleeve = new THREE.MeshStandardMaterial({ color: st.sleevePrimaryHex || 0x06b6d4, roughness: 0.68 });
  const matSkin = new THREE.MeshStandardMaterial({ color: st.skinHex || 0xc68642, roughness: 0.64 });

  const steveArm = new THREE.Group();
  const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.086, 0.24), matSleeve);
  sleeve.position.set(0.055, -0.16, 0.16);
  sleeve.rotation.set(0.32, -0.20, -0.08);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.082, 0.098), matSkin);
  hand.position.set(0.015, -0.095, 0.03);
  hand.rotation.set(0.24, -0.18, 0.05);
  steveArm.add(sleeve, hand);
  g.add(steveArm);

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

// ==================== STEVE MINECRAFT SHIELD (Q — LEFT HAND + BLOCKY ARM) ====================
export function createSteveShieldMesh(agentOrColors = null) {
  const st = resolveAgentHandProfile(agentOrColors, 'steve');
  const g = new THREE.Group();
  const matIron = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.35 });
  const matPlank = new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.8 });
  const matSleeve = new THREE.MeshStandardMaterial({ color: st.sleevePrimaryHex || 0x06b6d4, roughness: 0.68 });
  const matSkin = new THREE.MeshStandardMaterial({ color: st.skinHex || 0xc68642, roughness: 0.64 });

  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.44, 0.026), matIron);
  const plank = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.40, 0.030), matPlank);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.11, 0.065), matIron);
  handle.position.set(0, 0, 0.042);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.084, 0.24), matSleeve);
  arm.position.set(-0.04, -0.08, 0.16);
  arm.rotation.set(0.32, 0.25, 0);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.078, 0.088), matSkin);
  hand.position.set(-0.01, -0.02, 0.06);
  g.add(frame, plank, handle, arm, hand);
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

// ==================== STEVE GOLDEN APPLE (E — RIGHT HAND BLOCKY ARM + APPLE) ====================
export function createSteveGoldenAppleViewmodel(agentOrColors = null) {
  const st = resolveAgentHandProfile(agentOrColors, 'steve');
  const g = new THREE.Group();
  const matSleeve = new THREE.MeshStandardMaterial({ color: st.sleevePrimaryHex || 0x06b6d4, roughness: 0.68 });
  const matSkin = new THREE.MeshStandardMaterial({ color: st.skinHex || 0xc68642, roughness: 0.64 });

  const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.086, 0.24), matSleeve);
  sleeve.position.set(0.065, -0.11, 0.16);
  sleeve.rotation.set(0.35, -0.22, -0.10);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.084, 0.096), matSkin);
  hand.position.set(0.02, -0.055, 0.04);
  hand.rotation.set(0.22, -0.18, 0.05);
  g.add(sleeve, hand);

  const appleWrap = new THREE.Group();
  appleWrap.position.set(0, 0.012, -0.02);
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

function createAgentAbilityHand(st, pose = 'palm') {
  const tex = getTacticalHandPBRTextures(st);
  const grp = new THREE.Group();
  const isBare = st.sleeveStyle === 'bare_forearm' || st.gloveType === 'bare_hand';
  const isRobot = st.sleeveStyle === 'robotic' || st.sleeveStyle === 'hydraulic';
  const isFullGlove = st.gloveType === 'full_glove' || st.gloveType === 'robot_claw' || st.gloveType === 'wrapped';

  const matSkin = new THREE.MeshStandardMaterial({ map: tex.skinMap, roughness: 0.56, metalness: 0.03 });
  const matGlove = isBare
    ? matSkin
    : new THREE.MeshStandardMaterial({
        map: tex.gloveMap, bumpMap: tex.gloveBump, bumpScale: 0.004,
        roughness: isRobot ? 0.30 : 0.50, metalness: isRobot ? 0.72 : 0.18,
      });
  const matArmor = new THREE.MeshStandardMaterial({
    color: st.sleeveSecondaryHex || 0x1e293b, roughness: 0.36, metalness: isRobot ? 0.78 : 0.42,
  });
  const matSleeve = st.sleeveStyle === 'bare_forearm'
    ? matSkin
    : new THREE.MeshStandardMaterial({
        map: tex.sleeveMap, bumpMap: tex.sleeveBump, bumpScale: 0.004,
        roughness: isRobot ? 0.32 : 0.62, metalness: isRobot ? 0.65 : 0.10,
      });
  const matAccent = new THREE.MeshStandardMaterial({
    color: st.accentHex || 0x38bdf8, emissive: st.accentHex || 0x38bdf8, emissiveIntensity: 0.4, roughness: 0.25,
  });

  // For Deadlock prosthetic_left, ability channeling uses her cybernetic prosthetic left hand when on left/default
  const useLeftProsthetic = st.sleeveStyle === 'prosthetic_left' && (pose === 'palm' || pose === 'wrist_bracer' || pose === 'splay');
  const handMat = useLeftProsthetic
    ? new THREE.MeshStandardMaterial({ color: st.leftGloveHex || 0x475569, metalness: 0.85, roughness: 0.22 })
    : matGlove;
  const armMat = useLeftProsthetic
    ? new THREE.MeshStandardMaterial({ color: st.leftSleeveHex || 0x94a3b8, metalness: 0.82, roughness: 0.24 })
    : matSleeve;
  const tipMat = useLeftProsthetic ? handMat : (isFullGlove ? handMat : matSkin);

  if (st.sleeveStyle === 'blocky') {
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.084, 0.20), armMat);
    sleeve.position.set(0.04, -0.115, 0.16);
    sleeve.rotation.set(0.32, -0.15, 0);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.080, 0.068, 0.095), matSkin);
    palm.position.set(0.015, -0.085, 0.04);
    grp.add(sleeve, palm);
    return grp;
  }

  const pWrist = new THREE.Vector3(0.025, -0.102, 0.085);
  const pElbow = new THREE.Vector3(0.115, -0.225, 0.295);
  const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 1.0, 16), armMat);
  orientArmLimb(forearm, pWrist, pElbow);
  grp.add(forearm);

  const cuffMat = st.cuffHex
    ? new THREE.MeshStandardMaterial({ color: st.cuffHex, roughness: 0.34, metalness: 0.22 })
    : matArmor;
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.008, 8, 16), cuffMat);
  cuff.position.copy(pWrist);
  cuff.lookAt(pElbow);
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.0035, 6, 16), matAccent);
  stripe.position.copy(pWrist).lerp(pElbow, 0.15);
  stripe.lookAt(pElbow);
  grp.add(cuff, stripe);
  buildArmStyleDetails(grp, pWrist, pElbow, st, matArmor, matAccent, useLeftProsthetic ? 'left' : 'right');

  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 12), handMat);
  palm.scale.set(1.02, 0.56, 1.24);
  palm.position.set(0.014, -0.088, 0.032);
  grp.add(palm);

  if (st.id === 'kirby') {
    palm.scale.set(1.3, 1.15, 1.2);
    palm.position.set(0.012, -0.090, 0.045);
    return grp;
  }

  const curlA = pose === 'fist' ? 0.92 : pose === 'splay' ? -0.18 : pose === 'wrist_bracer' ? 0.55 : 0.28;
  const curlB = pose === 'fist' ? 0.98 : pose === 'splay' ? -0.12 : pose === 'wrist_bracer' ? 0.65 : 0.36;
  for (let i = 0; i < 4; i++) {
    const f = buildJointedFinger(0.030, 0.022, 0.0080 - i * 0.0004, handMat, tipMat, curlA, curlB, 1, matArmor);
    f.position.set(-0.016 + i * 0.018, -0.084, -0.014);
    f.rotation.set(-Math.PI * 0.44 + (pose === 'splay' ? 0.16 : 0), (i - 1.5) * (pose === 'splay' ? 0.16 : 0.06), 0);
    grp.add(f);
  }
  const thumb = buildJointedFinger(0.024, 0.018, 0.009, handMat, tipMat, 0.15, 0.22, 1, matArmor);
  thumb.position.set(-0.026, -0.080, 0.022);
  thumb.rotation.set(-Math.PI * 0.38, 0.45, 0.2);
  grp.add(thumb);
  return grp;
}

// ==================== FIRST-PERSON ABILITY PROPS (ALL 31 CHAMPIONS, ZERO GENERIC FALLBACKS) ====================
export function createFirstPersonAbilityProp(propType, agentOrColors = null, color = 0x38bdf8, params = {}) {
  const inferredId = inferAgentIdFromProp(propType);
  const st = resolveAgentHandProfile(agentOrColors, inferredId);

  if (propType === 'sova_bow') {
    return createSovaBowViewmodel(params.sovaBow || 'shock', agentOrColors || st);
  }
  if (propType === 'steve_rod') {
    return createSteveFishingRodViewmodel(agentOrColors || st);
  }
  if (propType === 'steve_apple') {
    return createSteveGoldenAppleViewmodel(agentOrColors || st);
  }

  const grp = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.position.set(0.18, -0.18, -0.44);
  grp.add(pivot);

  const matPri = new THREE.MeshStandardMaterial({ color: st.sleevePrimaryHex ?? color, roughness: 0.42, metalness: 0.35 });
  const matSec = new THREE.MeshStandardMaterial({ color: st.sleeveSecondaryHex ?? 0x1e293b, roughness: 0.45, metalness: 0.38 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.32, metalness: 0.78 });
  const matSteel = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.24, metalness: 0.86 });
  const matAcc = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.15, roughness: 0.22, metalness: 0.3 });
  const matGold = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.86, roughness: 0.22 });

  let handPose = 'palm';

  if (propType === 'chamber_pistol') {
    handPose = 'fist';
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.056, 0.24), matDark);
    const goldTop = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.026, 0.22), matGold);
    goldTop.position.set(0, 0.035, -0.02);
    const whiteGrip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.095, 0.044), new THREE.MeshStandardMaterial({ color: 0x86efac, roughness: 0.35 }));
    whiteGrip.position.set(0, -0.055, 0.07);
    whiteGrip.rotation.x = -0.28;
    pivot.add(frame, goldTop, whiteGrip);
  } else if (propType === 'chamber_card') {
    handPose = 'pinch';
    const card = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.008), new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.75, metalness: 0.85, roughness: 0.2 }));
    const seal = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.005, 8, 18), matDark);
    seal.position.z = 0.006;
    pivot.add(card, seal);
  } else if (propType === 'chamber_ult') {
    handPose = 'palm';
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.22), matGold);
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.025, 0.10), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    const inlay = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.02, 0.16), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 }));
    inlay.position.y = -0.03;
    pivot.add(frame, core, inlay);
  } else if (propType === 'jett_knives') {
    handPose = 'splay';
    for (let i = -2; i <= 2; i++) {
      const kunai = new THREE.Group();
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.16, 4), matAcc);
      blade.rotation.x = -Math.PI / 2;
      kunai.position.set(i * 0.055, Math.abs(i) * 0.018, -0.08 - Math.abs(i) * 0.02);
      kunai.rotation.z = -i * 0.12;
      kunai.add(blade);
      pivot.add(kunai);
    }
  } else if (propType === 'jett_wind') {
    handPose = 'splay';
    grp.userData.noSpin = true;
    const matWind = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0x38bdf8, emissiveIntensity: 0.95, transparent: true, opacity: 0.84, side: THREE.DoubleSide });
    for (let i = 0; i < 3; i++) {
      const ribbon = new THREE.Mesh(new THREE.TorusGeometry(0.075 + i * 0.024, 0.008 - i * 0.0015, 8, 24, Math.PI * 1.45), matWind);
      ribbon.rotation.set(Math.PI * 0.32 + i * 0.28, i * 0.9, i * 0.5);
      ribbon.position.set(0, 0.015 + i * 0.018, -0.02);
      pivot.add(ribbon);
    }
    const swirlCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.035, 1), new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.78 }));
    swirlCore.position.y = 0.02;
    pivot.add(swirlCore);
  } else if (propType === 'breach_gauntlet') {
    handPose = 'fist';
    const fist = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.24), new THREE.MeshStandardMaterial({ color: 0xc2410c, metalness: 0.72, roughness: 0.3 }));
    const pistonL = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.20, 8), matGold);
    pistonL.rotation.x = Math.PI / 2;
    pistonL.position.set(-0.078, 0.02, 0);
    const pistonR = pistonL.clone();
    pistonR.position.x = 0.078;
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.014, 8, 18), matAcc);
    coil.position.z = -0.09;
    pivot.add(fist, pistonL, pistonR, coil);
  } else if (propType === 'raze_bazooka') {
    handPose = 'fist';
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.070, 0.070, 0.58, 16), new THREE.MeshStandardMaterial({ color: 0x3f4d3b, metalness: 0.45, roughness: 0.42 }));
    tube.rotation.x = Math.PI / 2;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.22, 16), new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.38 }));
    band.rotation.x = Math.PI / 2;
    band.position.z = -0.08;
    const tealStripe = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.076, 0.05, 16), new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.4 }));
    tealStripe.rotation.x = Math.PI / 2;
    tealStripe.position.z = 0.08;
    const rocket = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.16, 10), new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xd97706, emissiveIntensity: 0.6 }));
    rocket.rotation.x = -Math.PI / 2;
    rocket.position.z = -0.34;
    pivot.add(tube, band, tealStripe, rocket);
  } else if (propType === 'raze_boombot') {
    handPose = 'palm';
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
  } else if (propType === 'raze_satchel') {
    handPose = 'palm';
    grp.userData.noSpin = true;
    const matTeal = new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.46, metalness: 0.22 });
    const matOrange = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42, metalness: 0.25 });
    const matLed = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.062, 0.105), matTeal);
    const topLid = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.018, 0.092), matOrange);
    topLid.position.y = 0.036;
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.072, 0.114), matDark);
    const detBox = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.022, 0.036), matDark);
    detBox.position.set(0.024, 0.050, -0.015);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.010, 8, 8), matLed);
    led.position.set(0.024, 0.062, -0.015);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.065, 6), matSteel);
    antenna.position.set(-0.045, 0.068, 0.025);
    pivot.add(pack, topLid, strap, detBox, led, antenna);
  } else if (propType === 'raze_grenade') {
    handPose = 'fist';
    const matOrange = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.36, metalness: 0.35 });
    const matTeal = new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.40, metalness: 0.35 });
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.046, 0.135, 16), matOrange);
    const bandMid = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.034, 16), matTeal);
    const bandYellow = new THREE.Mesh(new THREE.CylinderGeometry(0.051, 0.051, 0.014, 16), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
    bandYellow.position.y = -0.036;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.044, 0.028, 14), matDark);
    cap.position.y = 0.080;
    const spoon = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.095, 0.022), matSteel);
    spoon.position.set(0.048, 0.032, 0);
    spoon.rotation.z = -0.18;
    const pin = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0035, 6, 12), matGold);
    pin.position.set(-0.035, 0.085, 0);
    pivot.add(shell, bandMid, bandYellow, cap, spoon, pin);
  } else if (propType === 'miks_grenade') {
    handPose = 'palm';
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
  } else if (propType === 'miks_speaker') {
    handPose = 'palm';
    const matTeal = new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.34, metalness: 0.45 });
    const matLime = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.050, 0.135, 16), matDark);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.026, 0.024, 16), matTeal);
    cone.position.y = 0.072;
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.006, 8, 20), matLime);
    ring1.rotation.x = Math.PI / 2;
    ring1.position.y = 0.032;
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.005, 8, 20), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = -0.022;
    const eqBar = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.08, 0.012), matLime);
    eqBar.position.set(0, 0.005, -0.054);
    pivot.add(cyl, cone, ring1, ring2, eqBar);
  } else if (propType === 'clove_orb') {
    handPose = 'palm';
    const matPinkCore = new THREE.MeshStandardMaterial({ color: 0xf472b6, emissive: 0xdb2777, emissiveIntensity: 1.35, roughness: 0.2 });
    const matWing = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65, side: THREE.DoubleSide });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.054, 16, 14), matPinkCore);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.007, 8, 22), new THREE.MeshBasicMaterial({ color: 0xf472b6 }));
    halo.rotation.x = Math.PI * 0.35;
    pivot.add(core, halo);
    for (const s of [-1, 1]) {
      const upperWing = new THREE.Mesh(new THREE.CircleGeometry(0.052, 6), matWing);
      upperWing.position.set(s * 0.068, 0.032, 0);
      upperWing.rotation.y = s * -0.45;
      upperWing.scale.set(1.25, 0.85, 1);
      const lowerWing = new THREE.Mesh(new THREE.CircleGeometry(0.038, 6), new THREE.MeshBasicMaterial({ color: 0xe879f9, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
      lowerWing.position.set(s * 0.054, -0.026, 0);
      lowerWing.rotation.y = s * -0.45;
      pivot.add(upperWing, lowerWing);
    }
  } else if (propType === 'phoenix_flame') {
    handPose = 'splay';
    const matEmber = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const matOuterFlame = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 1.4, transparent: true, opacity: 0.86, roughness: 0.2 });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 12), matEmber);
    core.position.y = 0.01;
    pivot.add(core);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const tongue = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.125 - (i % 2) * 0.025, 6), matOuterFlame);
      tongue.position.set(Math.cos(a) * 0.026, 0.055, Math.sin(a) * 0.026);
      tongue.rotation.z = -Math.cos(a) * 0.32;
      tongue.rotation.x = Math.sin(a) * 0.32;
      pivot.add(tongue);
    }
    const centerPlume = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.155, 7), matOuterFlame);
    centerPlume.position.y = 0.072;
    pivot.add(centerPlume);
  } else if (propType === 'veto_vortex') {
    handPose = 'splay';
    const matObs = new THREE.MeshStandardMaterial({ color: 0x1e1b2e, emissive: 0x5b21b6, emissiveIntensity: 0.7, metalness: 0.6, roughness: 0.25 });
    const matCyan = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), matObs);
    shard.scale.set(0.78, 1.35, 0.78);
    const veinRing = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.007, 8, 22), matCyan);
    veinRing.rotation.x = Math.PI * 0.36;
    const voidRing = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.010, 8, 18), new THREE.MeshBasicMaterial({ color: 0x7c3aed }));
    voidRing.rotation.y = Math.PI * 0.38;
    pivot.add(shard, veinRing, voidRing);
  } else if (propType === 'veto_crystal') {
    handPose = 'palm';
    const matPod = new THREE.MeshStandardMaterial({ color: 0x6d28d9, emissive: 0x4c1d95, emissiveIntensity: 0.85, roughness: 0.24, metalness: 0.45 });
    const core = new THREE.Mesh(new THREE.DodecahedronGeometry(0.056, 0), matPod);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.034, 0), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
    gem.position.y = 0.045;
    pivot.add(core, gem);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const prong = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.09, 5), matDark);
      prong.position.set(Math.cos(a) * 0.058, 0.018, Math.sin(a) * 0.058);
      prong.rotation.z = -Math.cos(a) * 0.45;
      prong.rotation.x = Math.sin(a) * 0.45;
      pivot.add(prong);
    }
  } else if (propType === 'harbor_bracelet') {
    handPose = 'wrist_bracer';
    const matAqua = new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x22d3ee, emissiveIntensity: 0.9, transparent: true, opacity: 0.82 });
    const cuffBase = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.052, 0.075, 16, 1, true), matGold);
    cuffBase.rotation.x = Math.PI * 0.35;
    const runeBand = new THREE.Mesh(new THREE.TorusGeometry(0.057, 0.008, 8, 20), matAqua);
    runeBand.rotation.x = Math.PI * 0.35;
    const waterSwirl = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.012, 8, 24, Math.PI * 1.6), matAqua);
    waterSwirl.rotation.set(0.4, 0.6, 0.2);
    pivot.add(cuffBase, runeBand, waterSwirl);
  } else if (propType === 'harbor_orb') {
    handPose = 'palm';
    const matWater = new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x0891b2, emissiveIntensity: 0.85, transparent: true, opacity: 0.82, roughness: 0.12 });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.068, 20, 16), matWater);
    const bandA = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.008, 8, 22), matGold);
    bandA.rotation.x = Math.PI / 3;
    const bandB = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.008, 8, 22), matGold);
    bandB.rotation.y = Math.PI / 3;
    const foam = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.006, 6, 20), new THREE.MeshBasicMaterial({ color: 0xa5f3fc }));
    foam.rotation.x = Math.PI / 2;
    pivot.add(sphere, bandA, bandB, foam);
  } else if (propType === 'neon_bolt') {
    handPose = 'splay';
    grp.userData.noSpin = true;
    const matCyan = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const matYel = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const boltPts = [
      [-0.055, -0.01, 0], [-0.02, 0.045, -0.02], [0.015, -0.005, -0.01], [0.055, 0.055, -0.03],
    ];
    for (let i = 0; i < boltPts.length - 1; i++) {
      const a = new THREE.Vector3(...boltPts[i]);
      const b = new THREE.Vector3(...boltPts[i + 1]);
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.0, 6), i % 2 === 0 ? matCyan : matYel);
      orientArmLimb(seg, a, b);
      pivot.add(seg);
    }
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 10), matCyan);
    core.position.set(0, 0.02, -0.015);
    pivot.add(core);
  } else if (propType === 'omen_tp' || propType === 'omen_orb') {
    handPose = 'splay';
    const matVoid = new THREE.MeshStandardMaterial({ color: 0x090817, emissive: 0x1e1b4b, emissiveIntensity: 0.75, roughness: 0.35 });
    const matMist = new THREE.MeshBasicMaterial({ color: 0x6366f1, transparent: true, opacity: 0.72 });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.068, 18, 14), matVoid);
    const eyeSlit = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.010, 0.012), new THREE.MeshBasicMaterial({ color: 0x818cf8 }));
    eyeSlit.position.z = 0.066;
    const bandA = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.010, 8, 22), matMist);
    bandA.rotation.x = Math.PI * 0.32;
    const bandB = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.008, 8, 22), new THREE.MeshBasicMaterial({ color: 0x312e81 }));
    bandB.rotation.y = Math.PI * 0.40;
    pivot.add(core, eyeSlit, bandA, bandB);
  } else if (propType === 'yoru_clone') {
    handPose = 'pinch';
    const matHolo = new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x2563eb, emissiveIntensity: 1.1, transparent: true, opacity: 0.85 });
    const kunaiBody = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.14, 4), matHolo);
    kunaiBody.position.y = 0.04;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.005, 6, 14), new THREE.MeshBasicMaterial({ color: 0xf97316 }));
    ring.position.y = -0.048;
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.005, 6, 6), new THREE.MeshBasicMaterial({ color: 0x60a5fa }));
    pivot.add(kunaiBody, ring, frame);
  } else if (propType === 'yoru_rift') {
    handPose = 'palm';
    const matCobalt = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, emissive: 0x38bdf8, emissiveIntensity: 1.25, roughness: 0.18 });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), matCobalt);
    const tearRing = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.009, 6, 18), new THREE.MeshBasicMaterial({ color: 0xf97316 }));
    tearRing.rotation.set(0.6, 0.5, 0);
    for (let i = 0; i < 4; i++) {
      const shard = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.055, 4), new THREE.MeshBasicMaterial({ color: 0x60a5fa }));
      const a = (i / 4) * Math.PI * 2;
      shard.position.set(Math.cos(a) * 0.078, Math.sin(a) * 0.078, 0);
      shard.rotation.z = a - Math.PI / 2;
      pivot.add(shard);
    }
    pivot.add(core, tearRing);
  } else if (propType === 'yoru_mask') {
    handPose = 'two_hand_cup';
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
  } else if (propType === 'waylay_light') {
    handPose = 'splay';
    const matGoldPrism = new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xfacc15, emissiveIntensity: 1.2, transparent: true, opacity: 0.88, roughness: 0.1 });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.062, 0), matGoldPrism);
    crystal.scale.set(0.75, 1.45, 0.75);
    const beamA = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.008, 0.022), new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.75 }));
    beamA.rotation.z = 0.45;
    const beamB = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.008, 0.022), new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.70 }));
    beamB.rotation.z = -0.45;
    pivot.add(crystal, beamA, beamB);
  } else if (propType === 'brim_bracer' || propType === 'tejo_tablet') {
    handPose = 'wrist_bracer';
    const isTejo = propType === 'tejo_tablet';
    const bodyCol = isTejo ? 0xf97316 : 0x1e293b;
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(isTejo ? 0.095 : 0.15, 0.016, isTejo ? 0.16 : 0.11),
      new THREE.MeshStandardMaterial({ color: bodyCol, roughness: 0.35, metalness: 0.48 })
    );
    pad.rotation.x = isTejo ? 0.48 : -0.42;
    const holo = new THREE.Mesh(
      new THREE.PlaneGeometry(isTejo ? 0.078 : 0.125, isTejo ? 0.135 : 0.085),
      new THREE.MeshBasicMaterial({ color: isTejo ? 0xfdba74 : color, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    holo.rotation.x = isTejo ? -Math.PI / 2 + 0.48 : -Math.PI / 2 - 0.42;
    holo.position.y = 0.011;
    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.018, 0.024, 16),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
    );
    reticle.rotation.x = holo.rotation.x;
    reticle.position.y = 0.013;
    pivot.add(pad, holo, reticle);
    if (isTejo) grp.userData.noSpin = true;
  } else if (propType === 'brim_molly') {
    handPose = 'fist';
    const matRed = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.38, metalness: 0.35 });
    const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.135, 14), matDark);
    const fuelBand = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.056, 14), matRed);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.025, 12), matGold);
    collar.position.y = 0.078;
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.085, 0.018), matSteel);
    lever.position.set(0.046, 0.03, 0);
    lever.rotation.z = -0.15;
    pivot.add(canister, fuelBand, collar, lever);
  } else if (propType === 'iso_prism') {
    handPose = 'palm';
    const matHex = new THREE.MeshStandardMaterial({ color: 0x9333ea, emissive: 0x7c3aed, emissiveIntensity: 1.15, transparent: true, opacity: 0.86, roughness: 0.15 });
    const hex = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.026, 6), matHex);
    hex.rotation.x = Math.PI / 2;
    const wire = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.006, 6, 6), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
    const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.028, 0), new THREE.MeshBasicMaterial({ color: 0xe9d5ff }));
    pivot.add(hex, wire, inner);
  } else if (propType === 'reyna_eye') {
    handPose = 'palm';
    const matViolet = new THREE.MeshStandardMaterial({ color: 0x9333ea, emissive: 0x7e22ce, emissiveIntensity: 1.25, roughness: 0.2 });
    const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.064, 18, 14), matViolet);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), new THREE.MeshBasicMaterial({ color: 0xf43f5e }));
    iris.scale.set(0.45, 1.15, 0.45);
    iris.position.z = 0.048;
    const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.046, 0.015), matDark);
    pupil.position.z = 0.062;
    const wisp = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.006, 6, 20), new THREE.MeshBasicMaterial({ color: 0xe879f9 }));
    wisp.rotation.x = Math.PI * 0.36;
    pivot.add(eyeball, iris, pupil, wisp);
  } else if (propType === 'sage_orb') {
    handPose = 'palm';
    const matJade = new THREE.MeshStandardMaterial({ color: 0x2dd4bf, emissive: 0x0d9488, emissiveIntensity: 0.9, transparent: true, opacity: 0.78, roughness: 0.12 });
    const outer = new THREE.Mesh(new THREE.IcosahedronGeometry(0.068, 1), matJade);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), new THREE.MeshBasicMaterial({ color: 0x99f6e4 }));
    pivot.add(outer, core);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const shard = new THREE.Mesh(new THREE.ConeGeometry(0.010, 0.040, 4), new THREE.MeshBasicMaterial({ color: 0xccfbf1 }));
      shard.position.set(Math.cos(a) * 0.092, (i % 2 === 0 ? 0.02 : -0.02), Math.sin(a) * 0.092);
      shard.rotation.z = a;
      pivot.add(shard);
    }
  } else if (propType === 'fade_prowler') {
    handPose = 'palm';
    const skull = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.065, 0.125), matDark);
    const snout = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.075, 4), new THREE.MeshStandardMaterial({ color: 0x450a0a, roughness: 0.5 }));
    snout.rotation.x = -Math.PI / 2;
    snout.position.z = -0.09;
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 8), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    eyeL.position.set(-0.026, 0.014, -0.055);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.026;
    pivot.add(skull, snout, eyeL, eyeR);
  } else if (propType === 'fade_knot' || propType === 'fade_eye') {
    handPose = 'palm';
    const matInk = new THREE.MeshStandardMaterial({ color: 0x09090b, emissive: 0x1e1b4b, emissiveIntensity: 0.7, roughness: 0.4 });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.062, 16, 12), matInk);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    pupil.position.z = 0.050;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.008, 6, 18), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
    ring.rotation.x = Math.PI * 0.35;
    pivot.add(orb, pupil, ring);
  } else if (propType === 'astra_star') {
    handPose = 'splay';
    const matStar = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0x9333ea, emissiveIntensity: 0.9, metalness: 0.65, roughness: 0.22 });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), matStar);
    const spikeV = new THREE.Mesh(new THREE.OctahedronGeometry(0.020, 0), matStar);
    spikeV.scale.set(0.6, 3.4, 0.6);
    const spikeH = new THREE.Mesh(new THREE.OctahedronGeometry(0.020, 0), matStar);
    spikeH.scale.set(3.4, 0.6, 0.6);
    const orbit = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.005, 8, 22), matGold);
    orbit.rotation.x = Math.PI * 0.35;
    pivot.add(core, spikeV, spikeH, orbit);
  } else if (propType === 'viper_vial') {
    handPose = 'fist';
    const matAcid = new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x22c55e, emissiveIntensity: 1.2, transparent: true, opacity: 0.85 });
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.145, 14), matAcid);
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.024, 14), matDark);
    capTop.position.y = 0.075;
    const capBot = capTop.clone();
    capBot.position.y = -0.075;
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.11, 0.012), matDark);
    pivot.add(glass, capTop, capBot, strut);
  } else if (propType === 'viper_emitter') {
    handPose = 'palm';
    const matChem = new THREE.MeshStandardMaterial({ color: 0x14532d, metalness: 0.55, roughness: 0.32 });
    const matLime = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.062, 0.052, 16), matChem);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 10), matLime);
    dome.position.y = 0.018;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.007, 8, 18), matLime);
    ring.rotation.x = Math.PI / 2;
    pivot.add(disc, dome, ring);
  } else if (propType === 'killjoy_grenade') {
    handPose = 'palm';
    const matKjYel = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.32, metalness: 0.35 });
    const matKjPurp = new THREE.MeshStandardMaterial({ color: 0x9333ea, emissive: 0x7e22ce, emissiveIntensity: 0.6, roughness: 0.3 });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 14), matKjYel);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.061, 0.061, 0.022, 16), matKjPurp);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.032, 10), matDark);
    pin.position.y = 0.062;
    pivot.add(sphere, band, pin);
  } else if (propType === 'kj_alarmbot') {
    handPose = 'palm';
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.085, 0.12), new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.35 }));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), new THREE.MeshStandardMaterial({ color: 0x9333ea, emissive: 0xa855f7, emissiveIntensity: 0.9 }));
    dome.position.y = 0.042;
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
    eye.position.set(0, 0.01, -0.062);
    pivot.add(chassis, dome, eye);
  } else if (propType === 'killjoy_turret') {
    handPose = 'palm';
    grp.userData.noSpin = true;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.018, 14), matDark);
    pad.position.y = -0.02;
    const holoMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.85 });
    const miniBody = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, 0.085), holoMat);
    miniBody.position.y = 0.048;
    const miniBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.06, 8), holoMat);
    miniBarrel.rotation.x = Math.PI / 2;
    miniBarrel.position.set(0, 0.050, -0.062);
    const miniCan = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.048, 10), new THREE.MeshBasicMaterial({ color: 0xa855f7 }));
    miniCan.position.set(0, 0.065, 0.045);
    pivot.add(pad, miniBody, miniBarrel, miniCan);
  } else if (propType === 'killjoy_lockdown') {
    handPose = 'palm';
    const matKjYel = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.34, metalness: 0.4 });
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.145, 14), matKjYel);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.045, 14), new THREE.MeshBasicMaterial({ color: 0xa855f7 }));
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 0.028, 14), matDark);
    cap.position.y = 0.085;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.09, 0.014), matDark);
      leg.position.set(Math.cos(a) * 0.055, -0.055, Math.sin(a) * 0.055);
      leg.rotation.z = -Math.cos(a) * 0.45;
      leg.rotation.x = Math.sin(a) * 0.45;
      pivot.add(leg);
    }
    pivot.add(pylon, core, cap);
  } else if (propType === 'deadlock_net') {
    handPose = 'palm';
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 14), matSteel);
    const netA = new THREE.Mesh(new THREE.TorusGeometry(0.061, 0.006, 6, 18), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    const netB = netA.clone();
    netB.rotation.y = Math.PI / 2;
    const netC = netA.clone();
    netC.rotation.x = Math.PI / 2;
    pivot.add(sphere, netA, netB, netC);
  } else if (propType === 'deadlock_sensor') {
    handPose = 'palm';
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.078, 0.034, 16), matSteel);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.007, 8, 18), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    ring.rotation.x = Math.PI / 2;
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), new THREE.MeshBasicMaterial({ color: 0x60a5fa }));
    lens.position.y = 0.016;
    pivot.add(disc, ring, lens);
  } else if (propType === 'deadlock_cocoon') {
    handPose = 'wrist_bracer';
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.056, 0.14), matSteel);
    const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.072, 14), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    spool.rotation.z = Math.PI / 2;
    for (const sx of [-0.042, 0.042]) {
      const prong = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.022, 0.095), matDark);
      prong.position.set(sx, 0.01, -0.09);
      pivot.add(prong);
    }
    pivot.add(housing, spool);
  } else if (propType === 'sova_drone' || propType === 'tejo_drone') {
    handPose = 'palm';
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
  } else if (propType === 'gekko_wingman' || propType === 'gekko_mosh' || propType === 'gekko_dizzy' || propType === 'gekko_thrash') {
    handPose = 'palm';
    if (propType === 'gekko_wingman') {
      const fb = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.064, 14, 12), new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 }));
      body.scale.set(0.9, 1.25, 0.9);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.026, 0.045), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      visor.position.set(0, 0.032, -0.048);
      fb.add(body, visor);
      const wrap = new THREE.Group();
      wrap.add(fb);
      wrap.userData.fallback = fb;
      pivot.add(wrap);
      pivot.position.set(0.18, -0.19, -0.44);
      attachGekkoCreatureMesh(wrap, 'gekko_wingman', fb, true);
    } else if (propType === 'gekko_mosh') {
      const blob = new THREE.Mesh(new THREE.DodecahedronGeometry(0.068, 1), new THREE.MeshStandardMaterial({ color: 0x84cc16, emissive: 0x4d7c0f, emissiveIntensity: 0.7, roughness: 0.25 }));
      const belt = new THREE.Mesh(new THREE.TorusGeometry(0.070, 0.008, 6, 16), matPri);
      belt.rotation.x = Math.PI / 2;
      pivot.add(blob, belt);
    } else if (propType === 'gekko_thrash') {
      const fb = new THREE.Group();
      const shark = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0xa855f7, emissive: 0x7e22ce, emissiveIntensity: 0.6 }));
      shark.rotation.x = -Math.PI / 2;
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.06, 4), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      fin.position.set(0, 0.055, 0.01);
      fb.add(shark, fin);
      const wrap = new THREE.Group();
      wrap.add(fb);
      wrap.userData.fallback = fb;
      pivot.add(wrap);
      pivot.position.set(0.18, -0.19, -0.44);
      attachGekkoCreatureMesh(wrap, 'gekko_thrash', fb, true, grp);
    } else {
      const fb = new THREE.Group();
      const dizzy = new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 12), new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.8 }));
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.02, 0.03), matGold);
      brow.position.set(0, 0.03, -0.056);
      fb.add(dizzy, brow);
      const wrap = new THREE.Group();
      wrap.add(fb);
      wrap.userData.fallback = fb;
      pivot.add(wrap);
      pivot.position.set(0.18, -0.19, -0.44);
      attachGekkoCreatureMesh(wrap, 'gekko_dizzy', fb, true);
    }
  } else if (propType === 'skye_wolf' || propType === 'skye_hawk' || propType === 'skye_totem' || propType === 'skye_seekers') {
    handPose = 'palm';
    const matJadeWood = new THREE.MeshStandardMaterial({ color: 0x15803d, emissive: 0x4ade80, emissiveIntensity: 0.75, roughness: 0.42 });
    const carve = new THREE.Mesh(new THREE.DodecahedronGeometry(0.068, 0), matJadeWood);
    if (propType === 'skye_hawk') {
      for (const s of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.012, 0.045), matJadeWood);
        wing.position.set(s * 0.075, 0.015, 0);
        wing.rotation.z = s * 0.35;
        pivot.add(wing);
      }
    }
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.008, 6, 18), matAcc);
    pivot.add(carve, halo);
  } else if (propType === 'kayo_knife' || propType === 'kayo_frag' || propType === 'kayo_flash') {
    handPose = propType === 'kayo_knife' ? 'fist' : 'palm';
    if (propType === 'kayo_knife') {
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
    } else if (propType === 'kayo_frag') {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.032, 16), matDark);
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.038, 12), matAcc);
      pivot.add(disc, core);
    } else {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.125, 14), matDark);
      cyl.rotation.x = -Math.PI * 0.35;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.008, 8, 18), matAcc);
      pivot.add(cyl, ring);
    }
  } else if (propType === 'freddy_claw') {
    handPose = 'splay';
    for (let i = 0; i < 3; i++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.10, 6), matSteel);
      claw.position.set(-0.028 + i * 0.028, 0.01, -0.05);
      claw.rotation.x = -Math.PI * 0.45;
      pivot.add(claw);
    }
  } else if (propType === 'mario_fire') {
    handPose = 'splay';
    const matStem = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.45 });
    const matPetalOuter = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 0.95, roughness: 0.25 });
    const matPetalMid = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 1.05, roughness: 0.22 });
    const matFlowerCore = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 1.25, roughness: 0.2 });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.075, 10), matStem);
    stem.position.y = -0.024;
    for (const sx of [-1, 1]) {
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.012, 0.022), matStem);
      leaf.position.set(sx * 0.028, -0.036, 0);
      leaf.rotation.z = sx * 0.48;
      pivot.add(leaf);
    }
    const outerRing = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.028, 16), matPetalOuter);
    outerRing.rotation.x = Math.PI / 2;
    outerRing.position.y = 0.036;
    outerRing.scale.set(1.18, 1, 0.92);
    const midRing = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.032, 16), matPetalMid);
    midRing.rotation.x = Math.PI / 2;
    midRing.position.y = 0.036;
    midRing.scale.set(1.15, 1, 0.90);
    const coreDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.036, 14), matFlowerCore);
    coreDisc.rotation.x = Math.PI / 2;
    coreDisc.position.y = 0.036;
    for (const ex of [-0.010, 0.010]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.016, 0.040), matDark);
      eye.position.set(ex, 0.038, 0);
      pivot.add(eye);
    }
    const fireball = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 10), matPetalMid);
    fireball.position.set(0.055, 0.078, -0.035);
    pivot.add(stem, outerRing, midRing, coreDisc, fireball);
  } else if (propType === 'mario_shell') {
    handPose = 'palm';
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.35 }));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.012, 8, 18), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));
    rim.rotation.x = Math.PI / 2;
    pivot.add(dome, rim);
  } else if (propType === 'kirby_tomato' || propType === 'kirby_star') {
    handPose = 'palm';
    const isStar = propType === 'kirby_star';
    const mesh = isStar
      ? new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.7 }))
      : new THREE.Mesh(new THREE.SphereGeometry(0.070, 16, 14), new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3 }));
    pivot.add(mesh);
  } else {
    // Bespoke tactical energy emitter (never a bare generic sphere)
    handPose = 'palm';
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.044, 0.09, 6), matSec);
    const emitterCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.046, 0), matAcc);
    emitterCore.position.y = 0.04;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.007, 6, 16), matPri);
    collar.rotation.x = Math.PI / 2;
    pivot.add(housing, emitterCore, collar);
  }

  // Agent-matched first-person holding hand (replaces old generic sphere + torus!)
  const fpHand = createAgentAbilityHand(st, handPose);
  pivot.add(fpHand);

  Object.assign(grp.userData, { pivot, isAbilityProp: true, fpHand, noSpin: true });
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
export function createNeonUltHandsViewmodel(agentOrColors = null) {
  const st = resolveAgentHandProfile(agentOrColors, 'neon');
  const tex = getTacticalHandPBRTextures(st);

  const g = new THREE.Group();
  const matSkin = new THREE.MeshStandardMaterial({ map: tex.skinMap, roughness: 0.54 });
  const matSleeve = new THREE.MeshStandardMaterial({ map: tex.sleeveMap, bumpMap: tex.sleeveBump, bumpScale: 0.004, roughness: 0.56 });
  const matWrap = new THREE.MeshStandardMaterial({ color: st.gloveHex || 0x0f172a, roughness: 0.42, metalness: 0.28 });
  const matBand = new THREE.MeshStandardMaterial({ color: st.cuffHex || 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.45, roughness: 0.25 });
  const matElec = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const fingers = [];

  for (const side of [1, -1]) {
    const hWrap = new THREE.Group();
    hWrap.position.set(side * 0.21, side > 0 ? -0.10 : -0.14, -0.38);
    const pWrist = new THREE.Vector3(side * 0.015, -0.015, 0.045);
    const pElbow = new THREE.Vector3(side * 0.095, -0.125, 0.25);
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.044, 1.0, 14), matSleeve);
    orientArmLimb(forearm, pWrist, pElbow);
    const bioBand = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0065, 8, 16), matBand);
    bioBand.position.copy(pWrist).lerp(pElbow, 0.12);
    bioBand.lookAt(pElbow);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 12), matWrap);
    palm.scale.set(0.95, 0.68, 1.2);
    hWrap.add(forearm, bioBand, palm);

    for (let f = -1.5; f <= 1.5; f += 1) {
      const finger = buildJointedFinger(0.034, 0.026, 0.0082, matWrap, matSkin, -0.14, -0.18, 1);
      finger.position.set(f * 0.016, 0.006, -0.025);
      finger.rotation.set(-Math.PI * 0.46, f * 0.08, 0);
      const tipSpark = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), matElec);
      tipSpark.position.set(f * 0.016, 0.008, -0.098);
      hWrap.add(finger, tipSpark);
      fingers.push(tipSpark);
    }
    // Crackling lightning arc between posed fingers
    for (let a = -1; a <= 1; a++) {
      const arc = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.004, 0.004), matElec);
      arc.position.set(a * 0.018, 0.012, -0.096);
      arc.rotation.z = a * 0.4;
      hWrap.add(arc);
    }
    const arcRing = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.0045, 6, 18), matElec);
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
  const st = resolveAgentHandProfile(agentOrColors);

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
      const armPivot = new THREE.Group();
      const sleeve = new THREE.Mesh(
        new THREE.BoxGeometry(0.095, 0.095, 0.28),
        new THREE.MeshStandardMaterial({ color: st.sleevePrimaryHex || 0x06b6d4, roughness: 0.65, metalness: 0.08 })
      );
      sleeve.position.set(0.07, -0.09, 0.18);
      sleeve.rotation.set(0.38, -0.22, -0.12);
      const hand = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.09, 0.105),
        new THREE.MeshStandardMaterial({ color: st.skinHex || 0xc68642, roughness: 0.62, metalness: 0.05 })
      );
      hand.position.set(0.01, -0.01, 0.03);
      hand.rotation.set(0.28, -0.2, 0.06);
      armPivot.add(sleeve, hand);

      const swordWrap = new THREE.Group();
      swordWrap.position.set(0.01, -0.01, 0.03);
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
          clone.rotation.set(-Math.PI / 2, 0, 0);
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
      const clawWrap = new THREE.Group();
      const rArm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.048, 0.056, 0.28, 14),
        new THREE.MeshStandardMaterial({ color: st.sleevePrimaryHex || 0x78350f, roughness: 0.58, metalness: 0.22 })
      );
      rArm.rotation.x = Math.PI * 0.42;
      rArm.position.set(0.06, -0.09, 0.16);
      const endoRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.050, 0.008, 8, 16),
        new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.85, roughness: 0.25 })
      );
      endoRing.position.set(0.03, -0.05, 0.03);
      const rPalm = new THREE.Mesh(
        new THREE.BoxGeometry(0.105, 0.042, 0.115),
        new THREE.MeshStandardMaterial({ color: st.skinHex || 0x92400e, roughness: 0.52, metalness: 0.25 })
      );
      rPalm.rotation.set(-0.45, -0.25, 0.35);
      rPalm.position.set(0.0, -0.02, -0.03);
      clawWrap.add(rArm, endoRing, rPalm);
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
          wrap.rotation.set(-0.22, Math.PI + 0.18, 0);
          clawWrap.clear();
          clawWrap.add(wrap);
        })
        .catch(() => {});
      g.add(clawWrap);
    } else if (mode === 'fist') {
      const sleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(0.062, 0.072, 0.28, 16),
        new THREE.MeshStandardMaterial({ color: st.sleevePrimaryHex || 0xdc2626, roughness: 0.48 })
      );
      sleeve.rotation.x = Math.PI * 0.45;
      sleeve.position.set(0.04, -0.07, 0.14);
      const cuff = new THREE.Mesh(
        new THREE.TorusGeometry(0.065, 0.018, 10, 20),
        new THREE.MeshStandardMaterial({ color: st.cuffHex || 0xf8fafc, roughness: 0.35 })
      );
      cuff.position.set(0.02, -0.04, 0.01);
      const fist = new THREE.Mesh(
        new THREE.SphereGeometry(0.088, 20, 18),
        new THREE.MeshStandardMaterial({ color: st.gloveHex || 0xf8fafc, roughness: 0.32, metalness: 0.05 })
      );
      fist.scale.set(1.05, 0.95, 1.15);
      fist.position.set(0.01, -0.02, -0.09);
      const thumb = new THREE.Mesh(
        new THREE.SphereGeometry(0.044, 12, 10),
        new THREE.MeshStandardMaterial({ color: st.gloveHex || 0xf8fafc, roughness: 0.34 })
      );
      thumb.position.set(-0.065, 0.015, -0.08);
      g.add(sleeve, cuff, fist, thumb);
    } else {
      const pinkOrbHand = new THREE.Mesh(
        new THREE.SphereGeometry(0.118, 28, 22),
        new THREE.MeshStandardMaterial({
          color: st.skinHex || 0xffb3c8,
          emissive: st.sleevePrimaryHex || 0xf472b6,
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

  if (!isFirstPerson && gunId === 'tour_de_force') {
    const g = new THREE.Group();
    const gunBody = new THREE.Group();
    g.add(gunBody);
    attachTourDeForceBody(gunBody, false);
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
    const { handsGroup, rHandGroup, lHandGroup } = createDetailedFPHands(prof, agentOrColors || st);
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

  const partAlias = {
    Waist: 'Waist',
    Body: 'Body',
    Head: 'Head',
    ArmL: 'ArmL',
    'Left Arm': 'ArmL',
    Left_Arm: 'ArmL',
    ArmR: 'ArmR',
    'Right Arm': 'ArmR',
    Right_Arm: 'ArmR',
    LegL: 'LegL',
    'Left Leg': 'LegL',
    Left_Leg: 'LegL',
    LegR: 'LegR',
    'Right Leg': 'LegR',
    Right_Leg: 'LegR',
  };

  modelRoot.updateMatrixWorld(true);
  modelRoot.traverse((obj) => {
    const nm = obj.name || '';
    const partKey = partAlias[nm];
    if (partKey && !partMap[partKey] && !obj.isBone) {
      partMap[partKey] = {
        node: obj,
        restRotX: obj.rotation.x,
        restRotY: obj.rotation.y,
        restRotZ: obj.rotation.z,
        restPosX: obj.position.x,
        restPosY: obj.position.y,
        restPosZ: obj.position.z,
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

  // Special case: Steve carries his real 3D Diamond Sword in 3rd-person right arm (skip if raw Sketchfab GLB already has Waist + held prop)
  if (u.agentId === 'steve' && u.parts?.ArmR && !u.parts?.Waist) {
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
  const gunWorldScale = gunId === 'tour_de_force' ? 0.96 : 1.08;
  weap.scale.setScalar(gunWorldScale / trueScale);

  // Align gun (-Z muzzle, +Y top) to point straight forward (+Z in character space, +Y up)!
  // Remember weapon is mounted on chest-level tactical weaponAnchor OR rHand!
  // Using body-mounted weaponAnchor synced smoothly to rHand guarantees ZERO crooked/floor-pointing guns!
  if (u.weaponAnchorIsBody) {
    weap.rotation.set(0, Math.PI, 0); // maps gun -Z muzzle -> +Z character forward!
    weap.position.set(0, 0, gunId === 'tour_de_force' ? 0.10 : 0);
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

// ==================== REYNA DISMISS PURPLE LIGHT STREAM ====================
function createReynaStreamGroup() {
  const grp = new THREE.Group();
  grp.visible = false;

  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.36, 2.05, 16, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0x9333ea,
      emissive: 0xc084fc,
      emissiveIntensity: 1.05,
      roughness: 0.2,
      metalness: 0.1,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  core.position.y = 1.08;
  grp.add(core);

  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(0.30, 16, 12),
    new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  orb.position.y = 1.14;
  grp.add(orb);

  const ringColors = [0xe879f9, 0x7e22ce, 0xc084fc];
  const rings = [];
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.45 + i * 0.08, 0.032, 8, 28),
      new THREE.MeshBasicMaterial({
        color: ringColors[i],
        transparent: true,
        opacity: 0.86,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ring.position.y = 0.72 + i * 0.42;
    ring.rotation.x = Math.PI * 0.36 + (i - 1) * 0.26;
    ring.rotation.z = (i - 1) * 0.55;
    grp.add(ring);
    rings.push(ring);
  }

  grp.userData = { core, orb, rings, phase: 0 };
  return grp;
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

  let reynaStreamGrp = null;
  if (agent.id === 'reyna') {
    reynaStreamGrp = createReynaStreamGroup();
    root.add(reynaStreamGrp);
  }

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
    reynaStreamGrp,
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
    castTimer: 0,
    castDur: 0.4,
    castKind: null,
    lastCastStamp: -99,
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

  if (state.alive && state.reynaStream && state.visible !== false) {
    if (!u.reynaStreamGrp) {
      u.reynaStreamGrp = createReynaStreamGroup();
      mesh.add(u.reynaStreamGrp);
    }
    u.body.visible = false;
    if (u.weaponAnchor) u.weaponAnchor.visible = false;
    u.reynaStreamGrp.visible = true;
    const rs = u.reynaStreamGrp.userData;
    rs.phase = (rs.phase || 0) + dt;
    const t = rs.phase;
    u.reynaStreamGrp.position.y = Math.sin(t * 5.2) * 0.1;
    if (rs.core) {
      rs.core.rotation.y = t * 4.2;
      const pulse = 0.92 + 0.14 * Math.sin(t * 7.5);
      rs.core.scale.set(pulse, 1 + 0.06 * Math.sin(t * 6.0), pulse);
    }
    if (rs.orb) {
      rs.orb.scale.setScalar(0.9 + 0.18 * Math.sin(t * 8.4));
    }
    if (rs.rings) {
      for (let i = 0; i < rs.rings.length; i++) {
        const ring = rs.rings[i];
        ring.rotation.y = t * (3.6 + i * 1.4) * (i % 2 === 0 ? 1 : -1);
        ring.rotation.z = Math.sin(t * 3.0 + i * 1.2) * 0.45 + (i - 1) * 0.55;
      }
    }
    return;
  }
  if (u.reynaStreamGrp) u.reynaStreamGrp.visible = false;
  u.body.visible = true;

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

  if (state.castAnim && state.castAnim.stamp !== undefined && state.castAnim.stamp !== u.lastCastStamp) {
    u.lastCastStamp = state.castAnim.stamp;
    u.castKind = state.castAnim.kind || 'arm_raise_cast';
    u.castDur = Math.max(0.15, state.castAnim.dur || 0.42);
    u.castTimer = u.castDur;
  }
  if (u.castTimer > 0) {
    u.castTimer = Math.max(0, u.castTimer - dt);
  }
  const castFrac = u.castTimer > 0 && u.castDur > 0 ? Math.max(0, Math.min(1, 1 - u.castTimer / u.castDur)) : 0;
  const castEnv = u.castTimer > 0 ? Math.sin(castFrac * Math.PI) : 0;
  const activeCast = u.castTimer > 0 ? u.castKind : null;

  const isReload = !!state.reloading;
  const isShooting = !!state.shooting;
  const recoil = isShooting ? Math.sin(u.idlePhase * 16) * 0.06 + 0.06 : 0;

  // Position 3rd-person tactical weapon anchor cleanly in front of chest, aligned horizontally forward!
  if (u.weaponAnchor) {
    u.weaponAnchor.visible = u.showWeapon && state.alive && !activeCast;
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
  const cb = Math.max(0, Math.min(1, state.crouchBlend ?? (state.crouching ? 1 : 0)));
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

    // Two-handed tactical weapon holding arm pose OR 3rd-person ability cast poses
    const applyWeaponArms = (runSwingL = 0, runSwingR = 0) => {
      if (activeCast) {
        const pulse = Math.sin(u.idlePhase * 2.5) * 0.06;
        if (activeCast === 'channel_two_hand') {
          u.body.position.y += castEnv * 0.15 + pulse * 0.4;
          applyCharPose(b.spine1, -0.12 * castEnv, 0, 0);
          applyCharPose(b.spine2, -0.06 * castEnv, pulse * 0.5, 0);
          applyCharPose(b.head, -0.12 * castEnv, 0, 0);
          applyCharPose(b.lShoulder, -1.05 * castEnv, -0.35 * castEnv, 0.35 * castEnv + tShOff);
          applyCharPose(b.rShoulder, -1.05 * castEnv, 0.35 * castEnv, -0.35 * castEnv - tShOff);
        } else if (activeCast === 'slam_ground') {
          const slamPitch = castFrac < 0.35
            ? -(castFrac / 0.35) * 0.85
            : -0.85 + ((castFrac - 0.35) / 0.65) * 1.45;
          applyCharPose(b.spine1, Math.max(-0.2, slamPitch * 0.45), 0, 0);
          applyCharPose(b.lShoulder, -0.85 + slamPitch * 0.55, -0.22, 0.16 + tShOff);
          applyCharPose(b.rShoulder, -0.85 + slamPitch * 0.55, 0.22, -0.16 - tShOff);
        } else if (activeCast === 'bow_draw') {
          applyCharPose(b.spine2, 0.04, -0.45 * castEnv, 0);
          applyCharPose(b.head, 0, 0.36 * castEnv, 0);
          applyCharPose(b.lShoulder, -1.15 * castEnv, -0.15 * castEnv, 0.08 + tShOff);
          applyCharPose(b.rShoulder, -0.95 * castEnv, 0.95 * castEnv, -0.35 - tShOff);
        } else if (activeCast === 'bracer_tap') {
          applyCharPose(b.spine2, 0.08 * castEnv, 0.15 * castEnv, 0);
          applyCharPose(b.lShoulder, -0.88 * castEnv, -0.75 * castEnv, 0.25 + tShOff);
          applyCharPose(b.rShoulder, -0.95 * castEnv, 0.45 * castEnv, -0.22 - tShOff);
        } else if (activeCast === 'mask_don') {
          applyCharPose(b.head, 0.14 * castEnv, 0, 0);
          applyCharPose(b.lShoulder, -1.18 * castEnv, -0.42 * castEnv, 0.28 + tShOff);
          applyCharPose(b.rShoulder, -1.18 * castEnv, 0.42 * castEnv, -0.28 - tShOff);
        } else if (activeCast === 'sprint_lean') {
          const pump = Math.sin(u.idlePhase * 6.5) * 0.55;
          applyCharPose(b.spine1, 0.34 * castEnv, 0, 0);
          applyCharPose(b.lShoulder, -0.45 + pump, -0.12, 0.15 + tShOff);
          applyCharPose(b.rShoulder, -0.45 - pump, 0.12, -0.15 - tShOff);
        } else {
          // 'arm_raise_cast'
          applyCharPose(b.spine2, 0.05 * castEnv, 0.24 * castEnv, 0);
          applyCharPose(b.rShoulder, -1.12 * castEnv, 0.18 * castEnv, -0.12 - tShOff);
          applyCharPose(b.lShoulder, -0.72 * castEnv, -0.32 * castEnv, 0.16 + tShOff);
        }
        resetCharPose(b.rElbow);
        resetCharPose(b.lElbow);
        resetCharPose(b.lClav);
        resetCharPose(b.rClav);
        return;
      }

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
      u.walkPhase += dt * 11.2 * (1 - 0.30 * cb);
      const w = u.walkPhase;
      const lSwing = Math.sin(w);
      const rSwing = Math.sin(w + Math.PI);
      const stride = 1 - 0.45 * cb;

      // Clean athletic stride (clamped knee/foot angles so boots NEVER deform!)
      applyCharPose(b.lHip, -lSwing * 0.56 * stride - 0.68 * cb, 0, 0);
      applyCharPose(b.rHip, -rSwing * 0.56 * stride - 0.68 * cb, 0, 0);
      applyCharPose(b.lKnee, Math.max(0.06, -lSwing * 0.78 * stride + 0.32) + 1.28 * cb, 0, 0);
      applyCharPose(b.rKnee, Math.max(0.06, -rSwing * 0.78 * stride + 0.32) + 1.28 * cb, 0, 0);
      applyCharPose(b.lFoot, lSwing * 0.12 * stride - 0.45 * cb, 0, 0);
      applyCharPose(b.rFoot, rSwing * 0.12 * stride - 0.45 * cb, 0, 0);

      u.body.position.y = Math.abs(Math.sin(w)) * 0.065 * stride - 0.42 * cb;
      applyCharPose(b.spine1, 0.13 + flinch + 0.24 * cb, 0, 0);
      applyCharPose(b.spine2, 0.04 + 0.08 * cb, lSwing * 0.08 * stride + throwSwing * 0.22, 0);
      applyCharPose(b.head, -0.08 - 0.22 * cb, 0, 0);
      applyWeaponArms(lSwing * stride, rSwing * stride);
    } else {
      const squash = u.landTimer > 0 ? Math.sin((u.landTimer / 0.22) * Math.PI) * 0.22 : 0;
      u.body.position.y = -squash * 0.22 - 0.42 * cb;

      applyCharPose(b.lHip, -squash * 0.52 - 0.68 * cb, 0, 0);
      applyCharPose(b.rHip, -squash * 0.52 - 0.68 * cb, 0, 0);
      applyCharPose(b.lKnee, squash * 0.98 + 1.28 * cb, 0, 0);
      applyCharPose(b.rKnee, squash * 0.98 + 1.28 * cb, 0, 0);
      if (cb > 0.01) {
        applyCharPose(b.lFoot, -0.45 * cb, 0, 0);
        applyCharPose(b.rFoot, -0.45 * cb, 0, 0);
      } else {
        resetCharPose(b.lFoot);
        resetCharPose(b.rFoot);
      }

      applyCharPose(b.spine1, breath + squash * 0.16 - recoil * 0.25 + 0.24 * cb, 0, 0);
      applyCharPose(b.spine2, 0.08 * cb, Math.sin(u.idlePhase * 0.55) * 0.04 + throwSwing * 0.22, 0);
      applyCharPose(b.head, -0.22 * cb, Math.sin(u.idlePhase * 0.42) * 0.08, 0);
      applyWeaponArms(0, 0);
    }
    return;
  }

  // ==================== PATH B: ARTICULATED CROSSOVERS (Steve, Mario, Freddy, Kirby) ====================
  if (u.isGLB && u.parts) {
    const p = u.parts;
    const breath = Math.sin(u.idlePhase) * 0.04;
    const isSteveSneak = (state.agentId || u.agentId) === 'steve' && !!p.Waist;
    const strideScale = isSteveSneak ? (1 - 0.35 * cb) : (1 - 0.40 * cb);
    if (state.moving) u.walkPhase += dt * 11.2 * (1 - 0.30 * cb);
    const w = u.walkPhase;
    const lSwing = state.moving ? Math.sin(w) * strideScale : 0;
    const rSwing = state.moving ? Math.sin(w + Math.PI) * strideScale : 0;
    u.body.scale.y = 1;

    if (state.recalling) {
      u.body.position.y = 0.2 + Math.sin(u.idlePhase * 2.5) * 0.08;
      if (p.Waist) {
        p.Waist.node.position.set(p.Waist.restPosX, p.Waist.restPosY, p.Waist.restPosZ);
        p.Waist.node.rotation.x = p.Waist.restRotX;
      }
      if (p.ArmL) p.ArmL.node.rotation.z = p.ArmL.restRotZ + 0.9;
      if (p.ArmR) p.ArmR.node.rotation.z = p.ArmR.restRotZ - 0.9;
      return;
    }

    if (state.inAir) {
      if (p.Waist) {
        p.Waist.node.position.set(p.Waist.restPosX, p.Waist.restPosY, p.Waist.restPosZ);
        p.Waist.node.rotation.x = p.Waist.restRotX;
      }
      if (p.Body) {
        p.Body.node.rotation.x = p.Body.restRotX;
        p.Body.node.position.set(p.Body.restPosX, p.Body.restPosY, p.Body.restPosZ);
      }
      if (p.LegL) {
        p.LegL.node.position.z = p.LegL.restPosZ;
        p.LegL.node.rotation.x = p.LegL.restRotX - 0.55;
      }
      if (p.LegR) {
        p.LegR.node.position.z = p.LegR.restPosZ;
        p.LegR.node.rotation.x = p.LegR.restRotX + 0.25;
      }
      if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.restRotX - 0.75;
      if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.restRotX - 0.95;
    } else if (isSteveSneak) {
      const hipH = Math.abs(p.Waist.restPosY || 75);
      const backZ = -hipH * 0.22 * cb;
      const dropY = hipH * 0.16 * cb;

      u.body.position.y = (state.moving ? Math.abs(Math.sin(w)) * 0.07 * strideScale : 0) - 0.12 * cb;
      p.Waist.node.position.z = p.Waist.restPosZ + backZ;
      p.Waist.node.position.y = p.Waist.restPosY - dropY;
      p.Waist.node.rotation.x = p.Waist.restRotX - 0.52 * cb;
      if (p.Body) {
        p.Body.node.position.y = p.Body.restPosY + breath * 0.35;
        p.Body.node.rotation.x = p.Body.restRotX;
      }
      if (p.Head) {
        p.Head.node.rotation.x = p.Head.restRotX + 0.44 * cb;
        p.Head.node.rotation.y = p.Head.restRotY + Math.sin(u.idlePhase * 0.5) * 0.12;
      }
      if (p.LegL) {
        p.LegL.node.position.z = p.LegL.restPosZ + backZ * 0.85;
        p.LegL.node.rotation.x = p.LegL.restRotX + lSwing * 0.55 + 0.24 * cb;
      }
      if (p.LegR) {
        p.LegR.node.position.z = p.LegR.restPosZ + backZ * 0.85;
        p.LegR.node.rotation.x = p.LegR.restRotX + rSwing * 0.55 + 0.24 * cb;
      }

      if (activeCast) {
        if (activeCast === 'channel_two_hand') {
          u.body.position.y += castEnv * 0.16;
          if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.restRotX - 1.35 * castEnv;
          if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.restRotX - 1.35 * castEnv;
        } else if (activeCast === 'slam_ground') {
          const slam = castFrac < 0.35 ? -(castFrac / 0.35) * 1.1 : 0.85;
          if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.restRotX - 0.9 + slam;
          if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.restRotX - 0.9 + slam;
        } else {
          if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.restRotX - 1.42 * castEnv;
          if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.restRotX - 0.75 * castEnv;
        }
      } else {
        const atkSwing = meleeArc * 1.45 + (isShooting ? 0.65 : 0);
        if (p.ArmR) {
          p.ArmR.node.rotation.x = p.ArmR.restRotX + rSwing * 0.45 - atkSwing;
          p.ArmR.node.rotation.z = p.ArmR.restRotZ - meleeArc * 0.38;
        }
        if (p.ArmL) {
          p.ArmL.node.rotation.x = p.ArmL.restRotX + lSwing * 0.45 - throwSwing * 0.95;
          p.ArmL.node.rotation.z = p.ArmL.restRotZ + breath * 0.6;
        }
      }
    } else {
      u.body.position.y = (state.moving ? Math.abs(Math.sin(w)) * 0.08 * strideScale : 0) - 0.26 * cb;
      if ((state.agentId || u.agentId) === 'kirby') {
        u.body.scale.y = 1 - 0.18 * cb;
      }
      if (p.Body) {
        p.Body.node.position.y = p.Body.restPosY + breath * 0.35;
        p.Body.node.rotation.x = p.Body.restRotX + 0.26 * cb;
      }
      if (p.Head) {
        p.Head.node.rotation.x = p.Head.restRotX - 0.18 * cb;
        p.Head.node.rotation.y = p.Head.restRotY + Math.sin(u.idlePhase * 0.5) * 0.12;
      }
      if (p.LegL) {
        p.LegL.node.position.z = p.LegL.restPosZ;
        p.LegL.node.rotation.x = p.LegL.restRotX + lSwing * 0.62 - 0.32 * cb;
      }
      if (p.LegR) {
        p.LegR.node.position.z = p.LegR.restPosZ;
        p.LegR.node.rotation.x = p.LegR.restRotX + rSwing * 0.62 - 0.32 * cb;
      }

      if (activeCast) {
        if (activeCast === 'channel_two_hand') {
          u.body.position.y += castEnv * 0.16;
          if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.restRotX - 1.35 * castEnv;
          if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.restRotX - 1.35 * castEnv;
        } else if (activeCast === 'slam_ground') {
          const slam = castFrac < 0.35 ? -(castFrac / 0.35) * 1.1 : 0.85;
          if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.restRotX - 0.9 + slam;
          if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.restRotX - 0.9 + slam;
        } else {
          if (p.ArmR) p.ArmR.node.rotation.x = p.ArmR.restRotX - 1.42 * castEnv;
          if (p.ArmL) p.ArmL.node.rotation.x = p.ArmL.restRotX - 0.75 * castEnv;
        }
      } else if (u.showWeapon) {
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
  u.body.position.y = -0.35 * cb;
  if (state.inAir) {
    u.leftLeg.rotation.x = -0.55;
    u.rightLeg.rotation.x = -0.25;
    u.leftArm.rotation.x = -1.1;
    u.rightArm.rotation.x = -1.35;
  } else if (activeCast) {
    u.rightArm.rotation.x = -1.45 * castEnv;
    u.leftArm.rotation.x = activeCast === 'channel_two_hand' ? -1.45 * castEnv : -0.65 * castEnv;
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
