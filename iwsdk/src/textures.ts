// textures.ts — CC0 PBR image textures (Poly Haven, downscaled to 512px
// WebP) + golden-hour HDRI (qwantani_sunset, 2048x1024 WebP) +
// procedural Pass 4 canvas atlases (cyclorama panorama, conifer
// canopy). Every URL resolves through BASE_URL so the build works
// locally and under the GitHub Pages subpath (/quest-xr/next/) with
// no 404s.

import * as THREE from '@iwsdk/core';
import type { Texture } from '@iwsdk/core';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

export function assetUrl(rel: string): string {
  const base = import.meta.env.BASE_URL || './';
  return new URL(rel, new URL(base, window.location.href)).href;
}

const cache = new Map<string, Texture>();

// Singleton KTX2 loader (Pass 5): hardware ASTC on Quest 2 / BC7 on
// desktop via the Basis Universal transcoder in public/basis/.
// initTextureLoader must run before any pbrMaps()/sky load.
let ktx2Loader: KTX2Loader | null = null;

export function initTextureLoader(renderer: THREE.WebGLRenderer): void {
  if (ktx2Loader) return;
  ktx2Loader = new KTX2Loader();
  ktx2Loader.setTranscoderPath(assetUrl('basis/'));
  ktx2Loader.detectSupport(renderer);
  for (const p of pendingTex.splice(0)) startKtx2Load(p.file, p.srgb, p.repeat, p.placeholder);
}

export function getKtx2Loader(): KTX2Loader | null {
  return ktx2Loader;
}

function applyTexParams(t: Texture, srgb: boolean, repeat: number): void {
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
}

type PendingTex = { file: string; srgb: boolean; repeat: number; placeholder: THREE.CompressedTexture };
const pendingTex: PendingTex[] = [];

function startKtx2Load(file: string, srgb: boolean, repeat: number, placeholder: THREE.CompressedTexture): void {
  if (!ktx2Loader) {
    pendingTex.push({ file, srgb, repeat, placeholder });
    return;
  }
  ktx2Loader.load(
    assetUrl(file),
    (parsed) => {
      placeholder.image = parsed.image;
      placeholder.mipmaps = parsed.mipmaps;
      placeholder.format = parsed.format;
      placeholder.type = parsed.type;
      placeholder.internalFormat = parsed.internalFormat;
      placeholder.premultiplyAlpha = parsed.premultiplyAlpha;
      placeholder.generateMipmaps = false;
      // Re-apply tiling/colorSpace AFTER the async transcode so the
      // uploaded texture always carries our repeat + sRGB/Linear state.
      placeholder.minFilter = parsed.mipmaps.length === 1
        ? THREE.LinearFilter
        : THREE.LinearMipmapLinearFilter;
      placeholder.magFilter = THREE.LinearFilter;
      applyTexParams(placeholder, srgb, repeat);
      if (parsed.mipmaps.length === 1) placeholder.minFilter = THREE.LinearFilter;
      placeholder.needsUpdate = true;
    },
    undefined,
    () => { /* leave placeholder empty; no fallback asset ships */ },
  );
}

