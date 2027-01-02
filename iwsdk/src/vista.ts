// vista.ts — Highlands dressing on the continuous terrain:
// two merged 2.5D cyclorama rings and one merged conifer mesh,
// all seated on terrainHeight. Forest cover is the trees on the
// risen hillside.

import * as THREE from '@iwsdk/core';
import type { Scene, Mesh, InstancedMesh } from '@iwsdk/core';
import { buildTerrain, terrainHeight, FOREST_MOUNDS, ROAD_CTRL, LOCH_CENTER } from './terrain.js';
import type { TerrainVisual } from './terrain.js';
import { cycloramaTexture } from './textures.js';

export const CASTLE_ANCHOR = new THREE.Vector3(48, 0, -178);
export const VISTA_APRON_RADIUS = 88;
/** @deprecated alias kept for older imports — use terrainHeight. */
export const foothillHeight = terrainHeight;

export type VistaVisual = {
  terrain: TerrainVisual;
  cyclorama: Mesh;
  canopy: Mesh;
  trees: Mesh;
  setNightLook: (horizon: number, night: number, fog: number) => void;
  update: (time: number) => void;
};

function hash01(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function xform(
  geo: THREE.BufferGeometry,
  px: number, py: number, pz: number,
  rx: number, ry: number, rz: number,
  sx: number, sy: number, sz: number,
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(px, py, pz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  ));
  return g;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // De-index first: copying raw vertex arrays from an indexed part
  // (cones/fans) without its index renders triangle soup — the
  // wispy "twig" trees of Pass 3. Trunk parts arrive pre-converted
  // via xform(), tier/bough fans are converted here.
  const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  let total = 0;
  for (const p of flat) total += (p.attributes.position as THREE.BufferAttribute).count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const col = new Float32Array(total * 3);
  const mapMix = new Float32Array(total);
  let off = 0;
  for (const p of flat) {
    const n = (p.attributes.position as THREE.BufferAttribute).count;
    pos.set((p.attributes.position as THREE.BufferAttribute).array as Float32Array, off * 3);
    const na = p.attributes.normal as THREE.BufferAttribute | undefined;
    if (na) nor.set(na.array as Float32Array, off * 3);
    const u = p.attributes.uv as THREE.BufferAttribute | undefined;
    if (u) uv.set(u.array as Float32Array, off * 2);
    const c = p.attributes.color as THREE.BufferAttribute | undefined;
    if (c) col.set(c.array as Float32Array, off * 3);
    else {
      for (let i = 0; i < n; i++) {
        col[(off + i) * 3] = 1;
        col[(off + i) * 3 + 1] = 1;
        col[(off + i) * 3 + 2] = 1;
      }
    }
    const m = p.attributes.aMap as THREE.BufferAttribute | undefined;
    if (m) mapMix.set(m.array as Float32Array, off);
    else mapMix.fill(1, off, off + n);
    off += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('aMap', new THREE.BufferAttribute(mapMix, 1));
  return out;
}

const MOSS = new THREE.Color(0x49683a);

function tintGeo(geo: THREE.BufferGeometry, hex: number, shadeY = 0.22): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const c = new THREE.Color(hex);
  const tmp = new THREE.Color();
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const ny = nor.getY(i);
    const s = 1 - shadeY + shadeY * (ny * 0.5 + 0.5);
    tmp.copy(c).multiplyScalar(s);
    // Patchy moss speckle (position-hashed so duplicated verts agree):
    // breaks the flat cone wash into natural spruce-to-moss variation.
    const hx = Math.sin(pos.getX(i) * 12.9 + pos.getY(i) * 78.2 + pos.getZ(i) * 37.7) * 43758.5453;
    const h1 = hx - Math.floor(hx);
    if (h1 > 0.8) tmp.lerp(MOSS, Math.min(0.45, (h1 - 0.8) * 2.2) * s);
    arr[i * 3] = tmp.r;
    arr[i * 3 + 1] = tmp.g;
    arr[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// Irregular bough cone (Pass 3): radial jitter + base droop + centre
// offset + tilt, so tiers read as organic multi-bough conifers — not
// smooth stacked Monopoly cones. Same 6 tris as the old plain cone.
function boughCone(
  r: number, h: number, y: number, seed: number,
  ox: number, oz: number, tiltX: number, tiltZ: number, hex: number,
): THREE.BufferGeometry {
  // Hand-built apex fan (8 tris): ConeGeometry's torso emits a
  // degenerate duplicate tri per segment at the apex — at ~230
  // instanced trees that wasted ~18k tris in the Pass 4 perf run.
  const SEG = 6;
  const fanPos: number[] = [0, h / 2, 0];
  const fanUv: number[] = [0.5, 1];
  const fanIdx: number[] = [];
  for (let si = 0; si < SEG; si++) {
    const ang = (si / SEG) * Math.PI * 2;
    // Wide lush skirt: three-harmonic radial jitter + strong
    // droop so tiers read as full bough masses, not twig cones.
    const sc = 1 + 0.2 * Math.sin(ang * 3 + seed) + 0.1 * Math.sin(ang * 5 - seed * 1.7)
      + 0.05 * Math.sin(ang * 9 + seed * 2.9);
    fanPos.push(Math.cos(ang) * r * sc, -h / 2 - r * 0.38, Math.sin(ang) * r * sc);
    fanUv.push(si / SEG, 0);
  }
  for (let si = 0; si < SEG; si++) {
    fanIdx.push(0, 1 + ((si + 1) % SEG), 1 + si);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(fanPos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(fanUv), 2));
  g.setIndex(fanIdx);
  g.rotateX(tiltX);
  g.rotateZ(tiltZ);
  g.translate(ox, y, oz);
  g.computeVertexNormals();
  return tintGeo(g, hex, 0.48);
}

// Drooping side bough: small cone whose apex points outward-down
// from the trunk at a tier base (the skirt that breaks the cone stack).
function sideBough(r: number, h: number, ang: number, y: number, hex: number): THREE.BufferGeometry {
  // Apex fan like boughCone: base ring at origin, apex at (0, h, 0).
  const SEG = 4;
  const fanPos: number[] = [0, h, 0];
  const fanUv: number[] = [0.5, 1];
  const fanIdx: number[] = [];
  for (let si = 0; si < SEG; si++) {
    const a2 = (si / SEG) * Math.PI * 2;
    fanPos.push(Math.cos(a2) * r, 0, Math.sin(a2) * r);
    fanUv.push(si / SEG, 0);
  }
  for (let si = 0; si < SEG; si++) {
    fanIdx.push(0, 1 + ((si + 1) % SEG), 1 + si);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(fanPos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(fanUv), 2));
  g.setIndex(fanIdx);
  g.rotateZ(-2.25); // apex now points out-down (+X, −Y)
  g.rotateY(-ang);
  g.translate(Math.cos(ang) * r * 0.35, y, Math.sin(ang) * r * 0.35);
  g.computeVertexNormals();
  return tintGeo(g, hex, 0.3);
}

// Natural Forbidden Forest conifers (Pass 3): deep spruce-to-moss
// palettes, jittered drooping bough tiers with centre offsets and
// tilts, plus drooping side-bough skirts — replacing the smooth
// bright-green stacked cones. Open-ended parts only (caps buried in
// the tier above); still exactly 2 instanced draws for all trees.
function makePineGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Chunky full-bodied hero pine (Pass 4): thick trunk, five wide
  // overlapping 8-sided drooping bough tiers in rich mossy-pine
  // hues — a natural conical silhouette, zero thin black sticks.
  parts.push(tintGeo(xform(new THREE.CylinderGeometry(0.26, 0.44, 3.0, 6, 1, true), 0, 1.0, 0, 0, 0, 0, 1, 1, 1), 0x54381e, 0.18));
  // [radius, height, centreY, colour, seed, ox, oz, tiltX, tiltZ]
  const tiers: [number, number, number, number, number, number, number, number, number][] = [
    [2.7, 2.6, 2.9, 0x2f5538, 1.3, 0.12, -0.07, 0.05, -0.04],
    [2.15, 2.3, 4.05, 0x3a6442, 4.1, -0.14, 0.10, -0.06, 0.07],
    [1.6, 2.0, 5.05, 0x46744c, 7.7, 0.08, 0.12, 0.08, 0.03],
    [1.05, 1.7, 5.95, 0x548456, 11.2, -0.05, -0.09, -0.04, -0.06],
    [0.55, 1.4, 6.75, 0x649466, 15.9, 0.03, -0.04, 0.03, 0.02],
  ];
  for (const [rad, h, y, hex, seed, ox, oz, tx, tz] of tiers) {
    parts.push(boughCone(rad, h, y, seed, ox, oz, tx, tz, hex));
  }
  // Drooping side boughs at the two lowest tiers.
  parts.push(sideBough(0.95, 1.6, 0.6, 2.2, 0x3a6442));
  parts.push(sideBough(0.9, 1.5, 2.8, 2.4, 0x2f5538));
  parts.push(sideBough(0.7, 1.3, 4.4, 3.4, 0x46744c));
  return mergeParts(parts);
}

function makeSpruceGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Tall narrow hero spruce (Pass 4): six wide 8-sided tiers in
  // deep dark-spruce hues lightening to mossy tips — full-bodied
  // conical silhouette matching the canopy mounds behind them.
  parts.push(tintGeo(xform(new THREE.CylinderGeometry(0.2, 0.36, 3.4, 6, 1, true), 0, 1.2, 0, 0, 0, 0, 1, 1, 1), 0x46301a, 0.18));
  const tiers: [number, number, number, number, number, number, number, number, number][] = [
    [1.7, 2.4, 3.05, 0x2a4c36, 2.2, 0.09, 0.06, 0.04, 0.05],
    [1.42, 2.2, 4.2, 0x345c40, 5.9, -0.08, -0.11, -0.05, -0.04],
    [1.12, 2.0, 5.25, 0x3e6c48, 9.4, 0.11, -0.05, 0.06, -0.07],
    [0.82, 1.8, 6.2, 0x4a7a52, 13.1, -0.06, 0.08, -0.03, 0.04],
    [0.52, 1.55, 7.05, 0x56885c, 17.6, 0.04, -0.04, 0.05, 0.02],
    [0.26, 1.3, 7.85, 0x649868, 21.3, -0.02, 0.02, -0.02, -0.03],
  ];
  for (const [rad, h, y, hex, seed, ox, oz, tx, tz] of tiers) {
    parts.push(boughCone(rad, h, y, seed, ox, oz, tx, tz, hex));
  }
  parts.push(sideBough(0.75, 1.4, 1.4, 2.7, 0x345c40));
  parts.push(sideBough(0.68, 1.3, 3.9, 3.3, 0x3e6c48));
  parts.push(sideBough(0.6, 1.2, 5.9, 4.0, 0x345c40));
  return mergeParts(parts);
}

