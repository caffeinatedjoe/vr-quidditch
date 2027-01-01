// scoreboard.ts — Faculty Box board: House Quaffle score and the
// Seeker race. Canvas redraws only when the displayed values change.

import * as THREE from '@iwsdk/core';
import type { Mesh } from '@iwsdk/core';

export type Scoreboard = {
  mesh: Mesh;
  update: (home: number, away: number, playerWins: number, rivalWins: number) => void;
};

export function buildScoreboard(): Scoreboard {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(14.5, 5.4),
    new THREE.MeshBasicMaterial({ map: texture, transparent: false, fog: true }),
  );
  mesh.name = 'Scoreboard';
  // North midfield Faculty Box faces the pitch (+Z).
  mesh.position.set(0, 20.5, -37.4);
  let last = '';
  function update(home: number, away: number, playerWins: number, rivalWins: number): void {
    const key = home + '|' + away + '|' + playerWins + '|' + rivalWins;
    if (key === last) return;
    last = key;
    ctx.fillStyle = '#12161c';
    ctx.fillRect(0, 0, 1024, 384);
    ctx.strokeStyle = '#d4a017';
    ctx.lineWidth = 16;
    ctx.strokeRect(10, 10, 1004, 364);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f0d48a';
    ctx.font = '700 42px system-ui, sans-serif';
    ctx.fillText('QUIDDITCH', 512, 68);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 92px system-ui, sans-serif';
    ctx.fillText(String(home), 280, 190);
    ctx.fillText(String(away), 744, 190);
    ctx.font = '600 36px system-ui, sans-serif';
    ctx.fillStyle = '#d4a017';
    ctx.fillText('GRYFFINDOR', 280, 236);
    ctx.fillStyle = '#8eb4e8';
    ctx.fillText('RAVENCLAW', 744, 236);
    ctx.fillStyle = '#c8d0d8';
    ctx.font = '600 34px system-ui, sans-serif';
    ctx.fillText('SEEKERS   YOU ' + playerWins + '    RIVAL ' + rivalWins, 512, 320);
    texture.needsUpdate = true;
  }
  update(0, 0, 0, 0);
  return { mesh, update };
}
