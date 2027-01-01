// rival-seeker.ts — one opposing Seeker, same cloaked rider as the
// atmosphere flyers, in Slytherin green so the race reads at a glance.
// Two draws: body and air ribbon. Pose comes from rival-seeker-ai.

import * as THREE from '@iwsdk/core';
import type { Group } from '@iwsdk/core';
import { HOUSES } from './houses.js';
import { riderGeometry, trailGeometry } from './ai-players.js';
import type { RivalState } from './rival-seeker-ai.js';

export function buildRivalSeeker(): {
  group: Group;
  update: (state: RivalState) => void;
} {
  const group = new THREE.Group();
  group.name = 'RivalSeeker';
  const riderMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  riderMat.color = new THREE.Color(1.15, 1.15, 1.15);
  riderMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vPart;\nvarying vec3 vAbs;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPart = color.a;\n  vAbs = color.rgb;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPart;\nvarying vec3 vAbs;')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n  diffuseColor.rgb = mix(diffuseColor.rgb, vAbs, step(0.5, vPart));\n  diffuseColor.a = 1.0;',
      );
  };
  riderMat.customProgramCacheKey = () => 'quest-rider-v1';
  const rider = new THREE.Mesh(riderGeometry(), riderMat);
  rider.castShadow = false;
  const house = HOUSES[1]!;
  riderMat.color = new THREE.Color(house.primary).multiplyScalar(1.15);

  const trailMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  const trail = new THREE.Mesh(trailGeometry(), trailMat);
  trailMat.color = new THREE.Color(house.secondary);
  trail.renderOrder = 6;
  group.add(rider, trail);

  const look = new THREE.Vector3();
  function update(state: RivalState): void {
    const speed = Math.hypot(state.vel.x, state.vel.y, state.vel.z);
    group.position.set(state.pos.x, state.pos.y, state.pos.z);
    if (speed > 0.2) {
      look.set(state.pos.x + state.vel.x, state.pos.y + state.vel.y, state.pos.z + state.vel.z);
      group.up.set(0, 1, 0);
      group.lookAt(look);
      const bank = THREE.MathUtils.clamp(state.vel.x * 0.02, -0.55, 0.55);
      group.rotateZ(bank);
    }
    trail.position.set(0, 0, -1.05);
    trail.scale.set(1, 1, 1.15);
  }
  return { group, update };
}
