// birds.ts — a small flock circling above the stands. One instanced
// draw, GPU wingbeat. They sell distance and life without adding a
// gameplay system.

import * as THREE from '@iwsdk/core';
import type { InstancedMesh, Scene } from '@iwsdk/core';

const COUNT = 18;

export type BirdFlock = {
  mesh: InstancedMesh;
  update: (time: number) => void;
};

function birdGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array([
    0, 0, 0.18, -0.42, 0.02, -0.04, -0.08, 0, -0.08,
    0, 0, 0.18, 0.08, 0, -0.08, 0.42, 0.02, -0.04,
    0, 0.01, 0.16, -0.06, 0, -0.16, 0.06, 0, -0.16,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export function buildBirds(scene: Scene): BirdFlock {
  const uTime = { value: 0 };
  const mat = new THREE.MeshLambertMaterial({ color: 0x2a241c });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms['uTime'] = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        [
          '#include <begin_vertex>',
          'float flap = sin(uTime * 9.0 + instanceMatrix[3].x * 0.2);',
          'transformed.y += abs(transformed.x) * flap * 0.55;',
        ].join('\n'),
      );
  };
  mat.customProgramCacheKey = () => 'quest-bird-flap-v1';
  const mesh = new THREE.InstancedMesh(birdGeometry(), mat, COUNT);
  mesh.name = 'BirdFlock';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  scene.add(mesh);
  const dummy = new THREE.Object3D();
  function update(time: number): void {
    uTime.value = time;
    for (let i = 0; i < COUNT; i++) {
      const a = time * (0.18 + (i % 5) * 0.015) + i * 0.7;
      const r = 52 + (i % 6) * 6;
      dummy.position.set(Math.cos(a) * r, 26 + (i % 4) * 3.2 + Math.sin(time * 0.7 + i) * 1.2, Math.sin(a) * r * 0.55);
      dummy.rotation.set(0, -a + Math.PI / 2, Math.sin(time * 9 + i) * 0.15);
      dummy.scale.setScalar(1.15 + (i % 3) * 0.15);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return { mesh, update };
}
