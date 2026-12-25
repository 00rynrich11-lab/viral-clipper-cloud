// SET U — "Market Bath": small aqua-tiled bathroom for the two-shot shower gag.
// Open toward +Z (camera). Actor (Mom) stands at (0, 0, -1) facing +Z; keep that zone clear.
//
// COORDINATE MAP (world units):
//   tiled floor            y=0, x[-7,7], z[-6,6]
//   back wall              z=-6, height 11; side walls x=-7 and x=+7
//   shower pipe + head     pipe (0, y 1.2..9.6, -5.65), head (0, 9.0, -4.55) facing down/+Z
//   curtain rail           y=9.7, z=-4.2, x[-2.6,2.6]; curtain panels at x=-2.3 and x=+2.3
//   steam puffs            around (0, 3.5..7.5, -3.4)
//   mirror on side wall    (6.85, 5.8, -1.2), 2.6 x 4.2, facing -X     [crackedMirror]
//   shampoo ledge + bottle shelf (6.3, 3.6, 2.2), bottle (6.1, 4.05, 2.2)
import * as THREE from "three";
import { rng } from "../core/rng";
import { makeCanvas, noiseCanvas, toTexture } from "../tex/textures";

export type MarketBathParams = {
  crackedMirror?: boolean;
};

export const MARKET_BATH_DEFAULTS: Required<MarketBathParams> = {
  crackedMirror: false,
};

