import { AGENTS_TANK_ASSASSIN } from './agents_tank_assassin.js';
import { AGENTS_MARKSMAN_MAGE_SUPPORT } from './agents_marksman_mage_support.js';
import { AGENTS_CROSSOVER } from './agents_crossover.js';

export const ROLE_INFO = {
  tank: { id: 'tank', label: 'Chống chịu', color: '#38bdf8' },
  marksman: { id: 'marksman', label: 'Xạ thủ', color: '#f59e0b' },
  support: { id: 'support', label: 'Hỗ trợ', color: '#22c55e' },
  mage: { id: 'mage', label: 'Pháp sư', color: '#c084fc' },
  assassin: { id: 'assassin', label: 'Sát thủ', color: '#f43f5e' },
};

export const ROLE_ORDER = ['tank', 'marksman', 'support', 'mage', 'assassin'];

export const AGENTS = [
  ...AGENTS_TANK_ASSASSIN,
  ...AGENTS_MARKSMAN_MAGE_SUPPORT,
  ...AGENTS_CROSSOVER,
];

export const AGENT_MAP = Object.fromEntries(AGENTS.map((a) => [a.id, a]));

const portraitCache = new Map();
const abilityIconCache = new Map();
let abilityIconsPreloaded = false;

export function isAbilityIconImage(icon) {
  return typeof icon === 'string' && (icon.startsWith('./') || icon.startsWith('/') || /\.(png|jpe?g|webp|svg)(\?.*)?$/i.test(icon));
}

