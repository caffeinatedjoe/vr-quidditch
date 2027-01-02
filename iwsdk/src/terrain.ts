// terrain.ts — ONE continuous sculpted Scottish Highlands terrain:
// flat/sunk under the stadium bowl, rising to heather hills, craggy
// ridges, a castle crag and a distant loch, out to a fog-blended horizon
// skirt. Every tree, rock and the castle seat on terrainHeight(x,z).
// Pass 4: the surface is a baked 1024x1024 world-space macro map
// (biomes + analytical hillshade + contact AO + gravel road baked
// in, road mesh deleted) over a tiled grass detail normal; static
// rocks merge into the terrain draw; a vertex-alpha valley mist
// ribbon hovers over the loch basin. Net exterior draws:
// terrain+rocks, water, mist = 3 mono (road/rock draws reclaimed).

import * as THREE from '@iwsdk/core';
import type { Scene, Mesh } from '@iwsdk/core';
import { CASTLE_ANCHOR } from './vista.js';
import { pbrMaps } from './textures.js';

export const LOCH_CENTER = new THREE.Vector2(205, -262);
export const LOCH_WATER_Y = 0.9;
export const TERRAIN_RADIUS = 1120;

function hash01(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function noise2(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const n00 = hash01(xi * 19.19 + zi * 47.11);
  const n10 = hash01((xi + 1) * 19.19 + zi * 47.11);
  const n01 = hash01(xi * 19.19 + (zi + 1) * 47.11);
  const n11 = hash01((xi + 1) * 19.19 + (zi + 1) * 47.11);
  return n00 * (1 - u) * (1 - v) + n10 * u * (1 - v) + n01 * (1 - u) * v + n11 * u * v;
}

function fbm(x: number, z: number): number {
  let v = 0;
  let a = 0.5;
  let fx = x;
  let fz = z;
  for (let i = 0; i < 4; i++) {
    v += a * noise2(fx, fz);
    fx = fx * 2.03 + 11.2;
    fz = fz * 1.97 - 7.4;
    a *= 0.5;
  }
  return v;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Sculpted Highland knolls [x, z, height, sigma]: explicit grassy
// embankments and rocky shoulders ringing the stadium so the bowl sits
// in a dramatic amphitheatre of rolling ground from the first metre
// out — 8–16 m relief just outside the apron, 24–34 m framing ridges
// at mid-range. Every knoll is gated by the apron `rise` below, so no
// part of it can reach the facade (outer face r≈83) or poke through
// the stands: at the wall the rise factor is still ~0.
const KNOLLS: [number, number, number, number][] = [
  [-120, -90, 16, 52], [-175, -45, 20, 64], [150, -115, 18, 58],
  [195, -55, 14, 48], [145, 35, 14, 52], [195, 85, 22, 68],
  [115, 125, 16, 58], [0, 155, 12, 62], [-65, 145, 17, 58],
  [-145, 95, 15, 54], [-195, 30, 21, 68], [-155, -25, 14, 52],
  [-265, -145, 32, 88], [60, -325, 30, 88], [305, -145, 32, 88],
  [-305, 125, 36, 98], [265, 225, 32, 92], [-245, 265, 30, 88],
  [45, 305, 26, 88], [-45, -345, 28, 92],
];

// Forested hill swell matching FOREST_MOUNDS. The ground itself is the
// hill: a broad shoulder and a long toe so the slope eases into the
// meadow instead of a canopy shell sitting on a flat plane.
export function forestSwell(x: number, z: number): number {
  let h = 0;
  for (const mnd of FOREST_MOUNDS) {
    const dx = x - mnd.x;
    const dz = z - mnd.z;
    const d = Math.hypot(dx, dz);
    const ang = Math.atan2(dz, dx);
    const wobble = 1 + 0.16 * Math.sin(ang * 2.0 + mnd.seed) + 0.09 * Math.sin(ang * 5.0 - mnd.seed * 1.3);
    const reach = mnd.r * 2.7 * wobble;
    if (d >= reach) continue;
    const t = d / reach;
    // Cosine shoulder: full height on the crown, then a long toe that
    // meets the meadow instead of a steep wall just outside the apron.
    const shoulder = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * t), 1.05);
    const ridge = 0.9 + 0.1 * Math.sin(ang * 3.0 + mnd.seed * 0.7);
    h += mnd.h * shoulder * ridge;
  }
  return 22 * Math.tanh(h / 22);
}

// 0..1 cover of the forested hills. Used so the older knoll
// embankments do not stack a second mountain under the same slope.
function forestCover(x: number, z: number): number {
  let k = 0;
  for (const mnd of FOREST_MOUNDS) {
    const d = Math.hypot(x - mnd.x, z - mnd.z);
    k = Math.max(k, 1 - smoothstep(mnd.r * 0.2, mnd.r * 2.35, d));
  }
  return k;
}

