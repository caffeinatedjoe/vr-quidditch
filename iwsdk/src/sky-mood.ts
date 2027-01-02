// sky-mood.ts — golden hour, dusk, night, and overcast Highlands.
// Pure tables so tests can lock the palettes; pitch.ts applies them.

export const SKY_GOLDEN = 0;
export const SKY_DUSK = 1;
export const SKY_NIGHT = 2;
export const SKY_OVERCAST = 3;
export const SKY_MOOD_COUNT = 4;
export const SKY_BLEND_SEC = 8;

export type SkyMood = {
  id: number;
  name: string;
  skyTint: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sun: number;
  sunIntensity: number;
  exposure: number;
  flameGain: number;
  cloudAmt: number;
  windowBoost: number;
  horizon: number;
  night: number;
};

export const SKY_MOODS: SkyMood[] = [
  {
    id: SKY_GOLDEN,
    name: 'golden',
    skyTint: 0xffffff,
    fog: 0x8d9d7c,
    fogNear: 400,
    fogFar: 1280,
    hemiSky: 0xc8d4de,
    hemiGround: 0x84945c,
    hemiIntensity: 1.36,
    sun: 0xffc878,
    sunIntensity: 1.4,
    exposure: 1.05,
    flameGain: 1,
    cloudAmt: 0.28,
    windowBoost: 1,
    horizon: 0xffffff,
    night: 0,
  },
  {
    id: SKY_DUSK,
    name: 'dusk',
    skyTint: 0x8ea0c8,
    fog: 0x6a6278,
    fogNear: 280,
    fogFar: 1280,
    hemiSky: 0x6a78a0,
    hemiGround: 0x3a4030,
    hemiIntensity: 0.92,
    sun: 0xff8a4a,
    sunIntensity: 0.72,
    exposure: 0.86,
    flameGain: 1.55,
    cloudAmt: 0.18,
    windowBoost: 1.8,
    horizon: 0xb0a0b8,
    night: 0.35,
  },
  {
    id: SKY_NIGHT,
    name: 'night',
    skyTint: 0x1a2744,
    fog: 0x121a2c,
    fogNear: 220,
    fogFar: 1280,
    hemiSky: 0x2a3858,
    hemiGround: 0x141810,
    hemiIntensity: 0.42,
    sun: 0x8aa0c8,
    sunIntensity: 0.18,
    exposure: 0.62,
    flameGain: 1.85,
    cloudAmt: 0.12,
    windowBoost: 2.4,
    horizon: 0x3a4660,
    night: 1,
  },
  {
    id: SKY_OVERCAST,
    name: 'overcast',
    skyTint: 0xb7c0c8,
    fog: 0x9aa3a8,
    fogNear: 260,
    fogFar: 1280,
    hemiSky: 0xb8c2c8,
    hemiGround: 0x6a7458,
    hemiIntensity: 1.18,
    sun: 0xd5dde2,
    sunIntensity: 0.55,
    exposure: 0.98,
    flameGain: 1.15,
    cloudAmt: 0.62,
    windowBoost: 1.25,
    horizon: 0xd0d4d6,
    night: 0.08,
  },
];

export function skyMoodByName(name: string | null): number | null {
  if (!name) return null;
  const n = name.toLowerCase();
  if (n === 'golden' || n === '0') return SKY_GOLDEN;
  if (n === 'dusk' || n === '1') return SKY_DUSK;
  if (n === 'night' || n === '2') return SKY_NIGHT;
  if (n === 'overcast' || n === '3') return SKY_OVERCAST;
  return null;
}

export function nextSkyMood(id: number): number {
  return (id + 1) % SKY_MOOD_COUNT;
}

export function skyMoodAt(id: number): SkyMood {
  return SKY_MOODS[((id % SKY_MOOD_COUNT) + SKY_MOOD_COUNT) % SKY_MOOD_COUNT]!;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpHex(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  const r = Math.round(lerp(ar, br, t));
  const g = Math.round(lerp(ag, bg, t));
  const bl = Math.round(lerp(ab, bb, t));
  return (r << 16) | (g << 8) | bl;
}

export function blendSkyMood(from: SkyMood, to: SkyMood, t: number): SkyMood {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const s = k * k * (3 - 2 * k);
  return {
    id: to.id,
    name: to.name,
    skyTint: lerpHex(from.skyTint, to.skyTint, s),
    fog: lerpHex(from.fog, to.fog, s),
    fogNear: lerp(from.fogNear, to.fogNear, s),
    fogFar: lerp(from.fogFar, to.fogFar, s),
    hemiSky: lerpHex(from.hemiSky, to.hemiSky, s),
    hemiGround: lerpHex(from.hemiGround, to.hemiGround, s),
    hemiIntensity: lerp(from.hemiIntensity, to.hemiIntensity, s),
    sun: lerpHex(from.sun, to.sun, s),
    sunIntensity: lerp(from.sunIntensity, to.sunIntensity, s),
    exposure: lerp(from.exposure, to.exposure, s),
    flameGain: lerp(from.flameGain, to.flameGain, s),
    cloudAmt: lerp(from.cloudAmt, to.cloudAmt, s),
    windowBoost: lerp(from.windowBoost, to.windowBoost, s),
    horizon: lerpHex(from.horizon, to.horizon, s),
    night: lerp(from.night, to.night, s),
  };
}
