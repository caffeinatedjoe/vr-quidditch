// rival-seeker-ai.ts — pure opposing-Seeker hunt. No three.js import.
// The rival searches the far side of the pitch, then pursues the snitch
// with broom-like speed and turn limits so a skilled player can still win.

import type { Vec3Like } from './flight.js';

export const MODE_SEARCH = 0;
export const MODE_HUNT = 1;
export const MODE_CAUGHT = 2;

export const RIVAL_SEARCH_SPEED = 8.4;
export const RIVAL_HUNT_SPEED = 12.1;
export const RIVAL_MAX_SPEED = 12.4;
export const RIVAL_TURN_DEG = 78;
export const RIVAL_CATCH_RADIUS = 1.25;
export const RIVAL_HUNT_DELAY = 6.2;
export const RIVAL_LEAD_SEC = 0.28;
export const BOUNDS = { x: 50, z: 18.5, minY: 2.2, maxY: 21 };

export interface RivalState {
  pos: Vec3Like;
  vel: Vec3Like;
  mode: number;
  time: number;
  huntIn: number;
  searchPhase: number;
  aim: Vec3Like;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createRivalSeeker(pos?: Vec3Like): RivalState {
  return {
    pos: pos ? { x: pos.x, y: pos.y, z: pos.z } : { x: 22, y: 12, z: -8 },
    vel: { x: 0, y: 0, z: 0 },
    mode: MODE_SEARCH,
    time: 0,
    huntIn: RIVAL_HUNT_DELAY,
    searchPhase: 0.4,
    aim: { x: 0, y: 0, z: 0 },
  };
}

export function resetRivalSeeker(state: RivalState, rng: () => number): RivalState {
  const angle = rng() * Math.PI * 2;
  state.pos.x = Math.cos(angle) * 28;
  state.pos.z = Math.sin(angle) * 10;
  state.pos.y = 9 + rng() * 5;
  state.vel.x = 0;
  state.vel.y = 0;
  state.vel.z = 0;
  state.mode = MODE_SEARCH;
  state.time = 0;
  state.huntIn = RIVAL_HUNT_DELAY * (0.75 + rng() * 0.4);
  state.searchPhase = rng() * Math.PI * 2;
  return state;
}

function clampToBounds(state: RivalState): void {
  const e = (state.pos.x * state.pos.x) / (BOUNDS.x * BOUNDS.x) +
    (state.pos.z * state.pos.z) / (BOUNDS.z * BOUNDS.z);
  if (e > 1) {
    const s = 1 / Math.sqrt(e);
    state.pos.x *= s;
    state.pos.z *= s;
    let nx = state.pos.x / (BOUNDS.x * BOUNDS.x);
    let nz = state.pos.z / (BOUNDS.z * BOUNDS.z);
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    const outward = state.vel.x * nx + state.vel.z * nz;
    if (outward > 0) {
      state.vel.x -= outward * nx;
      state.vel.z -= outward * nz;
    }
  }
  if (state.pos.y < BOUNDS.minY) {
    state.pos.y = BOUNDS.minY;
    if (state.vel.y < 0) state.vel.y = 0;
  } else if (state.pos.y > BOUNDS.maxY) {
    state.pos.y = BOUNDS.maxY;
    if (state.vel.y > 0) state.vel.y = 0;
  }
}

function steerLimited(state: RivalState, dirX: number, dirY: number, dirZ: number, speed: number, dt: number): void {
  const dl = Math.hypot(dirX, dirY, dirZ);
  if (dl < 1e-9) return;
  const cur = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
  if (cur < 1e-6) {
    state.vel.x = (dirX / dl) * speed;
    state.vel.y = (dirY / dl) * speed;
    state.vel.z = (dirZ / dl) * speed;
    return;
  }
  const cx = state.vel.x / cur;
  const cy = state.vel.y / cur;
  const cz = state.vel.z / cur;
  const wx = dirX / dl;
  const wy = dirY / dl;
  const wz = dirZ / dl;
  let dot = cx * wx + cy * wy + cz * wz;
  dot = clamp(dot, -1, 1);
  const angle = Math.acos(dot);
  const maxTurn = (RIVAL_TURN_DEG * Math.PI / 180) * dt;
  let nx = wx;
  let ny = wy;
  let nz = wz;
  if (angle > 1e-6 && maxTurn < angle) {
    const t = maxTurn / angle;
    nx = cx + (wx - cx) * t;
    ny = cy + (wy - cy) * t;
    nz = cz + (wz - cz) * t;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
  }
  const accel = 18;
  const next = cur + clamp(speed - cur, -accel * dt, accel * dt);
  state.vel.x = nx * next;
  state.vel.y = ny * next;
  state.vel.z = nz * next;
}

export function stepRivalSeeker(
  state: RivalState,
  snitchPos: Vec3Like,
  snitchVel: Vec3Like,
  playerPos: Vec3Like,
  dt: number,
  snitchAlive: boolean,
): RivalState {
  const step = Math.max(0, dt);
  state.time += step;
  if (!snitchAlive) {
    state.mode = MODE_CAUGHT;
    state.searchPhase += step * 0.55;
    const tx = Math.cos(state.searchPhase) * 18;
    const tz = Math.sin(state.searchPhase) * 8;
    steerLimited(state, tx - state.pos.x, 11 - state.pos.y, tz - state.pos.z, 6.5, step);
  } else {
    state.huntIn -= step;
    if (state.mode !== MODE_HUNT && state.huntIn <= 0) state.mode = MODE_HUNT;
    if (state.mode === MODE_SEARCH) {
      state.searchPhase += step * 0.42;
      // Search the half of the pitch away from the player so the opening
      // seconds are a look-around, not an instant steal.
      const away = playerPos.x >= 0 ? -1 : 1;
      const tx = away * 26 + Math.cos(state.searchPhase) * 8;
      const tz = Math.sin(state.searchPhase * 1.3) * 9;
      const ty = 10 + Math.sin(state.searchPhase * 0.7) * 3;
      steerLimited(state, tx - state.pos.x, ty - state.pos.y, tz - state.pos.z, RIVAL_SEARCH_SPEED, step);
    } else {
      state.aim.x = snitchPos.x + snitchVel.x * RIVAL_LEAD_SEC;
      state.aim.y = snitchPos.y + snitchVel.y * RIVAL_LEAD_SEC;
      state.aim.z = snitchPos.z + snitchVel.z * RIVAL_LEAD_SEC;
      const dist = Math.hypot(
        state.aim.x - state.pos.x,
        state.aim.y - state.pos.y,
        state.aim.z - state.pos.z,
      );
      // Brake inside 8 m so the Seeker can grab instead of sailing past.
      const huntSpeed = dist < 8 ? RIVAL_HUNT_SPEED * Math.max(0.35, dist / 8) : RIVAL_HUNT_SPEED;
      steerLimited(
        state,
        state.aim.x - state.pos.x,
        state.aim.y - state.pos.y,
        state.aim.z - state.pos.z,
        huntSpeed,
        step,
      );
    }
  }

  const speed = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
  if (speed > RIVAL_MAX_SPEED && speed > 1e-9) {
    const s = RIVAL_MAX_SPEED / speed;
    state.vel.x *= s;
    state.vel.y *= s;
    state.vel.z *= s;
  }
  state.pos.x += state.vel.x * step;
  state.pos.y += state.vel.y * step;
  state.pos.z += state.vel.z * step;
  clampToBounds(state);
  return state;
}

export function rivalCaughtSnitch(state: RivalState, snitchPos: Vec3Like): boolean {
  if (state.mode !== MODE_HUNT) return false;
  const dx = state.pos.x - snitchPos.x;
  const dy = state.pos.y - snitchPos.y;
  const dz = state.pos.z - snitchPos.z;
  return dx * dx + dy * dy + dz * dz < RIVAL_CATCH_RADIUS * RIVAL_CATCH_RADIUS;
}

// Snitch flees whichever hunter is closer, so both Seekers pressure it.
export function nearerHunter(
  player: Vec3Like,
  rival: Vec3Like,
  snitch: Vec3Like,
  out: Vec3Like,
): Vec3Like {
  const pd = (player.x - snitch.x) ** 2 + (player.y - snitch.y) ** 2 + (player.z - snitch.z) ** 2;
  const rd = (rival.x - snitch.x) ** 2 + (rival.y - snitch.y) ** 2 + (rival.z - snitch.z) ** 2;
  const src = rd < pd ? rival : player;
  out.x = src.x;
  out.y = src.y;
  out.z = src.z;
  return out;
}