const TREE_TINTS: Record<'pine' | 'spruce', number[]> = {
  pine: [0xe7f0dc, 0xdce8d0, 0xd0e0c4, 0xe8e2c8, 0xc8d8bc, 0xe0d8bc, 0xc2d4b4, 0xe4dcc4],
  spruce: [0xdce8d4, 0xd2e0cc, 0xe4eed8, 0xd6e2d0, 0xc8d8c4, 0xd4dcc4, 0xdce0c8, 0xc6d6c0],
};

type TreeSpot = {
  x: number; z: number; s: number; yaw: number; tint: number;
  lean: number; leanDir: number;
  slimX?: number; slimY?: number;
};

function plantTrees(
  geo: THREE.BufferGeometry,
  mat: THREE.MeshLambertMaterial,
  spots: TreeSpot[],
  slimX = 1,
  slimY = 1,
): InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, spots.length));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const qLean = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const axis = new THREE.Vector3();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < spots.length; i++) {
    const sp = spots[i]!;
    // Trunk buried slightly into the sculpted ground — nothing floats.
    p.set(sp.x, terrainHeight(sp.x, sp.z) - 0.35 * sp.s, sp.z);
    qYaw.setFromAxisAngle(up, sp.yaw);
    // Subtle organic lean (≤3.5°) in a per-tree direction.
    axis.set(Math.cos(sp.leanDir), 0, Math.sin(sp.leanDir));
    qLean.setFromAxisAngle(axis, sp.lean);
    q.copy(qYaw).multiply(qLean);
    s.set(sp.s * (sp.slimX ?? slimX), sp.s * (0.92 + (sp.tint % 7) * 0.02) * (sp.slimY ?? slimY), sp.s * (sp.slimX ?? slimX));
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setHex(sp.tint));
  }
  mesh.count = spots.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}