export function terrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const a = Math.atan2(z, x);
  // Sunk flat beneath pitch + stadium bowl (never pokes through).
  // The facade outer face sits at r≈83 along ±X, so the flat core
  // extends to 84 and relief only begins beyond the foundation skirt.
  if (r < 84) return -0.45;
  const rise = smoothstep(84, 128, r);
  // Rolling Highlands hills: amplitude now grows FAST — metres of
  // relief within sight of the stands (was ±1.5 m at r=150, the flat
  // pancake), reaching full 30 m+ swells by mid-range.
  const amp = 7 + 30 * smoothstep(120, 480, r);
  let h = -0.45 + rise * ((fbm(x * 0.008 + 3.1, z * 0.008) - 0.42) * amp * 1.7 + 2.6 * rise);
  h += rise * (fbm(x * 0.03 - 7.0, z * 0.03) - 0.5) * 4.2;
  // Low meadow rolls just outside the apron so the near ground is
  // never a billiard-table sheet under the hills.
  h += rise * (fbm(x * 0.018 + 5.5, z * 0.018 - 2.2) - 0.48) * 3.6 * (1 - smoothstep(220, 420, r));
  // Explicit knolls/embankments framing the stadium on every side.
  let knoll = 0;
  for (const [kx, kz, kh, ks] of KNOLLS) {
    const dx = x - kx;
    const dz = z - kz;
    const d2 = dx * dx + dz * dz;
    const reach = ks * 2.6;
    if (d2 < reach * reach) knoll += kh * Math.exp(-d2 / (2 * ks * ks));
  }
  // Soft cap: overlapping knoll tails stack — tanh keeps the summed
  // embankment inside the 12–45 m brief envelope instead of piling
  // into one giant blob where three gaussians coincide.
  knoll = 26 * Math.tanh(knoll / 26);
  // Forest mounds sit on the same sites as several knolls. Keep the
  // knoll as a low shoulder and let forestSwell be the hill itself,
  // otherwise the two stack into a 45 m wall just outside the stands.
  const cover = forestCover(x, z);
  h += rise * knoll * (1 - 0.86 * cover);
  h += rise * forestSwell(x, z);
  // Fine Highland grain so the near meadow is not a plastic sheet.
  h += rise * (fbm(x * 0.055 + 2.4, z * 0.055 - 1.8) - 0.5) * 1.7;
  // Far craggy ridge ring.
  const ridge =
    30 * Math.pow(0.5 + 0.5 * Math.sin(a * 5.0 + 0.55), 1.5)
    + 16 * Math.pow(0.5 + 0.5 * Math.sin(a * 9.0 + 1.8), 2.0)
    + 8 * Math.sin(a * 17.0 + 2.2);
  // Base lift keeps the ring above eye level in every azimuth, so the
  // terrain silhouette always occludes the HDRI photo ground beyond it.
  h += smoothstep(360, 680, r) * (32 + ridge + (fbm(x * 0.006, z * 0.006) - 0.5) * 16);
  // Castle crag: broad organic bump the faceted rock pedestal grows
  // out of — the terrain itself rises to meet the crag mid-slope.
  const cd = Math.hypot(x - CASTLE_ANCHOR.x, z - CASTLE_ANCHOR.z);
  const crag = Math.exp(-(cd * cd) / (2 * 64 * 64));
  h = h * (1 - crag * 0.62) + (10 + 6 * fbm(x * 0.02, z * 0.02)) * crag;
  // Loch basin (sunward glen): depress below water level inside.
  const ld = Math.hypot((x - LOCH_CENTER.x) / 1.25, z - LOCH_CENTER.y);
  const lochK = smoothstep(88, 38, ld);
  h = h * (1 - lochK) + (-3.2) * lochK;
  // Keep the far ground up through the mesh edge. Dropping the skirt
  // opens saddles that a high camera sees as a separate painted floor.
  return h;
}

export type TerrainVisual = {
  mesh: Mesh;
  water: Mesh;
  mist: Mesh;
  horizon: { value: THREE.Color };
  night: { value: number };
  update: (time: number) => void;
};

// ---------------------------------------------------------------------------
// Shared exterior layout (single source of truth for the terrain bake,
// the canopy mounds in vista.ts and hero-tree placement): castle
// approach road control points, viaduct pier ground positions, and
// the Forbidden Forest canopy mound centres blanketing the flanking
// hillsides north/east/west of the stadium (clear of the castle
// valley corridor, the loch basin and the road itself).
export const ROAD_CTRL: [number, number][] = [
  [18, -38], [27, -62], [24, -88], [34, -108], [44, -122],
];

export type ForestMound = { x: number; z: number; r: number; h: number; seed: number };

export const FOREST_MOUNDS: ForestMound[] = [
  { x: -128, z: -98, r: 46, h: 15, seed: 1.7 },
  { x: -178, z: -52, r: 50, h: 17, seed: 4.2 },
  { x: 158, z: -108, r: 48, h: 15, seed: 2.9 },
  { x: 200, z: 80, r: 52, h: 16, seed: 6.1 },
  { x: -200, z: 36, r: 50, h: 16, seed: 3.3 },
  { x: -300, z: 118, r: 60, h: 18, seed: 8.4 },
  { x: 258, z: 218, r: 56, h: 17, seed: 5.5 },
  { x: -60, z: -300, r: 62, h: 19, seed: 9.2 },
  { x: 95, z: -315, r: 58, h: 18, seed: 7.7 },
  { x: -258, z: -138, r: 54, h: 17, seed: 2.3 },
  { x: 122, z: 118, r: 46, h: 14, seed: 4.8 },
  { x: -72, z: 140, r: 48, h: 15, seed: 6.9 },
  { x: 298, z: -150, r: 56, h: 17, seed: 1.1 },
];