function tex(file: string, srgb: boolean, repeat: number): Texture {
  const key = `${file}|${srgb ? 1 : 0}|${repeat}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // KTX2Loader.load is async-only (returns void, parsed texture arrives
  // in onLoad), so hand materials a placeholder CompressedTexture now
  // and copy the parsed mipmaps/format into it when transcoding lands.
  // Loads requested before initTextureLoader queue and flush on init.
  const placeholder = new THREE.CompressedTexture([], 1, 1);
  placeholder.generateMipmaps = false;
  applyTexParams(placeholder, srgb, repeat);
  cache.set(key, placeholder);
  startKtx2Load(file, srgb, repeat, placeholder);
  return placeholder;
}

export type PbrMaps = {
  map?: Texture;
  normalMap?: Texture;
  roughnessMap?: Texture;
  metalnessMap?: Texture;
};

// name: 'grass' | 'wood' | 'stone' | 'slate' | 'metal' | 'leather'
// The shipped leather set has only normal + roughness files (no albedo
// in public/assets/), so its albedo is never requested — callers use the
// material base colour with the normal/roughness maps. `opts` lets a
// caller skip maps it does not consume instead of uploading them.
export function pbrMaps(
  name: string,
  repeat = 1,
  withMetal = false,
  opts: { albedo?: boolean; roughness?: boolean } = {},
): PbrMaps {
  const out: PbrMaps = {
    normalMap: tex(`assets/${name}_normal_512.ktx2`, false, repeat),
  };
  if (opts.albedo !== false && name !== 'leather') {
    out.map = tex(`assets/${name}_albedo_512.ktx2`, true, repeat);
  }
  if (opts.roughness !== false) {
    out.roughnessMap = tex(`assets/${name}_rough_512.ktx2`, false, repeat);
  }
  if (withMetal) {
    out.metalnessMap = tex(`assets/${name}_metal_512.ktx2`, false, repeat);
  }
  return out;
}

// Heraldic house-banner atlas: one 512×512 canvas holding the four
// Hogwarts House cloths in a 2×2 grid (256px cells). Cloth meshes pick
// their cell per instance with an `aHouse` instanced attribute (see
// makeClothMaterial in pitch.ts), so all four houses cost ONE texture
// upload and zero extra draws. Layout matches the shader offset
// `uv*0.5 + (mod(h,2)*0.5, floor(h/2)*0.5)` with flipY: houses 0,1 in
// the canvas bottom row, 2,3 in the top row.
let atlasCache: Texture | null = null;

export function houseAtlasTexture(): Texture {
  if (atlasCache) return atlasCache;
  const S = 512;
  const C = 256;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const ctx = cv.getContext('2d')!;
  // [primary, secondary, pattern]
  const cells: [string, string, string][] = [
    ['#8B1A1A', '#D4A017', 'gryffindor'],
    ['#1A5C38', '#C8D0D8', 'slytherin'],
    ['#1B3A6B', '#B87333', 'ravenclaw'],
    ['#E0B020', '#1C1C1E', 'hufflepuff'],
  ];
  cells.forEach(([pri, sec, pat], h) => {
    const ox = (h % 2) * C;
    const oy = (1 - (Math.floor(h / 2) + 1) * 0.5) * S; // canvas row for v-offset
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, C, C);
    ctx.clip();
    ctx.fillStyle = pri;
    ctx.fillRect(ox, oy, C, C);
    if (pat === 'gryffindor') {
      // Bold gold centre stripe + pinstripes, gold chevron low.
      ctx.fillStyle = sec;
      ctx.fillRect(ox + C / 2 - 26, oy, 52, C);
      ctx.fillRect(ox + 30, oy, 7, C);
      ctx.fillRect(ox + C - 37, oy, 7, C);
      ctx.beginPath();
      ctx.moveTo(ox + 18, oy + C - 44);
      ctx.lineTo(ox + C / 2, oy + C - 86);
      ctx.lineTo(ox + C - 18, oy + C - 44);
      ctx.lineTo(ox + C - 18, oy + C - 24);
      ctx.lineTo(ox + C / 2, oy + C - 66);
      ctx.lineTo(ox + 18, oy + C - 24);
      ctx.closePath();
      ctx.fill();
    } else if (pat === 'slytherin') {
      // Silver diagonal bend stripes.
      ctx.strokeStyle = sec;
      ctx.lineWidth = 22;
      for (let k = -C; k < C * 2; k += 72) {
        ctx.beginPath();
        ctx.moveTo(ox + k, oy + C + 10);
        ctx.lineTo(ox + k + C, oy - 10);
        ctx.stroke();
      }
      ctx.fillStyle = sec;
      ctx.fillRect(ox, oy, C, 10);
    } else if (pat === 'ravenclaw') {
      // Bronze chevron bands (pointing up) + silver pinstripe.
      ctx.fillStyle = sec;
      for (const cy of [oy + 66, oy + 132, oy + 198]) {
        ctx.beginPath();
        ctx.moveTo(ox + 16, cy + 20);
        ctx.lineTo(ox + C / 2, cy - 20);
        ctx.lineTo(ox + C - 16, cy + 20);
        ctx.lineTo(ox + C - 16, cy + 38);
        ctx.lineTo(ox + C / 2, cy - 2);
        ctx.lineTo(ox + 16, cy + 38);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#C8D0D8';
      ctx.fillRect(ox, oy + C - 14, C, 5);
    } else {
      // Hufflepuff: charcoal centre band + quarter stripes.
      ctx.fillStyle = sec;
      ctx.fillRect(ox + C / 2 - 32, oy, 64, C);
      ctx.fillRect(ox + 28, oy, 12, C);
      ctx.fillRect(ox + C - 40, oy, 12, C);
    }
    // Heraldic trim border (gold/silver for light secondaries, pale
    // version of the secondary on the dark Hufflepuff stripe house).
    ctx.strokeStyle = h === 3 ? '#3a3a3e' : sec;
    ctx.lineWidth = 7;
    ctx.strokeRect(ox + 5, oy + 5, C - 10, C - 10);
    ctx.lineWidth = 2;
    ctx.strokeRect(ox + 14, oy + 14, C - 28, C - 28);
    // Woven cloth grain: fine warp/weft lines + fibre speckle.
    ctx.globalAlpha = 0.06;
    ctx.fillStyle = '#000000';
    for (let y = oy; y < oy + C; y += 3) ctx.fillRect(ox, y, C, 1);
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = '#ffffff';
    for (let x = ox; x < ox + C; x += 3) ctx.fillRect(x, oy, 1, C);
    ctx.globalAlpha = 1;
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.08)';
      ctx.fillRect(ox + Math.random() * C, oy + Math.random() * C, 2, 1);
    }
    // Hem shading: dark pinned top band + free-edge falloff.
    const gTop = ctx.createLinearGradient(0, oy, 0, oy + 30);
    gTop.addColorStop(0, 'rgba(0,0,0,0.30)');
    gTop.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gTop;
    ctx.fillRect(ox, oy, C, 30);
    const gBot = ctx.createLinearGradient(0, oy + C - 44, 0, oy + C);
    gBot.addColorStop(0, 'rgba(0,0,0,0)');
    gBot.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = gBot;
    ctx.fillRect(ox, oy + C - 44, C, 44);
    ctx.restore();
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  atlasCache = t;
  return t;
}

// Pass 4 Layer 1: seamless 2048x512 panoramic atlas shared by BOTH
// merged cyclorama rings (one mono draw). Top half (canvas y 0-255,
// v 0.5-1) = far craggy Highlands peaks. Bottom half (canvas y 256-511,
// v 0-0.5) = nearer rolling hills. The rings sit just behind the
// terrain skirt. Their meadow bases stay opaque through the horizon
// so the 3D ridge meets painted ground of the same color; a fade
// across that band leaves a gap and the hills float. Only the sunk
// cylinder bottoms, well below the ridge, fade out. Every ridge
// function uses integer cycle counts over the width, so the panorama
// wraps seamlessly at the UV seam.
let cycloCache: Texture | null = null;

export function cycloramaTexture(): Texture {
  if (cycloCache) return cycloCache;
  const W = 2048;
  const H = 512;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  const TAU = Math.PI * 2;
  const hash = (i: number): number => {
    const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  // Periodic ridge line: integer cycles only -> seamless wrap.
  const ridgeFn = (base: number, a: [number, number, number, number], ph: number) =>
    (x: number): number => base
      - a[0] * Math.pow(0.5 + 0.5 * Math.sin(TAU * 3 * x / W + ph), 1.35)
      - a[1] * Math.pow(0.5 + 0.5 * Math.sin(TAU * 7 * x / W + ph * 2.7), 2.0)
      - a[2] * Math.sin(TAU * 13 * x / W + ph * 1.3)
      - a[3] * Math.sin(TAU * 29 * x / W + ph * 0.6);
  // Shade each hill down its own slope. A vertical gradient that ends
  // at one canvas row paints a flat shelf, and that shelf is the line
  // between the 3D ridge and the backdrop. Feet still settle on the
  // ridge green so the join matches the ground.
  const parseHex = (hex: string): [number, number, number] => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const ease = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const hillImg = ctx.createImageData(W, H);
  const hill = hillImg.data;
  const paintSlope = (
    ridge: (x: number) => number,
    bottom: number,
    crest: string,
    foot: string,
    shadePx: number,
  ) => {
    const c0 = parseHex(crest);
    const c1 = parseHex(foot);
    for (let x = 0; x < W; x++) {
      const top = ridge(x);
      const y0 = Math.max(0, Math.ceil(top));
      for (let y = y0; y < bottom; y++) {
        const k = ease(0, shadePx, y - top);
        const o = (y * W + x) * 4;
        hill[o] = Math.round(c0[0] + (c1[0] - c0[0]) * k);
        hill[o + 1] = Math.round(c0[1] + (c1[1] - c0[1]) * k);
        hill[o + 2] = Math.round(c0[2] + (c1[2] - c0[2]) * k);
        hill[o + 3] = 255;
      }
    }
  };
  // Bases run to the bottom of the band so a saddle in the 3D ridge
  // still meets painted meadow instead of sky.
  const farBack = ridgeFn(118, [48, 30, 12, 5], 1.2);
  const farFront = ridgeFn(136, [42, 26, 10, 4], 4.1);
  // Feet match the fogged ridge, not a brighter poster green. The
  // shade runs down the visible face so the painted slope keeps
  // falling into the 3D skyline instead of ending on a flat shelf.
  paintSlope(farBack, 256, '#4c6648', '#3e5640', 110);
  paintSlope(farFront, 256, '#4a6446', '#3e5640', 104);
  const midBack = ridgeFn(318, [28, 14, 8, 3], 0.7);
  const midMain = ridgeFn(336, [32, 18, 9, 4], 2.9);
  paintSlope(midBack, 512, '#496346', '#3e5640', 96);
  paintSlope(midMain, 512, '#476244', '#3e5640', 90);
  ctx.putImageData(hillImg, 0, 0);
  // Lit caps stay on the high crests, above the terrain contact.
  for (let x = 0; x < W; x += 6) {
    const y = farFront(x);
    if (y > 150) continue;
    let isMax = true;
    for (let dx = -24; dx <= 24; dx += 8) {
      if (farFront((x + dx + W) % W) < y - 1) { isMax = false; break; }
    }
    if (!isMax) continue;
    const g = ctx.createRadialGradient(x, y + 5, 0, x, y + 5, 26);
    g.addColorStop(0, 'rgba(214,214,176,0.28)');
    g.addColorStop(1, 'rgba(214,214,176,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y + 5, 26, 10, 0, 0, TAU);
    ctx.fill();
  }
  // Meadow grain follows the slope and fades before the feet, so it
  // does not redraw a seam against the ridge.
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 1400; i++) {
    const x = hash(i * 3.7) * W;
    const y = 48 + hash(i * 5.1) * 440;
    const ridgeY = y < 256 ? farFront(x) : midMain(x);
    if (y < ridgeY || y > ridgeY + 36) continue;
    const a = 0.03 + hash(i * 2.2) * 0.045;
    ctx.fillStyle = hash(i * 8.4) > 0.5
      ? `rgba(92,118,72,${a})`
      : `rgba(58,86,48,${a})`;
    ctx.fillRect(x, y, 2 + hash(i * 1.9) * 5, 1 + hash(i * 6.6) * 3);
  }
  ctx.globalCompositeOperation = 'source-over';
  // The canvas stores premultiplied pixels, so a fully transparent
  // texel reads back as black. Linear filtering then pulls that black
  // into the ridge edge and draws a dark line across the hills.
  // Carry the hill color into the empty sky at alpha 64. The ring
  // material discards anything under halfway, so that sky stays clear
  // and the filtered edge stays the hill green.
  const bleed = (y0: number, y1: number) => {
    const src = ctx.getImageData(0, y0, W, y1 - y0);
    const px = src.data;
    const h = y1 - y0;
    for (let pass = 0; pass < 6; pass++) {
      const prev = new Uint8ClampedArray(px);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < W; x++) {
          const o = (y * W + x) * 4;
          if (prev[o + 3] >= 250) continue;
          let r = 0, g = 0, b = 0, n = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const xx = (x + dx + W) % W;
              const q = (yy * W + xx) * 4;
              if (prev[q + 3] < 250) continue;
              r += prev[q];
              g += prev[q + 1];
              b += prev[q + 2];
              n++;
            }
          }
          if (!n) continue;
          px[o] = Math.round(r / n);
          px[o + 1] = Math.round(g / n);
          px[o + 2] = Math.round(b / n);
          px[o + 3] = 64;
        }
      }
    }
    ctx.putImageData(src, 0, y0);
  };
  bleed(0, 256);
  bleed(256, 512);

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  // Mipmaps blur the hill skyline into a flat shelf at this distance.
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  cycloCache = t;
  return t;
}

// Pass 4 Layer 3: 512x512 procedural conifer-canopy albedo for the
// merged Forbidden Forest canopy mounds. Deep shadowed spruce
// masses, textured needle-bough clusters, sparse warm sunlit tips.
// Drawn tileable (edge-wrapped strokes) so planar world UVs repeat
// every ~26 m without a visible seam.
let canopyCache: Texture | null = null;

export function canopyTexture(): Texture {
  if (canopyCache) return canopyCache;
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const ctx = cv.getContext('2d')!;
  const TAU = Math.PI * 2;
  const hash = (i: number): number => {
    const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  ctx.fillStyle = '#1f3226';
  ctx.fillRect(0, 0, S, S);
  const drawWrapped = (x: number, y: number, fn: (dx: number, dy: number) => void) => {
    fn(0, 0);
    if (x < 40) fn(S, 0);
    if (x > S - 40) fn(-S, 0);
    if (y < 40) fn(0, S);
    if (y > S - 40) fn(0, -S);
  };
  // Bough masses: overlapping soft dark/light blotches (large radii
  // so the canopy texture still reads at 200-300 m, not averaged flat).
  const masses = ['#33543a', '#3f6240', '#2c4a34', '#3a5c3c', '#4a6e44'];
  for (let i = 0; i < 110; i++) {
    const x = hash(i * 3.7) * S;
    const y = hash(i * 9.1 + 4) * S;
    const r = 26 + hash(i * 5.3 + 8) * 64;
    drawWrapped(x, y, (dx, dy) => {
      const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      g.addColorStop(0, masses[i % masses.length]! + 'cc');
      g.addColorStop(1, masses[i % masses.length]! + '00');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, r, 0, TAU);
      ctx.fill();
    });
  }
  // Needle clusters: short drooping strokes in layered spruce greens.
  const needles = ['#4c7448', '#5d8449', '#44663f', '#6d8f4f', '#38543a'];
  for (let i = 0; i < 2400; i++) {
    const x = hash(i * 1.31) * S;
    const y = hash(i * 2.17 + 6) * S;
    const len = 5 + hash(i * 4.3 + 2) * 7;
    const ang = Math.PI / 2 + (hash(i * 6.7) - 0.5) * 1.5; // droop downward
    const sunlit = hash(i * 8.9 + 1) > 0.82;
    ctx.strokeStyle = sunlit ? '#93a95c' : needles[i % needles.length]!;
    ctx.lineWidth = 2.2;
    drawWrapped(x, y, (dx, dy) => {
      ctx.beginPath();
      ctx.moveTo(x + dx, y + dy);
      ctx.lineTo(x + dx + Math.cos(ang) * len, y + dy + Math.sin(ang) * len);
      ctx.stroke();
    });
  }
  // Deep shadow dapple under the boughs.
  ctx.fillStyle = 'rgba(16,30,20,0.5)';
  for (let i = 0; i < 420; i++) {
    const x = hash(i * 5.9 + 3) * S;
    const y = hash(i * 3.3 + 9) * S;
    const r = 2 + hash(i * 7.1) * 6;
    drawWrapped(x, y, (dx, dy) => {
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, r, 0, TAU);
      ctx.fill();
    });
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  canopyCache = t;
  return t;
}

// 128×128 seamless tileable FBM in RGBA (slow warp / fast detail / aux /
// curl). Uploaded once; sampled by the unified flame ShaderMaterial.
let flameNoiseCache: Texture | null = null;

export function flameNoiseTexture(): Texture {
  if (flameNoiseCache) return flameNoiseCache;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const img = cv.getContext('2d')!.createImageData(S, S);
  const TAU = Math.PI * 2;
  const hash = (i: number, j: number): number => {
    const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const fbm = (u: number, v: number, oct: number): number => {
    let sum = 0;
    let amp = 0.55;
    for (let o = 0; o < oct; o++) {
      const fu = u * Math.pow(2, o);
      const fv = v * Math.pow(2, o);
      const a = hash(o * 3 + 1, 0) * TAU;
      const b = hash(0, o * 5 + 2) * TAU;
      sum += amp * (0.5 + 0.5 * Math.sin(TAU * fu + a + 0.7 * Math.sin(TAU * fv + b)));
      amp *= 0.5;
    }
    return sum;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const v = y / S;
      const r = fbm(u, v, 4);
      const g = fbm(u + 0.37, v + 0.19, 3);
      const b = fbm(u * 1.3 + 0.11, v * 1.1 + 0.43, 2);
      const a = 0.5 + 0.5 * Math.sin(TAU * (u * 3 + v * 5) + fbm(v, u, 2) * 4.2);
      const i = (y * S + x) * 4;
      img.data[i] = Math.floor(r * 255);
      img.data[i + 1] = Math.floor(g * 255);
      img.data[i + 2] = Math.floor(b * 255);
      img.data[i + 3] = Math.floor(Math.max(0, Math.min(1, a)) * 255);
    }
  }
  cv.getContext('2d')!.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  flameNoiseCache = t;
  return t;
}

export async function skyTextureKtx2(): Promise<Texture> {
  const key = 'sky-hdri';
  const hit = cache.get(key);
  if (hit) return hit;
  if (!ktx2Loader) throw new Error('KTX2 loader not initialized');
  const t: Texture = await ktx2Loader.loadAsync(assetUrl('assets/sky-golden-hour_2048x1024.ktx2'));
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

