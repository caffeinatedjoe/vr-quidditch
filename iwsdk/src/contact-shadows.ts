// contact-shadows.ts — cheap grounding discs for flying objects and
// hoop bases. One InstancedMesh, no shadow maps. Height fades the
// blob so a high broom still reads as airborne.

import * as THREE from '@iwsdk/core';
import type { InstancedMesh, Scene } from '@iwsdk/core';
import { HOOP_HEIGHTS, HOOP_X, HOOP_Z } from './pitch.js';

const MAX_BLOBS = 16;
const FADE_HEIGHT = 16;

export type ContactShadows = {
  mesh: InstancedMesh;
  update: (args: {
    playerX: number;
    playerY: number;
    playerZ: number;
    snitchX: number;
    snitchY: number;
    snitchZ: number;
    snitchVisible: boolean;
    bludgerX: number[];
    bludgerY: number[];
    bludgerZ: number[];
    riderX: number[];
    riderY: number[];
    riderZ: number[];
    rivalX?: number;
    rivalY?: number;
    rivalZ?: number;
  }) => void;
};

function makeBlobTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 64;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(18,22,10,0.62)');
  g.addColorStop(0.45, 'rgba(18,22,10,0.28)');
  g.addColorStop(1, 'rgba(18,22,10,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export function buildContactShadows(scene: Scene): ContactShadows {
  const mat = new THREE.MeshBasicMaterial({
    map: makeBlobTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
    fog: false,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, MAX_BLOBS);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.name = 'ContactShadows';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  scene.add(mesh);

  const dummy = new THREE.Object3D();
  dummy.rotation.x = -Math.PI / 2;

  const place = (i: number, x: number, y: number, z: number, radius: number, groundY: number) => {
    const h = Math.max(0, y - groundY);
    const fade = Math.max(0, 1 - h / FADE_HEIGHT);
    if (fade <= 0.02) {
      dummy.scale.set(0, 0, 0);
    } else {
      const s = radius * (0.85 + h * 0.07) * (0.55 + 0.45 * fade);
      dummy.position.set(x, groundY + 0.035, z);
      dummy.scale.set(s, s, 1);
    }
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  };

  // Static hoop-base grounding, written once.
  let hoopIndex = 8;
  for (const endX of [-HOOP_X, HOOP_X]) {
    for (let i = 0; i < HOOP_Z.length; i++) {
      place(hoopIndex, endX, 0.2, HOOP_Z[i]!, 1.6 + HOOP_HEIGHTS[i]! * 0.02, 0.02);
      hoopIndex++;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;

  return {
    mesh,
    update(args) {
      place(0, args.playerX, args.playerY, args.playerZ, 1.35, 0.02);
      place(1, args.bludgerX[0] ?? 0, args.bludgerY[0] ?? 99, args.bludgerZ[0] ?? 0, 0.7, 0.02);
      place(2, args.bludgerX[1] ?? 0, args.bludgerY[1] ?? 99, args.bludgerZ[1] ?? 0, 0.7, 0.02);
      if (args.snitchVisible) {
        place(3, args.snitchX, args.snitchY, args.snitchZ, 0.42, 0.02);
      } else {
        place(3, 0, 99, 0, 0.42, 0.02);
      }
      for (let i = 0; i < 4; i++) {
        place(4 + i, args.riderX[i] ?? 0, args.riderY[i] ?? 99, args.riderZ[i] ?? 0, 1.05, 0.02);
      }
      place(14, args.rivalX ?? 0, args.rivalY ?? 99, args.rivalZ ?? 0, 1.05, 0.02);
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