// Viaduct pier ground positions (same quadratic bezier as castle.ts):
// contact AO in the bake grounds every footing into the hillside.
// Lazy: terrain.ts and vista.ts import each other (CASTLE_ANCHOR),
// so this must not read the anchor during module evaluation (TDZ).
let viaductPiersCache: { x: number; z: number }[] | null = null;
export function viaductPiers(): { x: number; z: number }[] {
  if (viaductPiersCache) return viaductPiersCache;
  const ax = CASTLE_ANCHOR.x;
  const az = CASTLE_ANCHOR.z;
  const p0: [number, number] = [ax - 56, az + 68];
  const p1: [number, number] = [ax - 42, az + 36];
  const p2: [number, number] = [ax - 10, az + 13];
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const u = 1 - t;
    out.push({
      x: u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      z: u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    });
  }
  viaductPiersCache = out;
  return out;
}

// Non-uniform radial tessellation: rings stay close through the
// forest-hill band (≈8–12 m) so the risen ground itself carries the
// hill silhouette, then open toward the fogged horizon. The skirt
// continues to 1120 m so the ridge meets the painted hills. Far rings
// stay sparse: each extra ring is 512 stereo triangles, and the Quest
// gate is 250k. 128 angular segments keep mid-field arcs near 7 m.
const TERRAIN_ANGULAR = 128;
const TERRAIN_RADII = [
  30, 55, 78, 85, 91, 98, 106, 115, 125, 136, 148, 161, 175, 190, 206,
  223, 241, 260, 281, 303, 327, 353, 381, 412, 446, 484, 526, 572, 622,
  676, 760, 880, 1000, 1120,
];