// Dense organic groves (Pass 2): trees cluster in natural stands on
// the rolling embankments framing the stadium instead of sparse evenly
// spaced solo cones. ~230 instanced conifers in the same 2 draws,
// on the new close-in knolls where they silhouette against sky and
// heather slopes. Every spot is seated by plantTrees on terrainHeight.
function treeSpots(kind: 'pine' | 'spruce'): TreeSpot[] {
  const out: TreeSpot[] = [];
  const groves = kind === 'pine' ? 26 : 20;
  const seed = kind === 'pine' ? 17 : 91;
  // Deep natural tints (Pass 3): instance colour now darkens the
  // deep-spruce vertex colours instead of bleaching them bright.
  const tints = TREE_TINTS[kind];
  for (let g = 0; g < groves; g++) {
    const gu = hash01(seed + g * 5.7);
    const gv = hash01(seed + g * 11.3 + 4);
    const gw = hash01(seed + g * 19.1 + 9);
    // Grove centres in three bands: near framing ring (96–145 m),
    // mid knolls (145–240 m), and the castle-valley approach.
    let gr: number;
    let ga: number;
    const band = g % 3;
    if (band === 0) {
      gr = 98 + gu * 47;
      ga = (g / groves) * Math.PI * 2 * 1.35 + gv * 0.8;
    } else if (band === 1) {
      gr = 145 + gu * 95;
      ga = (g / groves) * Math.PI * 2 * 1.9 + gv * 0.9;
    } else {
      ga = Math.atan2(CASTLE_ANCHOR.z, CASTLE_ANCHOR.x) + (gu - 0.5) * 1.5;
      gr = Math.hypot(CASTLE_ANCHOR.x, CASTLE_ANCHOR.z) - 40 - gv * 70;
    }
    const gcx = Math.cos(ga) * gr;
    const gcz = Math.sin(ga) * gr;
    const members = 2 + Math.floor(gw * 3); // 2-4 per grove (Pass 4 tri budget)
    for (let k = 0; k < members; k++) {
      const i = g * 9 + k;
      const u = hash01(seed + i * 3.1);
      const v = hash01(seed + i * 7.7 + 4);
      const w = hash01(seed + i * 13.3 + 9);
      // Clustered offset: tight core with a few outliers.
      const spread = k === 0 ? 2.5 : 5 + v * 11;
      const ang2 = u * Math.PI * 2;
      const x = gcx + Math.cos(ang2) * spread;
      const z = gcz + Math.sin(ang2) * spread;
      if (Math.hypot(x - CASTLE_ANCHOR.x, z - CASTLE_ANCHOR.z) < 32) continue;
      if (Math.hypot(x, z) < 94) continue;
      const ld = Math.hypot((x - 205) / 1.25, z + 262);
      if (ld < 82) continue;
      // Keep trees off the approach road corridor (x≈18–44, z −38…−122).
      if (x > 8 && x < 58 && z < -30 && z > -135 && Math.abs(x - (30 + z * 0.12)) < 9) continue;
      const s = kind === 'pine' ? 1.0 + w * 1.3 : 1.1 + w * 1.4;
      out.push({
        x, z, s,
        yaw: w * Math.PI * 2,
        tint: tints[i % tints.length]!,
        lean: (hash01(i * 2.9) - 0.5) * 0.12,
        leanDir: hash01(i * 4.3) * Math.PI * 2,
      });
    }
  }
  return out;
}