export const buildMarketBath = (scene: THREE.Scene, p: MarketBathParams, seed: number): void => {
  const r = rng(seed + 907);
  const mat = (color: string, roughness = 0.75, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o);
    return o;
  };
  const cyl = (rt: number, rb: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg = 12, parent: THREE.Object3D = scene) => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
    o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o);
    return o;
  };

  // ---- Aqua + white tile canvas texture (clean square tiles, white grout) ----
  const tileCanvas = (a: string, b: string, repeat: [number, number]) => {
    const S = 512, { canvas, ctx } = makeCanvas(S), rr = rng(seed + 17);
    ctx.fillStyle = "#f4f7f5"; ctx.fillRect(0, 0, S, S);
    const n = 6, cell = S / n;
    for (let iy = 0; iy < n; iy++)
      for (let ix = 0; ix < n; ix++) {
        const base = new THREE.Color((ix + iy) % 2 ? a : b);
        base.offsetHSL(0, 0, (rr() - 0.5) * 0.05);
        ctx.fillStyle = "#" + base.getHexString();
        ctx.fillRect(ix * cell + 3, iy * cell + 3, cell - 6, cell - 6);
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        ctx.fillRect(ix * cell + 4, iy * cell + 4, cell - 8, 5);
      }
    const g = noiseCanvas({ size: S, seed: seed + 31, dark: "#7aa2a0", light: "#ffffff", baseCells: 24, octaves: 3, contrast: 0.5, grain: 0.15 });
    ctx.globalAlpha = 0.08; ctx.drawImage(g, 0, 0); ctx.globalAlpha = 1;
    return toTexture(canvas, repeat);
  };
  const floorTex = tileCanvas("#9fdcd8", "#eefaf8", [4, 3]);
  const wallTex = tileCanvas("#74c9c6", "#f3fbfa", [4, 3]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 12), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.35 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.3 });
  box(14, 11, 0.4, wallMat, 0, 5.5, -6.2);
  box(0.4, 11, 12, wallMat, -7.2, 5.5, 0);
  box(0.4, 11, 12, wallMat, 7.2, 5.5, 0);
  // white tile dado trim and ceiling
  const white = mat("#f7fbf9", 0.45), chrome = mat("#dce6ea", 0.18, 0.85);
  box(14.2, 0.35, 0.55, white, 0, 3.0, -5.95);
  box(0.55, 0.35, 12.2, white, -6.95, 3.0, 0);
  box(0.55, 0.35, 12.2, white, 6.95, 3.0, 0);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(14, 12), white);
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 11, 0); scene.add(ceil);
  box(14.4, 0.4, 12.4, white, 0, 11.2, 0);

  // ---- Shower pipe, head, mixer, curtain rail on -Z wall ----
  cyl(0.13, 0.13, 8.4, chrome, 0, 5.4, -5.65, 10);
  const elbow = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.13, 8, 14, Math.PI / 2), chrome);
  elbow.position.set(0, 9.6, -5.25); elbow.rotation.y = Math.PI / 2; elbow.castShadow = true; scene.add(elbow);
  cyl(0.13, 0.13, 0.7, chrome, 0, 9.4, -4.9, 10).rotation.x = Math.PI / 2;
  cyl(0.65, 0.9, 0.28, chrome, 0, 9.0, -4.55, 16); // shower head
  const face = cyl(0.62, 0.62, 0.06, mat("#e8f1f4", 0.3, 0.5), 0, 8.84, -4.55, 16);
  face.castShadow = false;
  for (let i = 0; i < 7; i++) cyl(0.035, 0.035, 0.05, chrome, (i - 3) * 0.14, 8.79, -4.55, 6);
  box(1.5, 0.35, 0.5, chrome, 0, 2.6, -5.7);
  cyl(0.18, 0.18, 0.45, chrome, -0.55, 2.95, -5.4, 10);
  cyl(0.18, 0.18, 0.45, chrome, 0.55, 2.95, -5.4, 10);
  // curtain rail + two parted curtain panels (framing the actor zone)
  cyl(0.09, 0.09, 5.4, chrome, 0, 9.7, -4.2, 10).rotation.z = Math.PI / 2;
  const curtain = new THREE.MeshStandardMaterial({ color: "#d9f5f3", roughness: 0.9, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    const panel = box(1.45, 6.6, 0.14, curtain, s * 1.95, 6.35, -4.15);
    panel.rotation.y = s * 0.12;
    for (let i = 0; i < 3; i++) box(0.12, 6.5, 0.06, white, s * 1.95 + (i - 1) * 0.42, 6.35, -4.05);
  }
  // drain
  cyl(0.32, 0.32, 0.04, chrome, 0, 0.02, -3.2, 14);

  // ---- Mirror on +X side wall, optionally slightly cracked ----
  const { canvas, ctx } = makeCanvas(512, 768);
  const mg = ctx.createLinearGradient(0, 0, 512, 768);
  mg.addColorStop(0, "#d5eef3"); mg.addColorStop(0.5, "#b6dbe6"); mg.addColorStop(1, "#eaf7f8");
  ctx.fillStyle = mg; ctx.fillRect(0, 0, 512, 768);
  ctx.fillStyle = "rgba(255,255,255,0.28)";
  ctx.beginPath(); ctx.moveTo(60, 0); ctx.lineTo(220, 0); ctx.lineTo(90, 768); ctx.lineTo(0, 768); ctx.closePath(); ctx.fill();
  if (p.crackedMirror ?? MARKET_BATH_DEFAULTS.crackedMirror) {
    ctx.strokeStyle = "rgba(45,72,82,0.85)"; ctx.lineWidth = 3;
    const cx = 335, cy = 290;
    const rays: [number, number][] = [[-170, -210], [-60, -270], [120, -190], [165, 40], [90, 220], [-70, 290], [-195, 120]];
    for (const [dx, dy] of rays) {
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + dx * 0.45, cy + dy * 0.45 + (r() - 0.5) * 28);
      ctx.lineTo(cx + dx, cy + dy); ctx.stroke();
    }
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      ctx.arc(cx, cy, 55 + k * 45, 0.3 + k * 0.4, 2.1 + k * 0.4);
      ctx.stroke();
    }
  }
  box(2.9, 4.5, 0.18, white, 6.88, 5.8, -1.2);
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 4.15), new THREE.MeshBasicMaterial({ map: toTexture(canvas) }));
  mirror.rotation.y = -Math.PI / 2; mirror.position.set(6.77, 5.8, -1.2); scene.add(mirror);

  // ---- Shampoo ledge + bottle ----
  box(0.9, 0.22, 1.8, white, 6.5, 3.6, 2.2);
  box(0.14, 0.32, 1.8, chrome, 6.12, 3.8, 2.2);
  cyl(0.26, 0.28, 0.92, mat("#f4a03c", 0.35), 6.25, 4.17, 2.2, 12);
  cyl(0.12, 0.14, 0.22, white, 6.25, 4.74, 2.2, 10);
  cyl(0.09, 0.09, 0.14, mat("#1c8a89", 0.4), 6.25, 4.9, 2.2, 10);
  cyl(0.2, 0.22, 0.68, mat("#63bdd7", 0.35), 6.25, 4.05, 2.75, 12);

  // ---- Visible running shower: water streams falling from the head + splash on the floor ----
  const water = new THREE.MeshStandardMaterial({ color: "#b9ecff", transparent: true, opacity: 0.5, roughness: 0.1, metalness: 0.05, depthWrite: false, emissive: "#3d9bc4", emissiveIntensity: 0.25 });
  const waterMist = new THREE.MeshBasicMaterial({ color: "#e9fbff", transparent: true, opacity: 0.3, depthWrite: false });
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2, rad = Math.pow(r(), 0.7) * 1.05;
    const sx = Math.cos(a) * rad, sz = -4.45 + Math.sin(a) * rad * 0.85 + 0.45;
    const len = 5.6 + r() * 2.4;
    const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.032 + r() * 0.02, 0.02, len, 5), water);
    stream.position.set(sx, 8.72 - len / 2, sz);
    stream.rotation.z = (r() - 0.5) * 0.06; stream.rotation.x = (r() - 0.5) * 0.06;
    scene.add(stream);
    // droplets lower down
    for (let k = 0; k < 2; k++) sphere(0.07 + r() * 0.05, waterMist, sx + (r() - 0.5) * 0.5, 1.2 + r() * 4.5, sz + (r() - 0.5) * 0.5);
  }
  // splash ring on the tiles under the spray
  const splash = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.09, 6, 22), waterMist);
  splash.rotation.x = Math.PI / 2; splash.position.set(0, 0.32, -3.55); scene.add(splash);
  const splash2 = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.07, 6, 18), waterMist);
  splash2.rotation.x = Math.PI / 2; splash2.position.set(0, 0.55, -3.55); scene.add(splash2);
  // ---- Soft steam puffs (semi-transparent spheres, static) ----
  const steamMat = new THREE.MeshBasicMaterial({ color: "#f4ffff", transparent: true, opacity: 0.3, depthWrite: false });
  for (let i = 0; i < 12; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.6 + r() * 0.7, 10, 8), steamMat);
    puff.position.set((r() - 0.5) * 3.2, 2.4 + r() * 5.6, -3.4 + (r() - 0.5) * 1.6);
    puff.scale.set(1.15, 0.8, 1.0); scene.add(puff);
  }
  // shower caddy shelf with soap bottles so the stall reads as a real shower at a glance
  box(1.5, 0.12, 0.55, white, -2.6, 5.0, -5.1);
  cyl(0.16, 0.18, 0.7, mat("#ef7a58", 0.4), -2.95, 5.42, -5.1, 10);
  cyl(0.12, 0.12, 0.2, white, -2.95, 5.85, -5.1, 8);
  cyl(0.15, 0.16, 0.55, mat("#5cbf7e", 0.4), -2.35, 5.34, -5.1, 10);
};