export function renderAbilityIconHTML(icon, alt = '', cls = 'ab-icon-img') {
  if (isAbilityIconImage(icon)) {
    const safeAlt = String(alt || '').replace(/"/g, '&quot;');
    return `<img class="${cls}" src="${icon}" alt="${safeAlt}" decoding="async" />`;
  }
  return icon || '';
}

export function preloadAbilityIcons() {
  if (abilityIconsPreloaded) return abilityIconCache;
  abilityIconsPreloaded = true;
  const urls = new Set();
  for (const ag of AGENTS) {
    if (isAbilityIconImage(ag?.passive?.icon)) urls.add(ag.passive.icon);
    for (const k of ['C', 'Q', 'E', 'X']) {
      const ic = ag?.abilities?.[k]?.icon;
      if (isAbilityIconImage(ic)) urls.add(ic);
    }
  }
  for (const url of urls) {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    img.decode?.().catch(() => {});
    abilityIconCache.set(url, img);
  }
  return abilityIconCache;
}

// Official HD Valorant Agent portraits cropped from user's sprite sheet & GLB studio renders
const OFFICIAL_AVATAR_IDS = new Set([
  'viper', 'sova', 'skye', 'sage', 'reyna',
  'raze', 'phoenix', 'omen', 'neon', 'killjoy',
  'kayo', 'jett', 'iso', 'harbor', 'gekko',
  'fade', 'deadlock', 'chamber', 'brimstone',
  'breach', 'astra', 'yoru',
  'veto', 'clove', 'miks', 'tejo', 'waylay',
]);

function hexStr(num) {
  return '#' + (num & 0xffffff).toString(16).padStart(6, '0');
}

export function getAgentPortraitDataURL(agentOrId) {
  const agent = typeof agentOrId === 'string' ? AGENT_MAP[agentOrId] : agentOrId;
  if (!agent) return '';
  if (OFFICIAL_AVATAR_IDS.has(agent.id)) {
    return `./assets/avatars/${agent.id}.png`;
  }
  if (portraitCache.has(agent.id)) return portraitCache.get(agent.id);

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  const pCol = hexStr(agent.colors.primary);
  const sCol = hexStr(agent.colors.secondary);
  const aCol = hexStr(agent.colors.accent);
  const skinCol = hexStr(agent.colors.skin);
  const hairCol = hexStr(agent.colors.hair);

  // Background gradient
  const grad = ctx.createRadialGradient(64, 48, 12, 64, 64, 80);
  grad.addColorStop(0, pCol);
  grad.addColorStop(1, '#07101d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle role corner glow
  ctx.strokeStyle = aCol;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 124, 124);

  const style = agent.colors.style;

  if (style === 'steve') {
    // Minecraft Steve square face
    ctx.fillStyle = sCol;
    ctx.fillRect(24, 96, 80, 32);
    ctx.fillStyle = pCol;
    ctx.fillRect(28, 92, 72, 36);
    ctx.fillStyle = skinCol;
    ctx.fillRect(34, 28, 60, 60);
    ctx.fillStyle = hairCol;
    ctx.fillRect(34, 22, 60, 18);
    ctx.fillRect(34, 34, 10, 12);
    ctx.fillRect(84, 34, 10, 12);
    // Eyes
    ctx.fillStyle = '#fff';
    ctx.fillRect(42, 54, 14, 7);
    ctx.fillRect(72, 54, 14, 7);
    ctx.fillStyle = '#4f46e5';
    ctx.fillRect(48, 54, 8, 7);
    ctx.fillRect(72, 54, 8, 7);
    // Mouth/goatee
    ctx.fillStyle = '#451a03';
    ctx.fillRect(52, 72, 24, 10);
  } else if (style === 'kirby') {
    // Pink sphere body + cheeks + big oval eyes
    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.arc(64, 68, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.ellipse(42, 74, 8, 4, 0, 0, Math.PI * 2);
    ctx.ellipse(86, 74, 8, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(52, 56, 6, 12, 0, 0, Math.PI * 2);
    ctx.ellipse(76, 56, 6, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(52, 50, 3, 0, Math.PI * 2);
    ctx.arc(76, 50, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (style === 'freddy') {
    // Freddy bear ears + top hat + snout + glowing eyes
    ctx.fillStyle = pCol;
    ctx.beginPath();
    ctx.arc(32, 34, 14, 0, Math.PI * 2);
    ctx.arc(96, 34, 14, 0, Math.PI * 2);
    ctx.arc(64, 68, 36, 0, Math.PI * 2);
    ctx.fill();
    // Top hat
    ctx.fillStyle = '#111827';
    ctx.fillRect(42, 28, 44, 7);
    ctx.fillRect(48, 8, 32, 22);
    // Snout
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.ellipse(64, 80, 22, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(64, 72, 9, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Glowing eyes
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(50, 56, 6, 0, Math.PI * 2);
    ctx.arc(78, 56, 6, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Humanoid / Tactical Agent stylized portrait
    // Shoulders
    ctx.fillStyle = sCol;
    ctx.beginPath();
    ctx.moveTo(14, 128);
    ctx.lineTo(28, 88);
    ctx.lineTo(100, 88);
    ctx.lineTo(114, 128);
    ctx.closePath();
    ctx.fill();

    // Accent collar
    ctx.fillStyle = pCol;
    ctx.fillRect(42, 86, 44, 18);

    // Head
    ctx.fillStyle = skinCol;
    ctx.beginPath();
    ctx.arc(64, 58, 26, 0, Math.PI * 2);
    ctx.fill();

    // Hair / Hood / Hat / Helmet
    ctx.fillStyle = hairCol;
    if (style === 'hooded') {
      ctx.fillStyle = pCol;
      ctx.beginPath();
      ctx.arc(64, 54, 31, Math.PI * 0.9, Math.PI * 2.1);
      ctx.fill();
    } else if (style === 'mario') {
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(64, 44, 28, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(34, 40, 60, 8);
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(64, 29, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#dc2626';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('M', 64, 33);
      // Mustache
      ctx.fillStyle = '#3b1d0a';
      ctx.fillRect(46, 66, 36, 7);
    } else if (style === 'hat') {
      ctx.fillStyle = pCol;
      ctx.fillRect(28, 36, 72, 7);
      ctx.fillRect(40, 16, 48, 22);
    } else {
      ctx.beginPath();
      ctx.arc(64, 46, 27, Math.PI, 0);
      ctx.fill();
    }

    // Visor or glowing eyes
    if (style === 'visor' || style === 'robot') {
      ctx.fillStyle = aCol;
      ctx.fillRect(44, 50, 40, 10);
    } else {
      ctx.fillStyle = aCol;
      ctx.beginPath();
      ctx.arc(53, 56, 4, 0, Math.PI * 2);
      ctx.arc(75, 56, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Bottom nameplate
  ctx.fillStyle = 'rgba(4,10,20,0.82)';
  ctx.fillRect(0, 104, 128, 24);
  ctx.fillStyle = '#f0e6d2';
  ctx.font = 'bold 13px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(agent.name.slice(0, 12), 64, 121);

  const url = canvas.toDataURL('image/png');
  portraitCache.set(agent.id, url);
  return url;
}
