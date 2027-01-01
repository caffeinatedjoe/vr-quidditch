// air-motes.ts — sunlit dust in the stadium air. GPU points, one draw.
// Motes drift on the vertex stage; the fragment shader only lights the
// ones facing the sun, so the air reads as volume without a fog pass.

import * as THREE from '@iwsdk/core';
import type { Points, Scene } from '@iwsdk/core';

const COUNT = 420;

export type AirMotes = {
  points: Points;
  update: (time: number, sunX: number, sunY: number, sunZ: number) => void;
};

export function buildAirMotes(scene: Scene): AirMotes {
  const pos = new Float32Array(COUNT * 3);
  const seed = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const a = i * 2.399963;
    const r = 8 + (i % 47) * 1.15;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = 2.5 + (i % 19) * 1.35;
    pos[i * 3 + 2] = Math.sin(a) * r * 0.62;
    seed[i] = (i % 97) / 97;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const uTime = { value: 0 };
  const uSun = { value: new THREE.Vector3(0.63, 0.22, -0.74) };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uTime, uSun },
    vertexShader: [
      'attribute float aSeed;',
      'uniform float uTime;',
      'varying float vSeed;',
      'varying float vSun;',
      'uniform vec3 uSun;',
      'void main() {',
      '  vSeed = aSeed;',
      '  vec3 p = position;',
      '  p.x += sin(uTime * 0.17 + aSeed * 12.0) * 1.6;',
      '  p.y += sin(uTime * 0.23 + aSeed * 7.0) * 0.55;',
      '  p.z += cos(uTime * 0.13 + aSeed * 9.0) * 1.2;',
      '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
      '  vec3 viewDir = normalize(-mv.xyz);',
      '  vSun = pow(max(dot(viewDir, normalize((viewMatrix * vec4(uSun, 0.0)).xyz)), 0.0), 3.0);',
      '  gl_PointSize = (1.6 + aSeed * 2.4) * (90.0 / max(8.0, -mv.z));',
      '  gl_Position = projectionMatrix * mv;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'varying float vSeed;',
      'varying float vSun;',
      'void main() {',
      '  vec2 c = gl_PointCoord * 2.0 - 1.0;',
      '  float d = dot(c, c);',
      '  if (d > 1.0) discard;',
      '  float a = (1.0 - d) * (0.045 + vSun * 0.22);',
      '  gl_FragColor = vec4(1.0, 0.86, 0.62, a);',
      '}',
    ].join('\n'),
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'AirMotes';
  points.frustumCulled = false;
  points.renderOrder = 5;
  scene.add(points);
  return {
    points,
    update(time, sunX, sunY, sunZ) {
      uTime.value = time;
      uSun.value.set(sunX, sunY, sunZ);
    },
  };
}