function buildTerrainGeometry(radiusMin = 0, radiusMax = TERRAIN_RADIUS): THREE.BufferGeometry {
  const ang = TERRAIN_ANGULAR;
  const radii = TERRAIN_RADII.filter((rad) => rad >= radiusMin && rad <= radiusMax);
  const rings = radii.length;
  const useCentre = radiusMin <= 0;
  const base = useCentre ? 1 : 0;
  const vertCount = base + rings * ang;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const toUv = (x: number, z: number): [number, number] => [
    (x + WORLD_SPAN / 2) / WORLD_SPAN, (z + WORLD_SPAN / 2) / WORLD_SPAN,
  ];
  // Centre vertex (flat stadium apron). Outer fade rings skip the
  // centre fan and start from their own inner radius.
  if (useCentre) {
    positions[0] = 0;
    positions[1] = terrainHeight(0, 0);
    positions[2] = 0;
    const [cu, cv] = toUv(0, 0);
    uvs[0] = cu;
    uvs[1] = cv;
  }
  for (let ri = 0; ri < rings; ri++) {
    const rad = radii[ri]!;
    for (let j = 0; j < ang; j++) {
      const a = (j / ang) * Math.PI * 2;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      const vi = base + ri * ang + j;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = terrainHeight(x, z);
      positions[vi * 3 + 2] = z;
      const [u, v] = toUv(x, z);
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = v;
    }
  }
  const indices: number[] = [];
  // Centre fan.
  if (useCentre) {
    for (let j = 0; j < ang; j++) {
      const a = 1 + j;
      const b = 1 + ((j + 1) % ang);
      indices.push(0, b, a);
    }
  }
  // Ring quads (wound so normals face up/outward).
  for (let ri = 0; ri < rings - 1; ri++) {
    const inner = base + ri * ang;
    const outer = base + (ri + 1) * ang;
    for (let j = 0; j < ang; j++) {
      const jn = (j + 1) % ang;
      const a = inner + j;
      const b = inner + jn;
      const c = outer + jn;
      const d = outer + j;
      indices.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const WORLD_SPAN = 2400; // matches buildTerrainGeometry UV mapping

// Baked macro Highlands map: biome albedo + analytical directional
// hillshade + contact AO + the winding gravel approach road, all
// computed from terrainHeight at startup. A coarse world grid is
// bilinearly sampled per pixel; the road is stamped per-pixel from
// the exact curve. Span covers the extended horizon mesh.
function buildTerrainMacroTexture(sunDir: THREE.Vector3): THREE.Texture {
  const RES = 1536;
  const GN = 384;
  const cell = WORLD_SPAN / GN;
  const gh = new Float32Array(GN * GN);
  const ggrad = new Float32Array(GN * GN);
  const gndl = new Float32Array(GN * GN);
  const gmoss = new Float32Array(GN * GN);
  const gheath = new Float32Array(GN * GN);
  const gbrack = new Float32Array(GN * GN);
  const gao = new Float32Array(GN * GN);
  const cellAt = (i: number) => -WORLD_SPAN / 2 + (i + 0.5) * cell;
  for (let j = 0; j < GN; j++) {
    for (let i = 0; i < GN; i++) {
      const x = cellAt(i);
      const z = cellAt(j);
      gh[j * GN + i] = terrainHeight(x, z);
      gmoss[j * GN + i] = fbm(x * 0.02 + 9, z * 0.02);
      gheath[j * GN + i] = fbm(x * 0.09 - 4, z * 0.09 + 7);
      gbrack[j * GN + i] = fbm(x * 0.035 - 11, z * 0.035 + 3);
    }
  }
  const at = (f: Float32Array, i: number, j: number) =>
    f[Math.max(0, Math.min(GN - 1, j)) * GN + Math.max(0, Math.min(GN - 1, i))];
  for (let j = 0; j < GN; j++) {
    for (let i = 0; i < GN; i++) {
      const x = cellAt(i);
      const z = cellAt(j);
      const dhdx = (at(gh, i + 1, j) - at(gh, i - 1, j)) / (2 * cell);
      const dhdz = (at(gh, i, j + 1) - at(gh, i, j - 1)) / (2 * cell);
      const grad = Math.hypot(dhdx, dhdz);
      const idx = j * GN + i;
      ggrad[idx] = grad;
      const inv = 1 / Math.hypot(dhdx, 1, dhdz);
      gndl[idx] = Math.max(0, (-dhdx * sunDir.x + sunDir.y - dhdz * sunDir.z) * inv);
      // Contact AO: stadium wall ring, castle crag, viaduct piers,
      // canopy mounds, steep-face crevices.
      const r = Math.hypot(x, z);
      let ao = 1;
      ao *= 1 - 0.22 * Math.exp(-((r - 87) * (r - 87)) / 128);
      const dc = Math.hypot(x - CASTLE_ANCHOR.x, z - CASTLE_ANCHOR.z);
      ao *= 1 - 0.36 * (1 - smoothstep(34, 80, dc));
      for (const p of viaductPiers()) {
        const d = Math.hypot(x - p.x, z - p.z);
        if (d < 11) ao *= 1 - 0.42 * (1 - smoothstep(2.5, 11, d));
      }
      for (const mnd of FOREST_MOUNDS) {
        const d = Math.hypot(x - mnd.x, z - mnd.z);
        if (d < mnd.r * 1.15) ao *= 1 - 0.22 * (1 - smoothstep(mnd.r * 0.3, mnd.r * 1.05, d));
      }
      ao *= 1 - 0.18 * smoothstep(0.45, 1.05, grad);
      // Soft valley occlusion from neighbouring height so hillsides
      // shade into the meadow instead of meeting it as a hard cut.
      const hC = gh[idx]!;
      const hAvg = 0.25 * (at(gh, i + 1, j) + at(gh, i - 1, j) + at(gh, i, j + 1) + at(gh, i, j - 1));
      ao *= 1 - 0.16 * smoothstep(0.4, 3.2, hAvg - hC);
      gao[idx] = ao;
    }
  }
  const sample = (f: Float32Array, x: number, z: number): number => {
    const gx = Math.max(0, Math.min(GN - 1.001, (x + WORLD_SPAN / 2) / cell - 0.5));
    const gz = Math.max(0, Math.min(GN - 1.001, (z + WORLD_SPAN / 2) / cell - 0.5));
    const i0 = Math.floor(gx);
    const j0 = Math.floor(gz);
    const fx = gx - i0;
    const fz = gz - j0;
    const a = f[j0 * GN + i0]!;
    const b = f[j0 * GN + i0 + 1]!;
    const c = f[(j0 + 1) * GN + i0]!;
    const d = f[(j0 + 1) * GN + i0 + 1]!;
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
  };
  // Road centreline samples with horizontal perpendiculars.
  const roadCurve = new THREE.CatmullRomCurve3(
    ROAD_CTRL.map(([x, z]) => new THREE.Vector3(x, 0, z)),
  );
  const roadPts: { x: number; z: number; px: number; pz: number }[] = [];
  for (let i = 0; i <= 48; i++) {
    const pt = roadCurve.getPoint(i / 48);
    const tan = roadCurve.getTangent(i / 48);
    const tl = Math.hypot(tan.x, tan.z) || 1;
    roadPts.push({ x: pt.x, z: pt.z, px: -tan.z / tl, pz: tan.x / tl });
  }
  const cv = document.createElement('canvas');
  cv.width = RES;
  cv.height = RES;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(RES, RES);
  const data = img.data;
  const rgb: [number, number, number] = [0, 0, 0];
  const mix3 = (src: readonly [number, number, number], k: number) => {
    rgb[0] += (src[0] - rgb[0]) * k;
    rgb[1] += (src[1] - rgb[1]) * k;
    rgb[2] += (src[2] - rgb[2]) * k;
  };
  // Rich multi-biome sRGB palette (carried over from the Pass 3
  // vertex zones, now painted at macro resolution).
  const PAL = {
    grass: [92, 118, 64], meadow: [112, 136, 74], valley: [62, 86, 56],
    heather: [112, 72, 98], heatherBrown: [108, 84, 56], bracken: [154, 122, 68],
    moss: [58, 86, 50], rock: [96, 98, 102], rockLight: [132, 134, 136],
    warm: [168, 136, 86], pebble: [128, 118, 100], wet: [70, 72, 58],
    road: [158, 144, 116], track: [108, 96, 76], apron: [78, 84, 58],
    forest: [42, 68, 40], forestLitter: [70, 84, 50], hillGrass: [78, 108, 58],
    dryGrass: [128, 124, 72], peat: [74, 64, 46],
  } as const;
  for (let py = 0; py < RES; py++) {
    const v = 1 - (py + 0.5) / RES;
    const z = v * WORLD_SPAN - WORLD_SPAN / 2;
    for (let px = 0; px < RES; px++) {
      const x = ((px + 0.5) / RES) * WORLD_SPAN - WORLD_SPAN / 2;
      const h = sample(gh, x, z);
      const grad = sample(ggrad, x, z);
      const ndl = sample(gndl, x, z);
      const nM = sample(gmoss, x, z);
      const nH = sample(gheath, x, z);
      const nB = sample(gbrack, x, z);
      const ao = sample(gao, x, z);
      const r = Math.hypot(x, z);
      rgb[0] = PAL.grass[0];
      rgb[1] = PAL.grass[1];
      rgb[2] = PAL.grass[2];
      mix3(PAL.moss, nM * 0.62);
      mix3(PAL.hillGrass, smoothstep(6, 20, h) * 0.48);
      mix3(PAL.dryGrass, smoothstep(0.58, 0.82, nB) * (1 - smoothstep(18, 32, h)) * 0.42);
      mix3(PAL.peat, smoothstep(0.62, 0.86, nM) * smoothstep(4, 14, h) * 0.28);
      // Meadow hugging the stadium apron, slightly richer than the pitch.
      mix3(PAL.meadow, (1 - smoothstep(95, 200, r)) * smoothstep(84, 104, r) * 0.55);
      // Earth under the bowl (mostly occluded by the stands).
      mix3(PAL.apron, (1 - smoothstep(58, 86, r)) * 0.85);
      // Forest floor follows the risen hillside and fades into meadow
      // across the long toe, so the hill and the ground share one palette.
      let forestK = 0;
      for (const mnd of FOREST_MOUNDS) {
        const d = Math.hypot(x - mnd.x, z - mnd.z);
        forestK = Math.max(forestK, 1 - smoothstep(mnd.r * 0.12, mnd.r * 1.55, d));
      }
      if (forestK > 0) {
        mix3(PAL.forestLitter, forestK * 0.28);
        mix3(PAL.forest, forestK * forestK * 0.28);
        mix3(PAL.moss, forestK * 0.16);
      }
      // Fine grain so the near meadow is soil, moss and grass, not a flat wash.
      const grain = (fbm(x * 0.16 + 1.7, z * 0.16 - 4.2) - 0.5) * 22;
      rgb[0] = Math.max(18, rgb[0] + grain * 0.85);
      rgb[1] = Math.max(22, rgb[1] + grain);
      rgb[2] = Math.max(14, rgb[2] + grain * 0.55);
      // Dark emerald valley floors between the hills.
      const valleyK = (1 - smoothstep(0, 11, h)) * smoothstep(95, 170, r);
      if (valleyK > 0) mix3(PAL.valley, valleyK * 0.6);
      // Heather moor + golden bracken patches on the mid-slopes.
      const moor = smoothstep(95, 165, r) * smoothstep(-2, 6, h) * (1 - smoothstep(26, 42, h));
      if (moor > 0) {
        if (nH > 0.52) mix3(PAL.heather, Math.min(0.88, (nH - 0.52) * 2.8) * moor);
        if (nB > 0.6) mix3(PAL.bracken, Math.min(0.58, (nB - 0.6) * 3.0) * moor * (1 - Math.min(1, grad * 1.4)));
        if (nB > 0.72) mix3(PAL.heatherBrown, Math.min(0.3, (nB - 0.72) * 2.4) * moor);
      }
      // Rock only on genuinely steep faces and high ridges. The new
      // grassy hillsides stay grass; the old 0.38 gradient threshold
      // painted those slopes charcoal.
      const rockK = Math.max(smoothstep(0.72, 1.2, grad) * 0.62, smoothstep(34, 54, h) * 0.42);
      if (rockK > 0) mix3(PAL.rock, rockK);
      const screeK = smoothstep(1.05, 1.45, grad) * 0.28;
      if (screeK > 0) mix3(PAL.rockLight, screeK);
      // Loch shoreline: mossy pebble band + dark wet margin.
      const ld = Math.hypot((x - LOCH_CENTER.x) / 1.25, z - LOCH_CENTER.y);
      if (ld < 110) {
        const pebK = (1 - smoothstep(62, 88, ld)) * (1 - smoothstep(1.6, 4.6, h)) * 0.85;
        if (pebK > 0) mix3(PAL.pebble, pebK);
        const wetK = (1 - smoothstep(44, 66, ld)) * (1 - smoothstep(0.1, 1.5, h)) * 0.55;
        if (wetK > 0) mix3(PAL.wet, wetK);
      }
      // Winding gravel approach road, baked in (wheel tracks darker).
      if (x > 4 && x < 62 && z < -24 && z > -142) {
        let best = 1e9;
        let bPerp = 0;
        for (const s of roadPts) {
          const dx = x - s.x;
          const dz = z - s.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < best) {
            best = d2;
            bPerp = dx * s.px + dz * s.pz;
          }
        }
        const d = Math.sqrt(best);
        const roadK = 1 - smoothstep(2.1, 3.3, d);
        if (roadK > 0) {
          mix3(PAL.road, roadK * 0.92);
          const trackBand = 1 - smoothstep(0.45, 1.15, Math.abs(Math.abs(bPerp) - 1.15));
          mix3(PAL.track, roadK * trackBand * 0.5);
        }
      }
      // Golden-hour rim on high sun-facing slopes.
      const rimK = ndl * Math.min(1, grad * 1.6) * smoothstep(22, 40, h) * 0.1;
      if (rimK > 0) mix3(PAL.warm, rimK);
      // Analytical hillshade x baked contact AO. Enough baked form
      // that a hillside reads as ground rolling up, while runtime
      // Lambert lighting still carries the sun. Keep that form through
      // the far ridge so a nearer crest does not cut a flat shelf.
      const shade = (0.74 + 0.34 * ndl) * ao;
      const o = (py * RES + px) * 4;
      data[o] = Math.min(255, rgb[0] * shade);
      data[o + 1] = Math.min(255, rgb[1] * shade);
      data[o + 2] = Math.min(255, rgb[2] * shade);
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

// Scattered rock outcrops merged INTO the terrain draw (Pass 4
// draw reclaim: the old InstancedMesh cost a full stereo draw).
// Same hash placement as Pass 3; every rock keeps its seated
// transform, gets world-space macro UVs (so it samples the local
// ground biome) and a cool grey vertex tint over the terrain verts.
function mergeRocksIntoTerrain(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const base = geo.index ? geo.toNonIndexed() : geo;
  const bPos = base.attributes.position as THREE.BufferAttribute;
  const bNor = base.attributes.normal as THREE.BufferAttribute;
  const bUv = base.attributes.uv as THREE.BufferAttribute;

  const rockSrc = new THREE.DodecahedronGeometry(1, 0);
  type Part = { pos: Float32Array; nor: Float32Array; shade: number };
  const parts: Part[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i < 40; i++) {
    const az = hash01(i * 3.7 + 1) * Math.PI * 2;
    // First half hug the near embankments (r 100–190), rest scatter mid-range.
    const rr = i < 23 ? 100 + hash01(i * 9.1 + 5) * 95 : 150 + hash01(i * 9.1 + 5) * 240;
    const x = Math.cos(az) * rr;
    const z = Math.sin(az) * rr;
    if (Math.hypot(x - CASTLE_ANCHOR.x, z - CASTLE_ANCHOR.z) < 34) continue;
    if (Math.hypot((x - LOCH_CENTER.x) / 1.25, z - LOCH_CENTER.y) < 80) continue;
    const sc = 0.8 + hash01(i * 5.3) * (i < 23 ? 2.0 : 2.8);
    e.set(hash01(i) * 3, hash01(i * 2) * 6.28, hash01(i * 3) * 3);
    q.setFromEuler(e);
    p.set(x, terrainHeight(x, z) + sc * 0.18, z);
    s.set(sc, sc * (0.55 + hash01(i * 7) * 0.5), sc);
    m.compose(p, q, s);
    const g = rockSrc.clone();
    g.applyMatrix4(m);
    parts.push({
      pos: (g.attributes.position as THREE.BufferAttribute).array as Float32Array,
      nor: (g.attributes.normal as THREE.BufferAttribute).array as Float32Array,
      shade: 0.52 + hash01(i * 6.7) * 0.24,
    });
  }

  let rockVerts = 0;
  for (const part of parts) rockVerts += part.pos.length / 3;
  const total = bPos.count + rockVerts;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const col = new Float32Array(total * 3);
  pos.set(bPos.array as Float32Array, 0);
  nor.set(bNor.array as Float32Array, 0);
  uv.set(bUv.array as Float32Array, 0);
  // Terrain vertices: white tint (macro map carries all colour/AO).
  for (let i = 0; i < bPos.count; i++) {
    col[i * 3] = 1;
    col[i * 3 + 1] = 1;
    col[i * 3 + 2] = 1;
  }
  let off = bPos.count;
  for (const part of parts) {
    const n = part.pos.length / 3;
    pos.set(part.pos, off * 3);
    nor.set(part.nor, off * 3);
    for (let i = 0; i < n; i++) {
      const vi = off + i;
      const wx = part.pos[i * 3]!;
      const wz = part.pos[i * 3 + 2]!;
      uv[vi * 2] = (wx + WORLD_SPAN / 2) / WORLD_SPAN;
      uv[vi * 2 + 1] = (wz + WORLD_SPAN / 2) / WORLD_SPAN;
      col[vi * 3] = part.shade * 0.92;
      col[vi * 3 + 1] = part.shade * 0.97;
      col[vi * 3 + 2] = part.shade * 1.06;
    }
    off += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

// Soft alpha-blended valley mist (Pass 4 Layer 2): two draped ribbon
// strips (loch basin + castle approach valley) in ONE draw. Per-
// vertex RGBA alpha (feathered radial falloff x slow streaks),
// transparent + depthWrite false, ZERO alphaTest. Hovers ~2.6 m
// above the local ground, never below the loch waterline.
function buildMist(scene: Scene): Mesh {
  const strips = [
    { cx: LOCH_CENTER.x, cz: LOCH_CENTER.y, w: 200, d: 110, peak: 0.08, minY: 3.2 },
    { cx: 26, cz: -128, w: 72, d: 90, peak: 0.045, minY: 2.6 },
  ];
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let vOff = 0;
  for (const st of strips) {
    const plane = new THREE.PlaneGeometry(st.w, st.d, 14, 8);
    plane.rotateX(-Math.PI / 2);
    const pa = plane.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pa.count; i++) {
      const wx = st.cx + pa.getX(i);
      const wz = st.cz + pa.getZ(i);
      const y = Math.max(terrainHeight(wx, wz) + 2.6, st.minY);
      positions.push(wx, y, wz);
      const du = pa.getX(i) / (st.w / 2);
      const dv = pa.getZ(i) / (st.d / 2);
      const fall = 1 - smoothstep(0.5, 1.0, Math.hypot(du, dv));
      const streak = 0.72 + 0.28 * Math.sin(wx * 0.09 + wz * 0.045);
      colors.push(1, 1, 1, st.peak * fall * streak);
    }
    const ia = plane.index!;
    for (let i = 0; i < ia.count; i++) indices.push(ia.getX(i) + vOff);
    vOff += pa.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 4));
  geo.setIndex(indices);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color: 0xe9e0d0,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  }));
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.name = 'ValleyMist';
  scene.add(mesh);
  return mesh;
}

export function buildTerrain(scene: Scene, sunDir: THREE.Vector3, backdrop: THREE.Texture | null = null): TerrainVisual {
  // Full ground stays the solid surface through the skyline. The far
  // rings are close enough that the ridge keeps its slope, and the
  // shader settles that slope onto the painted hill-foot green.
  const geo = buildTerrainGeometry();
  const macroTex = buildTerrainMacroTexture(sunDir);
  const merged = mergeRocksIntoTerrain(geo);
  // Tiled grass detail normal so close-up ground has real texture
  // under the macro map (matte, low env: no shiny beige blowout).
  // Grass ships normal + roughness only. Close-up colour breakup comes
  // from the roughness map so the meadow is not a flat macro wash.
  const grassMaps = pbrMaps('grass', 96, false, { albedo: false });
  const horizon = { value: new THREE.Color(1, 1, 1) };
  const night = { value: 0 };
  const detailNormal = grassMaps.normalMap;
  const grassRough = grassMaps.roughnessMap;
  const terrainMat = new THREE.MeshLambertMaterial({
    map: macroTex,
    normalMap: detailNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    vertexColors: true,
  });
  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms['uRoughMap'] = { value: grassRough ?? macroTex };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDetailUv;\nvarying float vGroundR;\nvarying vec3 vWorldPos;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvDetailUv = uv;\nvGroundR = length(position.xz);')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.uniforms['uCyclo'] = { value: backdrop };
    shader.uniforms['uHorizon'] = horizon;
    shader.uniforms['uNight'] = night;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vDetailUv;\nvarying float vGroundR;\nvarying vec3 vWorldPos;\nuniform sampler2D uRoughMap;\nuniform sampler2D uCyclo;\nuniform vec3 uHorizon;\nuniform float uNight;',
      )
      .replace(
        '#include <normal_fragment_maps>',
        [
          '#include <normal_fragment_maps>',
          '#ifdef USE_FOG',
          '{',
          '  float faceN = smoothstep(150.0, 400.0, vGroundR);',
          '  normal = normalize(mix(normal, nonPerturbedNormal, faceN));',
          '}',
          '#endif',
        ].join('\n'),
      )
      .replace(
        '#include <map_fragment>',
        [
          '#include <map_fragment>',
          '{',
          '  vec2 gUv = vDetailUv * 128.0;',
          '  float blade = texture2D(uRoughMap, gUv).g;',
          '  float grit = texture2D(uRoughMap, gUv * 2.35 + vec2(0.17, 0.41)).g;',
          '  float turf = blade * 0.62 + grit * 0.38;',
          '  if (blade + grit < 0.02) turf = 0.55;',
          '  #ifdef USE_FOG',
          // Aerial perspective across the far hills. Detail fades by
          // ground radius, so a high camera and the stands lose the
          // mottled slope before it meets the painted bases.
          '  float hazeIn = smoothstep(150.0, 400.0, vGroundR);',
          '  #else',
          '  float hazeIn = 0.0;',
          '  #endif',
          '  vec3 turfTint = mix(vec3(0.78, 0.84, 0.70), vec3(1.16, 1.12, 0.92), turf);',
          '  diffuseColor.rgb *= mix(turfTint, vec3(1.0), hazeIn);',
          '}',
        ].join('\n'),
      )
      .replace(
        '#include <dithering_fragment>',
        [
          '{',
          '  float rough = texture2D(uRoughMap, vDetailUv * 128.0).g;',
          '  float gloss = 1.0 - rough;',
          '  #ifdef USE_FOG',
          // Keep the far hills shaded. Only the grazing skyline eases
          // toward the painted hillside, so the crest does not cut a
          // line across the backdrop.
          '  float horizonHaze = smoothstep(280.0, 760.0, vGroundR);',
          '  float glossFade = 1.0 - horizonHaze;',
          '  gl_FragColor.rgb += vec3(0.90, 0.94, 0.74) * gloss * gloss * 0.03 * glossFade;',
          // The skyline is a ridge silhouette, not the mesh edge. Carry
          // that ridge onto the painted hill behind it so the contact
          // does not read as a separate ground line.
          '  vec3 ray = normalize(vWorldPos - cameraPosition);',
          // Only the skyline contact dissolves. Painting every far slope
          // toward the hill foot turns a downward flight view into a flat shelf.
          '  float settle = 0.0;',
          '  if (vGroundR > 160.0) {',
          '    vec3 painted = vec3(0.0);',
          '    float paintedA = 0.0;',
          '    float hitDepth = 0.0;',
          '    float localV = 0.0;',
          '    float hitY = 0.0;',
          '    vec2 hitXZ = vec2(0.0, 1.0);',
          '    for (int ring = 0; ring < 2; ring++) {',
          '      float radius = ring == 0 ? 1134.0 : 1216.0;',
          '      float a = ray.x * ray.x + ray.z * ray.z;',
          '      float b = 2.0 * (cameraPosition.x * ray.x + cameraPosition.z * ray.z);',
          '      float c = cameraPosition.x * cameraPosition.x + cameraPosition.z * cameraPosition.z - radius * radius;',
          '      float disc = b * b - 4.0 * a * c;',
          '      if (disc < 0.0 || a < 1e-5) continue;',
          '      float tHit = (-b + sqrt(disc)) / (2.0 * a);',
          '      vec3 hit = cameraPosition + ray * tHit;',
          '      float bottom = ring == 0 ? -73.0 : -82.0;',
          '      float tall = ring == 0 ? 230.0 : 320.0;',
          '      float top = bottom + tall;',
          '      if (hit.y < bottom || hit.y > top) continue;',
          '      float vBand = (hit.y - bottom) / tall;',
          '      float u = atan(hit.x, hit.z) / 6.2831853;',
          '      if (u < 0.0) u += 1.0;',
          '      float atlasV = ring == 0 ? vBand * 0.5 : 0.5 + vBand * 0.5;',
          '      vec4 sampleC = texture2D(uCyclo, vec2(u, atlasV));',
          '      if (sampleC.a < 0.5) continue;',
          '      painted = sampleC.rgb * uHorizon;',
          '      float nightLuma = dot(painted, vec3(0.30, 0.50, 0.20));',
          '      painted = mix(painted, vec3(nightLuma) * uHorizon * vec3(0.72, 0.80, 1.05), uNight);',
          '      paintedA = 1.0;',
          '      localV = vBand;',
          '      hitDepth = -(viewMatrix * vec4(hit, 1.0)).z;',
          '      hitY = hit.y;',
          '      hitXZ = hit.xz;',
          '      break;',
          '    }',
          '    if (paintedA > 0.5) {',
          // The ridge is where the view ray meets the backdrop near the
          // ground height. Further down the slope the ray hits the ring
          // lower, so the hillside keeps its own shading.
          '      float rise = hitY - vWorldPos.y;',
          '      float sky = smoothstep(-14.0, -2.0, rise);',
          // A nearer ridge can stand in front of the far skirt. Its view
          // ray meets the backdrop lower than the crest, so the sky test
          // alone leaves that crest as a line. The radius jump marks it.
          '      float crest = smoothstep(3.0, 11.0, fwidth(vGroundR)) * smoothstep(600.0, 720.0, vGroundR);',
          '      settle = max(sky, crest) * smoothstep(170.0, 250.0, vGroundR);',
          '    }',
          '    if (settle > 0.001) {',
          '      float foot = 1.0 - smoothstep(0.16, 0.58, localV);',
          '      vec2 radial = normalize(hitXZ);',
          '      vec2 mUv = (radial * 860.0 + 1200.0) / 2400.0;',
          '      vec3 ground = texture2D(map, mUv).rgb;',
          '      painted = mix(painted, ground, foot * 0.82);',
          '      #if defined( TONE_MAPPING )',
          '      painted = toneMapping(painted);',
          '      #endif',
          '      painted = linearToOutputTexel(vec4(painted, 1.0)).rgb;',
          '      float fogFactor = smoothstep(fogNear, fogFar, hitDepth);',
          '      float fogFoot = 1.0 - smoothstep(0.22, 0.70, localV);',
          '      painted = mix(painted, fogColor, fogFactor * mix(0.42, 0.72, fogFoot));',
          '      gl_FragColor.rgb = mix(gl_FragColor.rgb, painted, settle);',
          '    }',
          '  }',
          '  #else',
          '  gl_FragColor.rgb += vec3(0.90, 0.94, 0.74) * gloss * gloss * 0.03;',
          '  #endif',
          '}',
          '#include <dithering_fragment>',
        ].join('\n'),
      );
  };
  terrainMat.customProgramCacheKey = () => 'quest-terrain-detail-v86';
  // Keep the meadow olive under the golden-hour sun instead of bleaching lime.
  terrainMat.color = new THREE.Color(1.02, 1.04, 0.96);
  const mesh = new THREE.Mesh(merged, terrainMat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.name = 'HighlandsTerrain';
  scene.add(mesh);

  // Loch water: sky-reflection sheen (envMapIntensity 0.9) over a
  // slowly drifting ripple normal, framed by the baked shoreline.
  const waterNormal = pbrMaps('grass', 7, false, { albedo: false, roughness: false }).normalMap;
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(72, 40),
    new THREE.MeshStandardMaterial({
      color: 0x2a4a52,
      roughness: 0.18,
      metalness: 0.04,
      normalMap: waterNormal,
      normalScale: new THREE.Vector2(0.38, 0.38),
      envMapIntensity: 0.72,
      transparent: true,
      opacity: 0.94,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(LOCH_CENTER.x, LOCH_WATER_Y, LOCH_CENTER.y);
  water.scale.set(1.25, 1, 1);
  water.castShadow = false;
  water.renderOrder = 2;
  scene.add(water);

  const mist = buildMist(scene);
  return {
    mesh,
    water,
    mist,
    horizon,
    night,
    update(time: number) {
      // Slow ripple drift on the loch + gentle mist breathing.
      if (waterNormal) {
        waterNormal.offset.set((time * 0.008) % 1, (time * 0.005) % 1);
      }
      mist.position.set(
        Math.sin(time * 0.021) * 4,
        Math.sin(time * 0.037) * 0.35,
        Math.cos(time * 0.017) * 3,
      );
    },
  };
}
