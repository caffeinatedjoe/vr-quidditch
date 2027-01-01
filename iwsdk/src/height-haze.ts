// height-haze.ts — altitude cue for VR. A soft mist sheet sits over the
// pitch; it is nearly invisible at broom height and reads when the
// player climbs and looks down into the bowl. One draw, no shadow map.

import * as THREE from '@iwsdk/core';
import type { Mesh, Scene } from '@iwsdk/core';

export type HeightHaze = {
  mesh: Mesh;
  update: (altitudeM: number, time: number) => number;
};

export function altitudeHazeAmount(altitudeM: number): number {
  const t = (altitudeM - 6) / 14;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

export function buildHeightHaze(scene: Scene): HeightHaze {
  const uAmt = { value: 0 };
  const uTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    uniforms: { uAmt, uTime },
    vertexShader: [
      'varying vec2 vUv;',
      'varying vec3 vWorld;',
      'void main() {',
      '  vUv = uv;',
      '  vec4 wp = modelMatrix * vec4(position, 1.0);',
      '  vWorld = wp.xyz;',
      '  gl_Position = projectionMatrix * viewMatrix * wp;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform float uAmt;',
      'uniform float uTime;',
      'varying vec2 vUv;',
      'varying vec3 vWorld;',
      'void main() {',
      '  vec2 p = vUv * 2.0 - 1.0;',
      '  float bowl = 1.0 - smoothstep(0.55, 1.05, length(p * vec2(1.0, 1.7)));',
      '  float drift = 0.55 + 0.45 * sin(vWorld.x * 0.07 + uTime * 0.15) * cos(vWorld.z * 0.09 - uTime * 0.11);',
      '  float a = uAmt * bowl * drift * 0.42;',
      '  if (a < 0.01) discard;',
      '  gl_FragColor = vec4(0.78, 0.76, 0.70, a);',
      '}',
    ].join('\n'),
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(150, 70), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 3.2;
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;
  mesh.name = 'HeightHaze';
  scene.add(mesh);
  return {
    mesh,
    update(altitudeM: number, time: number) {
      const amt = altitudeHazeAmount(altitudeM);
      uAmt.value = amt;
      uTime.value = time;
      mesh.visible = amt > 0.02;
      return amt;
    },
  };
}