function makeSpot(kind: 'pine' | 'spruce', x: number, z: number, s: number, seedIdx: number): TreeSpot {
  const tints = TREE_TINTS[kind];
  return {
    x, z, s,
    yaw: hash01(seedIdx * 3.7) * Math.PI * 2,
    tint: tints[seedIdx % tints.length]!,
    lean: (hash01(seedIdx * 2.9) - 0.5) * 0.12,
    leanDir: hash01(seedIdx * 4.3) * Math.PI * 2,
  };
}

// Pass 4 placement: hero trees cluster where the eye lands — along
// the loch shoreline, flanking the castle approach road, and on the
// stadium-facing front rims of the canopy mounds (transitioning
// organically into the continuous forest wall behind them).
function shoreSpots(kind: 'pine' | 'spruce'): TreeSpot[] {
  const out: TreeSpot[] = [];
  for (let k = 0; k < 18; k++) {
    if ((k % 2 === 0) !== (kind === 'pine')) continue;
    const az = hash01(k * 7.3 + 31) * Math.PI * 2;
    const ld = 90 + hash01(k * 3.9 + 7) * 26;
    const x = LOCH_CENTER.x + Math.cos(az) * 1.25 * ld;
    const z = LOCH_CENTER.y + Math.sin(az) * ld;
    out.push(makeSpot(kind, x, z, 1.15 + hash01(k * 5.1) * 0.85, 400 + k * 7));
  }
  return out;
}

