// rival-seeker-test.mjs — opposing Seeker hunt, catch radius, and sky moods.
// Run: node --experimental-strip-types test/rival-seeker-test.mjs
import * as R from "../src/rival-seeker-ai.ts";
import * as S from "../src/sky-mood.ts";

function altitudeHazeAmount(altitudeM) {
  const t = (altitudeM - 6) / 14;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

function hoopPassEnd(prev, curr) {
  const HOOP_X = 52;
  const HOOP_HEIGHTS = [12, 16, 20];
  const HOOP_Z = [-4.5, 0, 4.5];
  const r = 1.7;
  for (const endX of [-HOOP_X, HOOP_X]) {
    if ((prev.x - endX) * (curr.x - endX) > 0) continue;
    const dx = curr.x - prev.x;
    if (Math.abs(dx) < 1e-6) continue;
    const t = (endX - prev.x) / dx;
    if (t < 0 || t > 1) continue;
    const y = prev.y + (curr.y - prev.y) * t;
    const z = prev.z + (curr.z - prev.z) * t;
    for (let i = 0; i < 3; i++) {
      const dy = y - HOOP_HEIGHTS[i];
      const dz = z - HOOP_Z[i];
      if (dy * dy + dz * dz < r * r) return endX < 0 ? -1 : 1;
    }
  }
  return 0;
}

let pass = 0, fail = 0;
const check = (name, ok, detail = "") => {
  ok ? pass++ : fail++;
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? "  [" + detail + "]" : ""));
};

const rng = (() => {
  let a = 7;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
})();

{
  const rival = R.createRivalSeeker({ x: 22, y: 12, z: -8 });
  check("rival starts searching", rival.mode === R.MODE_SEARCH);
  const snitch = { x: -10, y: 10, z: 4 };
  const snitchVel = { x: 0, y: 0, z: 0 };
  const player = { x: 0, y: 1.6, z: 0.5 };
  for (let i = 0; i < 72 * 3; i++) R.stepRivalSeeker(rival, snitch, snitchVel, player, 1 / 72, true);
  check("rival still searching before hunt delay", rival.mode === R.MODE_SEARCH, "t=" + rival.time.toFixed(2));
  for (let i = 0; i < 72 * 6; i++) R.stepRivalSeeker(rival, snitch, snitchVel, player, 1 / 72, true);
  check("rival hunts after the delay", rival.mode === R.MODE_HUNT, "mode=" + rival.mode);
  const d0 = Math.hypot(rival.pos.x - snitch.x, rival.pos.y - snitch.y, rival.pos.z - snitch.z);
  let minD = d0;
  let caught = false;
  for (let i = 0; i < 72 * 8; i++) {
    R.stepRivalSeeker(rival, snitch, snitchVel, player, 1 / 72, true);
    const d = Math.hypot(rival.pos.x - snitch.x, rival.pos.y - snitch.y, rival.pos.z - snitch.z);
    if (d < minD) minD = d;
    if (R.rivalCaughtSnitch(rival, snitch)) caught = true;
  }
  check("hunting rival closes on a still snitch", minD < 2.5, "min " + minD.toFixed(2) + " from " + d0.toFixed(1));
  check("hunting rival can catch a still snitch", caught);
  const speed = Math.hypot(rival.vel.x, rival.vel.y, rival.vel.z);
  check("rival speed stays at or under the cap", speed <= R.RIVAL_MAX_SPEED + 1e-6, speed.toFixed(2));
  const e = (rival.pos.x * rival.pos.x) / (R.BOUNDS.x * R.BOUNDS.x) + (rival.pos.z * rival.pos.z) / (R.BOUNDS.z * R.BOUNDS.z);
  check("rival stays inside the pitch", e <= 1.001 && rival.pos.y >= R.BOUNDS.minY && rival.pos.y <= R.BOUNDS.maxY);
}

{
  const rival = R.createRivalSeeker({ x: 0, y: 10, z: 0 });
  rival.mode = R.MODE_HUNT;
  check("catch misses outside the radius", R.rivalCaughtSnitch(rival, { x: 2, y: 10, z: 0 }) === false);
  check("catch lands inside the radius", R.rivalCaughtSnitch(rival, { x: 0.2, y: 10, z: 0 }) === true);
  rival.mode = R.MODE_SEARCH;
  check("searching rival cannot steal the snitch", R.rivalCaughtSnitch(rival, { x: 0, y: 10, z: 0 }) === false);
}

{
  const out = { x: 0, y: 0, z: 0 };
  R.nearerHunter({ x: 0, y: 0, z: 0 }, { x: 9, y: 0, z: 0 }, { x: 8, y: 0, z: 0 }, out);
  check("nearer hunter is the rival when the rival is closer", out.x === 9);
  R.nearerHunter({ x: 0, y: 0, z: 0 }, { x: 9, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, out);
  check("nearer hunter is the player when the player is closer", out.x === 0);
}

{
  const rival = R.createRivalSeeker();
  R.resetRivalSeeker(rival, rng);
  check("reset returns the rival to search", rival.mode === R.MODE_SEARCH && rival.huntIn > 3);
}

check("sky name dusk", S.skyMoodByName("dusk") === S.SKY_DUSK);
check("sky name night", S.skyMoodByName("night") === S.SKY_NIGHT);
check("sky name overcast", S.skyMoodByName("overcast") === S.SKY_OVERCAST);
check("sky cycle wraps", S.nextSkyMood(S.SKY_OVERCAST) === S.SKY_GOLDEN);
check("golden mood keeps the long haze", S.skyMoodAt(0).fogNear === 400 && S.skyMoodAt(0).fogFar === 1280);
check("overcast pulls fog in", S.skyMoodAt(S.SKY_OVERCAST).fogNear < S.skyMoodAt(0).fogNear);
check("night is darker than dusk", S.skyMoodAt(S.SKY_NIGHT).exposure < S.skyMoodAt(S.SKY_DUSK).exposure);
check("night horizon is darker than the day horizon", S.skyMoodAt(S.SKY_NIGHT).horizon < S.skyMoodAt(0).horizon);
check("sky blend lasts long enough to read as dusk", S.SKY_BLEND_SEC >= 6);
{
  const mid = S.blendSkyMood(S.skyMoodAt(S.SKY_GOLDEN), S.skyMoodAt(S.SKY_NIGHT), 0.5);
  check("halfway blend sits between day and night exposure",
    mid.exposure < S.skyMoodAt(S.SKY_GOLDEN).exposure && mid.exposure > S.skyMoodAt(S.SKY_NIGHT).exposure);
  check("halfway blend is partway into night", mid.night > 0.2 && mid.night < 0.8);
}
check("haze is off near the grass", altitudeHazeAmount(2) === 0);
check("haze is full high above the stands", altitudeHazeAmount(24) === 1);
check("haze rises through the climb", altitudeHazeAmount(13) > 0.2 && altitudeHazeAmount(13) < 0.9);

check(
  "east hoop pass scores the east end",
  hoopPassEnd({ x: 50, y: 16, z: 0 }, { x: 54, y: 16, z: 0 }) === 1,
);
check(
  "west hoop pass scores the west end",
  hoopPassEnd({ x: -50, y: 16, z: 0 }, { x: -54, y: 16, z: 0 }) === -1,
);
check(
  "a miss beside the hoop scores nothing",
  hoopPassEnd({ x: 50, y: 8, z: 0 }, { x: 54, y: 8, z: 0 }) === 0,
);

console.log(pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
