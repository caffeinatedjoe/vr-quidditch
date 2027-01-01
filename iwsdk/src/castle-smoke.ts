// castle-smoke.ts — a thin chimney thread on the castle crag so the
// far keep reads as occupied when the player looks away from the snitch.

import * as THREE from '@iwsdk/core';
import type { Points, Scene } from '@iwsdk/core';
import { CASTLE_ANCHOR } from './vista.js';
import { terrainHeight } from './terrain.js';

export function buildCastleSmoke(scene: Scene): { mesh: Points; update: (time: number) => void } {
  const count = 18;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const phase = new Float32Array(count);
  const gy = terrainHeight(CASTLE_ANCHOR.x, CASTLE_ANCHOR.z);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = CASTLE_ANCHOR.x + 6;
    pos[i * 3 + 1] = gy + 48;
    pos[i * 3 + 2] = CASTLE_ANCHOR.z + 4;
    phase[i] = i / count;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  const uTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uTime },
    vertexShader: [
      'attribute float aPhase;',
      'uniform float uTime;',
      'varying float vA;',
      'void main() {',
      '  float t = fract(uTime * 0.045 + aPhase);',
      '  vec3 p = position;',
      '  p.y += t * 16.0;',
      '  p.x += sin(t * 6.0 + aPhase * 8.0) * (0.4 + t * 2.2);',
      '  p.z += cos(t * 4.5 + aPhase * 5.0) * (0.3 + t * 1.6);',
      '  vA = (1.0 - t) * smoothstep(0.0, 0.12, t);',
      '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
      '  gl_PointSize = (18.0 + t * 28.0) * (80.0 / max(20.0, -mv.z));',
      '  gl_Position = projectionMatrix * mv;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'varying float vA;',
      'void main() {',
      '  vec2 c = gl_PointCoord * 2.0 - 1.0;',
      '  float d = dot(c, c);',
      '  if (d > 1.0) discard;',
      '  float a = vA * (1.0 - d) * 0.28;',
      '  gl_FragColor = vec4(0.72, 0.70, 0.66, a);',
      '}',
    ].join('\n'),
  });
  const mesh = new THREE.Points(geo, mat);
  mesh.name = 'CastleSmoke';
  mesh.frustumCulled = false;
  scene.add(mesh);
  return {
    mesh,
    update(time: number) {
      uTime.value = time;
    },
  };
}