// Lazy: terrain.ts <-> vista.ts are circular, so ROAD_CTRL must not
// be read during vista module evaluation (TDZ if terrain loads last).
let roadCurveCache: THREE.CatmullRomCurve3 | null = null;
function roadCurveVista(): THREE.CatmullRomCurve3 {
  if (!roadCurveCache) {
    roadCurveCache = new THREE.CatmullRomCurve3(
      ROAD_CTRL.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    );
  }
  return roadCurveCache;
}

function roadSpots(kind: 'pine' | 'spruce'): TreeSpot[] {
  const out: TreeSpot[] = [];
  const curve = roadCurveVista();
  for (let k = 0; k < 10; k++) {
    if ((k % 2 === 0) !== (kind === 'pine')) continue;
    const t = 0.06 + (k / 9) * 0.88;
    const pt = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const tl = Math.hypot(tan.x, tan.z) || 1;
    const side = k % 4 < 2 ? 1 : -1;
    const off = (10 + hash01(k * 6.1) * 5) * side;
    const x = pt.x + (-tan.z / tl) * off;
    const z = pt.z + (tan.x / tl) * off;
    out.push(makeSpot(kind, x, z, 1.2 + hash01(k * 4.7) * 0.7, 700 + k * 11));
  }
  return out;
}

function moundFrontSpots(kind: 'pine' | 'spruce'): TreeSpot[] {
  const out: TreeSpot[] = [];
  const wantPine = kind === 'pine';
  FOREST_MOUNDS.forEach((mnd, mi) => {
    if ((mi % 2 === 0) !== wantPine) return;
    for (let k = 0; k < 5; k++) {
      const seedIdx = mi * 17 + k * 5 + (wantPine ? 900 : 1200);
      const ang = hash01(seedIdx * 1.3) * Math.PI * 2;
      const rr = mnd.r * (0.16 + hash01(seedIdx * 2.1) * 0.92);
      const x = mnd.x + Math.cos(ang) * rr;
      const z = mnd.z + Math.sin(ang) * rr;
      if (Math.hypot(x - CASTLE_ANCHOR.x, z - CASTLE_ANCHOR.z) < 34) continue;
      if (Math.hypot(x, z) < 96) continue;
      out.push(makeSpot(kind, x, z, 1.25 + hash01(seedIdx * 3.3) * 1.35, seedIdx));
    }
  });
  return out;
}

// Painted backdrop rings sit just behind the extended terrain (mesh
// ends at 1120 m). The 3D hills are the ground at the horizon; the
// rings only add peaks that rise above that skyline, with opaque
// bases buried behind the far ridge.
function buildCyclorama(scene: Scene, macro: THREE.Texture | null, backdrop: THREE.Texture): Mesh {
  const SEG = 72;
  const ring = (radius: number, height: number, cy: number, v0: number, v1: number) => {
    const g = new THREE.CylinderGeometry(radius, radius, height, SEG, 1, true);
    g.translate(0, cy, 0);
    const uvA = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uvA.count; i++) uvA.setY(i, v0 + uvA.getY(i) * (v1 - v0));
    return g.index ? g.toNonIndexed() : g;
  };
  // Sit just behind the terrain edge so a high camera never sees a
  // gap of sky or a second ground plane between the ridge and the hills.
  // Bottoms stay under the ridge saddles.
  const far = ring(1216, 320, 78, 0.5, 1.0);
  const mid = ring(1134, 230, 42, 0.0, 0.5);
  const parts = [far, mid];
  let total = 0;
  for (const part of parts) total += (part.attributes.position as THREE.BufferAttribute).count;
  const pos = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let off = 0;
  for (const part of parts) {
    const n = (part.attributes.position as THREE.BufferAttribute).count;
    pos.set((part.attributes.position as THREE.BufferAttribute).array as Float32Array, off * 3);
    uv.set((part.attributes.uv as THREE.BufferAttribute).array as Float32Array, off * 2);
    off += n;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const cycloMat = new THREE.MeshBasicMaterial({
    map: backdrop,
    color: new THREE.Color(1, 1, 1),
    transparent: true,
    // Sky texels keep the hill color at a low alpha so filtering does
    // not fringe the ridge with black. Discard that sky here.
    alphaTest: 0.5,
    depthWrite: false,
    side: THREE.BackSide,
    fog: true,
  });
  // Feet take the same fog as the ridge. Peaks keep a lighter haze,
  // because full fog at the ring distance washes the skyline out.
  const cycloNight = { value: 0 };
  const cycloHorizon = { value: new THREE.Color(1, 1, 1) };
  cycloMat.onBeforeCompile = (shader) => {
    shader.uniforms.uMacro = { value: macro };
    shader.uniforms.uNight = cycloNight;
    shader.uniforms.uHorizon = cycloHorizon;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCycloWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCycloWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vCycloWorld;\nuniform sampler2D uMacro;\nuniform float uNight;\nuniform vec3 uHorizon;')
      .replace(
        '#include <map_fragment>',
        [
          '#include <map_fragment>',
          '{',
          // Continue the ridge ground onto the painted feet. The macro
          // map already carries the same hillshade as the 3D slope, so
          // the skyline does not step onto a flat painted band.
          '  float band = step(0.5, vMapUv.y);',
          '  float localV = mix(vMapUv.y * 2.0, (vMapUv.y - 0.5) * 2.0, band);',
          '  float foot = 1.0 - smoothstep(0.16, 0.58, localV);',
          '  vec2 radial = normalize(vCycloWorld.xz);',
          '  vec2 mUv = (radial * 860.0 + 1200.0) / 2400.0;',
          '  vec3 ground = texture2D(uMacro, mUv).rgb;',
          '  diffuseColor.rgb = mix(diffuseColor.rgb, ground, foot * 0.82);',
          '  float luma = dot(diffuseColor.rgb, vec3(0.30, 0.50, 0.20));',
          '  vec3 nightHill = vec3(luma) * uHorizon * vec3(0.72, 0.80, 1.05);',
          '  diffuseColor.rgb = mix(diffuseColor.rgb, nightHill, uNight);',
          '}',
        ].join('\n'),
      )
      .replace(
        '#include <fog_fragment>',
        [
          '#ifdef USE_FOG',
          'float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);',
          'float band = step(0.5, vMapUv.y);',
          'float localV = mix(vMapUv.y * 2.0, (vMapUv.y - 0.5) * 2.0, band);',
          'float foot = 1.0 - smoothstep(0.22, 0.70, localV);',
          'gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor * mix(0.42, 0.72, foot));',
          '#endif',
        ].join('\n'),
      );
  };
  cycloMat.customProgramCacheKey = () => 'quest-cyclo-night-v5';
  cycloMat.userData.night = cycloNight;
  cycloMat.userData.horizon = cycloHorizon;
  const mesh = new THREE.Mesh(geo, cycloMat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.name = 'CycloramaRings';
  scene.add(mesh);
  return mesh;
}

export function buildVista(scene: Scene, sunDir: THREE.Vector3): VistaVisual {
  const backdrop = cycloramaTexture();
  const terrain = buildTerrain(scene, sunDir, backdrop);
  const macro = (terrain.mesh.material as THREE.MeshLambertMaterial).map;
  const cyclorama = buildCyclorama(scene, macro, backdrop);
  const treeMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    fog: true,
    side: THREE.DoubleSide,
  });
  treeMat.color = new THREE.Color(1.04, 1.06, 0.98);
  const treeHaze = { value: new THREE.Color(0.227, 0.322, 0.220) };
  // Distant conifers sit on the hazed ridge. Match that haze so a dark
  // tree line does not redraw the seam the terrain just dissolved.
  treeMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTreeHaze = treeHaze;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTreeHaze;')
      .replace(
        '#include <fog_fragment>',
        [
          '#include <fog_fragment>',
          '#ifdef USE_FOG',
          'float treeHaze = smoothstep(480.0, 760.0, vFogDepth);',
          'gl_FragColor.rgb = mix(gl_FragColor.rgb, uTreeHaze, treeHaze * 0.45);',
          '#endif',
        ].join('\n'),
      );
  };
  treeMat.customProgramCacheKey = () => 'quest-tree-horizon-haze-v15';
  // Pass 5: ONE instanced draw for all conifers. Spruce spots reuse
  // the pine geometry slimmed/tallened per-instance (at 80 m+ the
  // pine/spruce distinction is silhouette-subtle; density is kept).
  const pineSpots: TreeSpot[] = [
    ...treeSpots('pine'), ...shoreSpots('pine'), ...roadSpots('pine'), ...moundFrontSpots('pine'),
  ];
  const spruceSpots: TreeSpot[] = [
    ...treeSpots('spruce'), ...shoreSpots('spruce'), ...roadSpots('spruce'), ...moundFrontSpots('spruce'),
  ].map((sp) => ({ ...sp, slimX: 0.72, slimY: 1.18 }));
  const pineGeo = makePineGeo();
  const trees = plantTrees(pineGeo, treeMat, [...pineSpots, ...spruceSpots]);
  // Bake every conifer into one mesh. Forest cover is the trees on
  // the risen hillside, not a separate canopy shell laid over it.
  const treeParts: THREE.BufferGeometry[] = [];
  const tmpM = new THREE.Matrix4();
  const instCol = trees.instanceColor;
  for (let i = 0; i < trees.count; i++) {
    trees.getMatrixAt(i, tmpM);
    const g = pineGeo.index ? pineGeo.toNonIndexed() : pineGeo.clone();
    g.applyMatrix4(tmpM);
    const ca = g.attributes.color as THREE.BufferAttribute;
    const arr = ca.array as Float32Array;
    const cr = instCol ? instCol.getX(i) : 1;
    const cg = instCol ? instCol.getY(i) : 1;
    const cb = instCol ? instCol.getZ(i) : 1;
    for (let v = 0; v < arr.length; v += 3) {
      arr[v] = arr[v]! * cr;
      arr[v + 1] = arr[v + 1]! * cg;
      arr[v + 2] = arr[v + 2]! * cb;
    }
    treeParts.push(g);
  }
  const mergedTrees = new THREE.Mesh(mergeParts(treeParts), treeMat);
  mergedTrees.castShadow = false;
  mergedTrees.receiveShadow = false;
  mergedTrees.frustumCulled = false;
  mergedTrees.name = 'ForestCanopy';
  scene.remove(trees);
  scene.add(mergedTrees);
  const dayTreeHaze = new THREE.Color(0.227, 0.322, 0.220);
  const fogTint = new THREE.Color();
  return {
    terrain,
    cyclorama,
    canopy: mergedTrees,
    trees: mergedTrees,
    setNightLook(horizonHex: number, night: number, fogHex: number) {
      const cycloMatLive = cyclorama.material as THREE.MeshBasicMaterial;
      const liveHorizon = cycloMatLive.userData.horizon as { value: THREE.Color };
      const liveNight = cycloMatLive.userData.night as { value: number };
      liveHorizon.value.setHex(horizonHex);
      liveNight.value = night;
      cycloMatLive.color.setHex(horizonHex);
      terrain.horizon.value.setHex(horizonHex);
      terrain.night.value = night;
      fogTint.setHex(fogHex);
      treeHaze.value.copy(dayTreeHaze).lerp(fogTint, night);
    },
    update(time: number) {
      terrain.update(time);
    },
  };
}
