// SET T — "Vista Market": bright sunny Mediterranean coastal hillside market square.
// Palette: warm cream stucco, sandy terracotta/limestone plaza tiles, orange terracotta roofs,
// orange+teal striped awnings, bunting, lemon trees, blue sea beyond the roofs. No grey medieval stone.
//
// COORDINATE MAP (world units, +Z = toward camera, y = 0 is the plaza floor):
//   plaza ground            y=0, x[-40,40], z[-40,30]
//   clock tower             centre (0, 0, -32); white tower, blue-rimmed dial at (0, 21.5, -28.14) facing +Z
//   Lee's Golden Guitars    facade plane z=-18, x[-16,-4]; gold lettering sign at (-10, 9.6, -17.78)
//   guitar window           (-11.5, 4.65, -17.88), size 6.4 x 5.6; gold guitar on stand at (-11.5, 2.0, -18.55)
//   shopkeeper counter      (-4.6, 0, -15.6), top y=3.4; register (-3.2, 3.95, -15.6)
//   card on counter         (-5.9, 3.42, -15.45)           [cardOnCounter]
//   11 gold coins           around (-5.7, 3.42, -15.9)     [coinsOnCounter]
//   groceries on counter    (-4.4, 3.4, -15.6)             [groceriesVisible]
//   Sugar & Crumb bakery    facade plane z=-18, x[4,16]; awning (10, 8.2, -16.4)
//   cake case / cake tower  (10, 0, -16.4)                 [cakeTray]
//   Appliance store         facade plane z=-20, x[14,26]; white fridge at (20, 0, -19.3) [fridgeAtDoor]
//   worn house door         (-22, 0, -6), door front plane z=-5.9; paper bag at (-22, 0, -5.1) [bagAtDoor]
//   frozen water splash     (6, 0, -10)                    [splash]
//   flower cart             (-17, 0, -9)
//   little food stall       (19, 0, -11)
//   lemon trees             (-28,-14), (-2,-23), (13,-11), (27,-12), (-14,5), (19,6)
//   sea + clouds backdrop   vertical plane z=-100; horizontal sea beyond z=-38 at y=-2
//   bunting strings         across square y=10.5..12.5, z=-8..-22
import * as THREE from "three";
import { rng } from "../core/rng";
import type { Vfx } from "../vfx";
import { makeCanvas, noiseCanvas, toTexture } from "../tex/textures";

export type NoonMarketParams = {
  clock?: "11:59" | "12:00" | "12:01";
  guitarInWindow?: boolean;
  cardOnCounter?: boolean;
  cakeTray?: boolean;
  fridgeAtDoor?: boolean;
  bagAtDoor?: boolean;
  registerOpen?: boolean;
  groceriesVisible?: boolean;
  coinsOnCounter?: boolean;
  splash?: boolean;
  pigeonSamosa?: boolean;
};

export const NOON_MARKET_DEFAULTS: Required<NoonMarketParams> = {
  clock: "11:59",
  guitarInWindow: true,
  cardOnCounter: false,
  cakeTray: true,
  fridgeAtDoor: true,
  bagAtDoor: false,
  registerOpen: false,
  groceriesVisible: false,
  coinsOnCounter: false,
  splash: false,
  pigeonSamosa: false,
};

const C = {
  stucco: "#f7e7c8", stuccoWarm: "#f2d9b2", stuccoShade: "#e6c9a0",
  trim: "#fff8ea", terracotta: "#c95b34", terracottaDark: "#a84425",
  teal: "#168a89", tealDark: "#0f6264", orange: "#f07c2c", coral: "#ef6b5b",
  gold: "#f4c430", wood: "#9c6538", woodDark: "#704526",
  stone: "#e8d0a5", stoneLine: "#caa97a", sea: "#2587c6", seaDeep: "#14629c",
  leaf: "#4e9c48", leafDark: "#327439", lemon: "#ffd92e",
};

export const buildNoonMarket = (scene: THREE.Scene, p: NoonMarketParams, seed: number): Vfx[] | void => {
  const r = rng(seed + 613);
  const mat = (color: string, roughness = 0.82, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const cream = mat(C.stucco), creamWarm = mat(C.stuccoWarm), trim = mat(C.trim, 0.7);
  const terracotta = mat(C.terracotta, 0.75), terraDark = mat(C.terracottaDark, 0.8);
  const teal = mat(C.teal, 0.65), tealDark = mat(C.tealDark, 0.7);
  const orange = mat(C.orange, 0.7), wood = mat(C.wood, 0.72), woodDark = mat(C.woodDark, 0.78);
  const goldMat = new THREE.MeshStandardMaterial({ color: C.gold, roughness: 0.2, metalness: 0.85, emissive: "#5c3d00", emissiveIntensity: 0.12 });
  const glass = new THREE.MeshStandardMaterial({ color: "#d6f3f7", transparent: true, opacity: 0.08, roughness: 0.08, metalness: 0.1, depthWrite: false });

  /** solid box helper: shadows on by default */
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o);
    return o;
  };
  const cyl = (rt: number, rb: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg = 10, parent: THREE.Object3D = scene) => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
    o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o);
    return o;
  };
  const sphere = (rad: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene) => {
    const o = new THREE.Mesh(new THREE.SphereGeometry(rad, 10, 8), m);
    o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o);
    return o;
  };

  // ---- Plaza floor: warm sandy limestone/terracotta tiles in a clean grid (no grey rubble) ----
  const tileCanvas = (() => {
    const S = 512, { canvas, ctx } = makeCanvas(S), rr = rng(seed + 7);
    ctx.fillStyle = C.stoneLine; ctx.fillRect(0, 0, S, S);
    const n = 4, cell = S / n;
    for (let iy = 0; iy < n; iy++)
      for (let ix = 0; ix < n; ix++) {
        const a = new THREE.Color("#ecd5ab"), b = new THREE.Color("#f6e2be");
        a.lerp(b, rr());
        ctx.fillStyle = "#" + a.getHexString();
        ctx.fillRect(ix * cell + 4, iy * cell + 4, cell - 8, cell - 8);
        ctx.strokeStyle = "rgba(255,250,235,0.35)"; ctx.lineWidth = 2;
        ctx.strokeRect(ix * cell + 7, iy * cell + 7, cell - 14, cell - 14);
      }
    const grain = noiseCanvas({ size: S, seed: seed + 11, dark: "#a08050", light: "#ffffff", baseCells: 24, octaves: 3, contrast: 0.7, grain: 0.25 });
    ctx.globalAlpha = 0.1; ctx.drawImage(grain, 0, 0); ctx.globalAlpha = 1;
    return canvas;
  })();
  const floorMat = new THREE.MeshStandardMaterial({ map: toTexture(tileCanvas, [14, 12]), roughness: 0.86 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(112, 96), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -5); floor.receiveShadow = true; scene.add(floor);
  // subtle warm border inlay around the central square
  box(62, 0.06, 0.45, terraDark, 0, 0.03, 6);
  box(62, 0.06, 0.45, terraDark, 0, 0.03, -24);
  box(0.45, 0.06, 30, terraDark, -31, 0.03, -9);
  box(0.45, 0.06, 30, terraDark, 31, 0.03, -9);

  // ---- Distant blue sea + pale clouds above rooftops ----
  const vista = makeCanvas(1024, 512), vg = vista.ctx;
  const skyGrad = vg.createLinearGradient(0, 0, 0, 512);
  skyGrad.addColorStop(0, "#7cc6ef"); skyGrad.addColorStop(0.55, "#b9e4fa"); skyGrad.addColorStop(1, "#e9f6fb");
  vg.fillStyle = skyGrad; vg.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 14; i++) {
    const cx = r() * 1024, cy = 40 + r() * 190, cw = 70 + r() * 130;
    vg.fillStyle = "rgba(255,255,255,0.86)";
    vg.beginPath(); vg.ellipse(cx, cy, cw, 14 + r() * 10, 0, 0, Math.PI * 2); vg.fill();
    vg.beginPath(); vg.ellipse(cx - cw * 0.35, cy + 6, cw * 0.55, 11, 0, 0, Math.PI * 2); vg.fill();
  }
  // blue sea strip sits high enough on the backdrop to be visible over the terracotta roofs
  const seaGrad = vg.createLinearGradient(0, 215, 0, 330);
  seaGrad.addColorStop(0, "#2d94d0"); seaGrad.addColorStop(1, C.seaDeep);
  vg.fillStyle = seaGrad; vg.fillRect(0, 215, 1024, 115);
  vg.fillStyle = "rgba(255,255,255,0.45)";
  for (let i = 0; i < 60; i++) vg.fillRect(r() * 1024, 222 + r() * 100, 10 + r() * 34, 2);
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(320, 110), new THREE.MeshBasicMaterial({ map: toTexture(vista.canvas), fog: false }));
  backdrop.position.set(0, 42, -100); scene.add(backdrop);
  const seaFloor = new THREE.Mesh(new THREE.PlaneGeometry(360, 170), mat(C.sea, 0.35));
  seaFloor.rotation.x = -Math.PI / 2; seaFloor.position.set(0, -2.2, -125); scene.add(seaFloor);

  // ---- Striped fabric awnings (orange / white and teal / orange) ----
  const stripeCanvas = (a: string, b: string) => {
    const { canvas, ctx } = makeCanvas(256, 256);
    for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? a : b; ctx.fillRect(i * 32, 0, 32, 256); }
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "rgba(255,255,255,0.12)"); g.addColorStop(1, "rgba(0,0,0,0.16)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    return toTexture(canvas);
  };
  const awningOrange = stripeCanvas(C.orange, "#fff7e6");
  const awningTeal = stripeCanvas(C.teal, C.orange);
  const awning = (x: number, y: number, z: number, w: number, d: number, tex: THREE.Texture, parent: THREE.Object3D = scene) => {
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, side: THREE.DoubleSide });
    const slope = new THREE.Mesh(new THREE.BoxGeometry(w, 0.18, d), m);
    slope.position.set(x, y, z + d / 2); slope.rotation.x = 0.32;
    slope.castShadow = true; slope.receiveShadow = true; parent.add(slope);
    const valance = new THREE.Mesh(new THREE.BoxGeometry(w, 0.75, 0.14), m);
    valance.position.set(x, y - d * 0.15 - 0.35, z + d); valance.castShadow = true; parent.add(valance);
  };

  // ---- Terracotta tiled roof helper ----
  const roof = (x: number, y: number, z: number, w: number, d: number, h = 3.2) => {
    const cap = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4), terracotta);
    cap.rotation.y = Math.PI / 4; cap.scale.set(w * 1.12, h, d * 1.12);
    cap.position.set(x, y + h / 2, z); cap.castShadow = true; cap.receiveShadow = true; scene.add(cap);
    box(w * 1.08, 0.45, d * 1.08, terraDark, x, y, z);
    // tile ribs on the front pitch
    for (let i = -3; i <= 3; i++) box(0.2, 0.22, d * 0.55, terraDark, x + (i / 3.5) * w * 0.48, y + h * 0.25, z + d * 0.24);
  };

  // ---- Arcade buildings lining the back and sides (cream stucco + arches + terracotta roofs) ----
  const arcade = (x: number, z: number, w: number, d: number, rotY = 0, bays = 3) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY; scene.add(g);
    box(w, 11.2, d, cream, 0, 5.6, -d / 2, g);
    box(w + 0.5, 0.6, d + 0.5, trim, 0, 11.3, -d / 2, g);
    const bw = w / bays;
    for (let i = 0; i < bays; i++) {
      const bx = -w / 2 + (i + 0.5) * bw;
      box(0.9, 7.0, 0.9, trim, bx - bw * 0.42, 3.5, 0.4, g);
      box(0.9, 7.0, 0.9, trim, bx + bw * 0.42, 3.5, 0.4, g);
      box(bw, 2.0, 0.9, creamWarm, bx, 9.6, 0.4, g);
      box(bw * 0.62, 3.0, 0.2, tealDark, bx, 4.6, 0.06, g); // shaded arcade interior
      awning(bx, 8.3, 0.35, bw * 0.88, 2.0, i % 2 ? awningOrange : awningTeal, g);
    }
    // local terracotta hip roof
    const cap = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4), terracotta);
    cap.rotation.y = Math.PI / 4; cap.scale.set(w * 1.08, 3.0, d * 1.08);
    cap.position.set(0, 12.8, -d / 2); cap.castShadow = true; cap.receiveShadow = true; g.add(cap);
  };
  arcade(-24, -27, 16, 8, 0, 2);
  arcade(24, -27, 16, 8, 0, 2);
  arcade(-33, 8, 34, 7, Math.PI / 2, 4);
  arcade(33, 8, 34, 7, -Math.PI / 2, 4);

  // ---- Tall white clock tower at (0, 0, -32), dial facing +Z ----
  const tower = new THREE.Group(); tower.position.set(0, 0, -32); scene.add(tower);
  box(7.6, 26, 7.6, trim, 0, 13, 0, tower);
  box(8.4, 0.9, 8.4, creamWarm, 0, 2.5, 0, tower);
  box(8.4, 0.8, 8.4, creamWarm, 0, 17.2, 0, tower);
  box(8.2, 1.0, 8.2, teal, 0, 25.6, 0, tower);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.65, 25, 0.65, creamWarm, sx * 3.65, 13, sz * 3.65, tower);
  // terracotta spire + gold finial
  const spire = new THREE.Mesh(new THREE.ConeGeometry(5.5, 7.2, 4), terracotta);
  spire.rotation.y = Math.PI / 4; spire.position.set(0, 29.6, 0); spire.castShadow = true; tower.add(spire);
  cyl(0.18, 0.18, 2.2, goldMat, 0, 34.2, 0, 8, tower);
  sphere(0.45, goldMat, 0, 35.3, 0, tower);
  // blue-rimmed white dial with legible black hands and numbers
  const dialCanvas = (time: NoonMarketParams["clock"]) => {
    const S = 512, { canvas, ctx } = makeCanvas(S), cx = S / 2, cy = S / 2, R = 236;
    ctx.fillStyle = "#15629b"; ctx.beginPath(); ctx.arc(cx, cy, R + 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fffdf6"; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#1b78bb"; ctx.lineWidth = 12; ctx.beginPath(); ctx.arc(cx, cy, R - 8, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "#111820"; ctx.strokeStyle = "#111820";
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
      const inner = i % 5 === 0 ? R - 38 : R - 22;
      ctx.lineWidth = i % 5 === 0 ? 7 : 2.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * (R - 14), cy + Math.sin(a) * (R - 14));
      ctx.stroke();
    }
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "bold 42px Arial, sans-serif";
    for (let n = 1; n <= 12; n++) {
      const a = (n / 12) * Math.PI * 2 - Math.PI / 2;
      ctx.fillText(String(n), cx + Math.cos(a) * (R - 72), cy + Math.sin(a) * (R - 72));
    }
    const minute = time === "12:01" ? 1 : time === "12:00" ? 0 : 59;
    const hour = time === "11:59" ? 11 + 59 / 60 : 12 + minute / 60;
    const hand = (frac: number, len: number, width: number) => {
      const a = frac * Math.PI * 2 - Math.PI / 2;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = "#10161d";
      ctx.beginPath(); ctx.moveTo(-width, 14); ctx.lineTo(width, 14); ctx.lineTo(width * 0.55, -len); ctx.lineTo(-width * 0.55, -len); ctx.closePath(); ctx.fill();
      ctx.restore();
    };
    hand((hour % 12) / 12, R * 0.56, 13);
    hand(minute / 60, R * 0.82, 9);
    ctx.fillStyle = "#10161d"; ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.fill();
    return canvas;
  };
  const dial = new THREE.Mesh(new THREE.CircleGeometry(3.45, 48), new THREE.MeshBasicMaterial({ map: toTexture(dialCanvas(p.clock ?? NOON_MARKET_DEFAULTS.clock)) }));
  dial.position.set(0, 21.5, 3.86); tower.add(dial);
  const dialRim = new THREE.Mesh(new THREE.TorusGeometry(3.55, 0.28, 8, 40), mat("#1b78bb", 0.45));
  dialRim.position.set(0, 21.5, 3.86); tower.add(dialRim);

  // ---- Sign canvas helper ----
  const sign = (text: string, w: number, h: number, bg: string, fg: string, x: number, y: number, z: number) => {
    const { canvas, ctx } = makeCanvas(1024, 192);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 1024, 192);
    ctx.strokeStyle = fg; ctx.lineWidth = 8; ctx.strokeRect(12, 12, 1000, 168);
    ctx.fillStyle = fg; ctx.font = "bold 74px Georgia, serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(text, 512, 100);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: toTexture(canvas) }));
    m.position.set(x, y, z); scene.add(m);
    box(w + 0.3, h + 0.3, 0.18, woodDark, x, y, z - 0.12);
  };

  // ---- Lee's Golden Guitars: facade z=-18, x[-16,-4] ----
  box(12, 12.4, 8, cream, -10, 6.2, -22);
  box(12.5, 0.6, 8.5, trim, -10, 12.4, -22);
  roof(-10, 12.7, -22, 12.4, 8.2, 3.6);
  sign("LEE'S GOLDEN GUITARS", 10.4, 1.9, "#0f6264", "#f7cf48", -10, 9.6, -17.78);
  // teal shopfront trim, shutters and large glass window
  box(12, 1.1, 0.5, teal, -10, 1.3, -17.85);
  box(12, 0.6, 0.5, teal, -10, 8.35, -17.85);
  for (const sx of [-15.1, -4.9]) box(0.55, 7.0, 0.6, teal, sx, 4.8, -17.8);
  for (const sx of [-15.8, -4.2]) {
    box(1.2, 6.2, 0.3, tealDark, sx, 4.8, -17.82);
    for (let i = 0; i < 7; i++) box(1.1, 0.12, 0.36, teal, sx, 2.2 + i * 0.82, -17.7);
  }
  box(6.6, 0.28, 1.0, wood, -11.5, 1.85, -17.55); // window sill
  const win = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 5.6), glass);
  win.position.set(-11.5, 4.65, -17.88); scene.add(win);
  box(0.16, 5.6, 0.2, tealDark, -11.5, 4.65, -17.8);
  // gold guitar on a stand in the window
  if (p.guitarInWindow ?? NOON_MARKET_DEFAULTS.guitarInWindow) {
    const gtr = new THREE.Group(); gtr.position.set(-11.5, 2.0, -17.32); scene.add(gtr);
    // stand: two splayed legs + back support + cradle
    for (const s of [-1, 1]) {
      const leg = box(0.14, 1.1, 0.14, mat("#2b2b30", 0.55), s * 0.55, 0.55, 0.05, gtr);
      leg.rotation.z = s * 0.28;
    }
    box(0.12, 1.3, 0.12, mat("#2b2b30", 0.55), 0, 0.65, -0.35, gtr);
    box(1.3, 0.16, 0.55, mat("#2b2b30", 0.55), 0, 0.22, 0.05, gtr);
    const bodyShape = new THREE.Shape();
    bodyShape.moveTo(0, -1.65);
    bodyShape.bezierCurveTo(0.95, -1.7, 1.35, -1.05, 1.2, -0.55);
    bodyShape.bezierCurveTo(1.05, -0.1, 0.68, -0.05, 0.68, 0.25);
    bodyShape.bezierCurveTo(0.68, 0.55, 1.02, 0.7, 0.92, 1.12);
    bodyShape.bezierCurveTo(0.8, 1.55, 0.3, 1.65, 0, 1.65);
    bodyShape.bezierCurveTo(-0.3, 1.65, -0.8, 1.55, -0.92, 1.12);
    bodyShape.bezierCurveTo(-1.02, 0.7, -0.68, 0.55, -0.68, 0.25);
    bodyShape.bezierCurveTo(-0.68, -0.05, -1.05, -0.1, -1.2, -0.55);
    bodyShape.bezierCurveTo(-1.35, -1.05, -0.95, -1.7, 0, -1.65);
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(bodyShape, { depth: 0.28, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 2, curveSegments: 8 }), goldMat);
    body.position.set(0, 2.75, 0); body.castShadow = true; body.receiveShadow = true; gtr.add(body);
    // soundhole + bridge
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.34, 20), mat("#2b1d0d", 0.9));
    hole.position.set(0, 3.45, 0.36); gtr.add(hole);
    const holeRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.05, 6, 20), mat("#b8861e", 0.3, 0.7));
    holeRing.position.set(0, 3.45, 0.37); gtr.add(holeRing);
    box(0.8, 0.16, 0.12, woodDark, 0, 2.25, 0.36, gtr);
    // long neck, frets, headstock + tuning pegs
    box(0.42, 3.7, 0.24, goldMat, 0, 5.75, 0.05, gtr);
    for (let i = 0; i < 8; i++) box(0.44, 0.04, 0.28, mat("#b8861e", 0.4, 0.6), 0, 4.35 + i * 0.38, 0.06, gtr);
    box(0.68, 0.95, 0.22, goldMat, 0, 8.0, 0.05, gtr);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) cyl(0.07, 0.07, 0.28, mat("#fff0b0", 0.25, 0.8), s * 0.44, 7.7 + i * 0.28, 0.05, 6, gtr);
    for (let i = -2; i <= 2; i++) box(0.025, 5.5, 0.025, mat("#fff4cf", 0.2, 0.9), i * 0.065, 4.95, 0.2, gtr);
    gtr.scale.setScalar(0.68);
    // warm display spotlight so the gold guitar reads as the hero prop through the window
    const gLamp = new THREE.SpotLight("#ffe6a8", 55, 16, 0.5, 0.6, 1.4);
    gLamp.position.set(-11.5, 9.2, -15.2); gLamp.target.position.set(-11.5, 4.2, -17.4);
    scene.add(gLamp); scene.add(gLamp.target);
  }

  // ---- Shopkeeper counter + register beside the guitar shop ----
  box(5.4, 3.2, 1.9, wood, -4.6, 1.6, -15.6);
  box(5.7, 0.28, 2.15, woodDark, -4.6, 3.25, -15.6);
  box(1.3, 1.1, 1.0, mat("#2f3d4a", 0.5, 0.35), -3.2, 3.95, -15.6);
  box(1.1, 0.25, 0.12, teal, -3.2, 4.45, -15.06);
  if (p.registerOpen ?? NOON_MARKET_DEFAULTS.registerOpen) {
    box(1.15, 0.28, 0.9, mat("#222c36", 0.5), -3.2, 3.55, -15.05);
    for (let i = 0; i < 4; i++) box(0.8, 0.03, 0.42, mat("#b9d9a8", 0.9), -3.2, 3.71 + i * 0.035, -15.02 - i * 0.05);
  }
  if (p.cardOnCounter ?? NOON_MARKET_DEFAULTS.cardOnCounter) {
    const { canvas, ctx } = makeCanvas(256, 192);
    ctx.fillStyle = "#fffdf4"; ctx.fillRect(0, 0, 256, 192);
    ctx.strokeStyle = "#d4b483"; ctx.lineWidth = 6; ctx.strokeRect(8, 8, 240, 176);
    ctx.strokeStyle = "#9c6538"; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(112, 78, 24, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(112, 54); ctx.lineTo(112, 152); ctx.stroke();
    ctx.fillStyle = "#e04d5a"; ctx.font = "bold 46px Arial"; ctx.fillText("♥", 172, 88);
    const card = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.98), new THREE.MeshBasicMaterial({ map: toTexture(canvas) }));
    card.position.set(-5.9, 3.42, -15.45); card.rotation.set(-Math.PI / 2 + 0.28, 0, 0.12); scene.add(card);
  }
  if (p.coinsOnCounter ?? NOON_MARKET_DEFAULTS.coinsOnCounter) {
    const spots: [number, number][] = [[-6.3, -16.0], [-6.0, -16.1], [-5.75, -15.9], [-6.15, -15.7], [-5.9, -15.65],
      [-5.0, -16.05], [-4.75, -15.9], [-5.05, -15.7], [-4.6, -16.0], [-6.45, -15.8], [-5.55, -16.1]];
    for (const [cx, cz] of spots) cyl(0.16, 0.16, 0.06, goldMat, cx, 3.42, cz, 12);
  }

  // ---- Grocery bag helper (paper bag with bread / milk / apples) ----
  const paperBag = (x: number, y: number, z: number, scale = 1) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.scale.setScalar(scale); scene.add(g);
    const paper = mat("#d7b17a", 0.92);
    box(1.15, 1.7, 0.85, paper, 0, 0.85, 0, g);
    box(1.2, 0.18, 0.9, mat("#c49a63", 0.92), 0, 1.72, 0, g);
    box(0.42, 1.05, 0.42, mat("#f7f6ef", 0.7), -0.26, 2.02, -0.05, g); // milk carton
    box(0.42, 0.16, 0.42, mat("#2f8cc9", 0.6), -0.26, 2.6, -0.05, g);
    const loaf = box(0.72, 0.45, 0.5, mat("#c98b47", 0.85), 0.22, 1.92, 0.02, g); loaf.rotation.z = -0.18;
    for (const [ax, az] of [[0.05, -0.16], [0.36, -0.14], [0.2, 0.15]]) sphere(0.19, mat("#d63b32", 0.5), ax, 1.86, az, g);
  };
  if (p.groceriesVisible ?? NOON_MARKET_DEFAULTS.groceriesVisible) paperBag(-4.4, 3.4, -15.6, 0.8);

  // ---- Sugar & Crumb bakery: facade z=-18, x[4,16] ----
  box(12, 11.8, 8, creamWarm, 10, 5.9, -22);
  box(12.4, 0.6, 8.4, trim, 10, 11.8, -22);
  roof(10, 12.0, -22, 12.2, 8.2, 3.4);
  sign("SUGAR & CRUMB", 9.4, 1.75, "#fff5e2", "#c95b34", 10, 9.4, -17.78);
  awning(10, 8.2, -17.7, 11.4, 2.6, awningOrange);
  box(8.4, 5.2, 0.2, tealDark, 10, 4.0, -17.9);
  // glass pastry case at (10, 0, -16.4)
  box(5.2, 2.6, 2.1, wood, 10, 1.3, -16.4);
  box(5.4, 0.22, 2.3, trim, 10, 2.68, -16.4);
  box(5.2, 1.9, 0.1, glass, 10, 3.65, -15.35);
  box(0.1, 1.9, 2.1, glass, 7.42, 3.65, -16.4);
  box(0.1, 1.9, 2.1, glass, 12.58, 3.65, -16.4);
  box(5.2, 0.16, 2.2, glass, 10, 4.6, -16.4);
  if (p.cakeTray ?? NOON_MARKET_DEFAULTS.cakeTray) {
    const white = mat("#fff9ee", 0.55), icing = mat("#f3a8b8", 0.5), cherry = mat("#d93a3a", 0.4);
    cyl(1.15, 1.2, 0.25, goldMat, 10, 2.9, -16.4, 16);
    cyl(1.05, 1.05, 0.8, white, 10, 3.42, -16.4, 16);
    cyl(0.73, 0.73, 0.7, icing, 10, 4.15, -16.4, 16);
    cyl(0.45, 0.45, 0.6, white, 10, 4.8, -16.4, 16);
    sphere(0.18, cherry, 10, 5.25, -16.4);
    for (const dx of [-1.7, 1.7]) { cyl(0.35, 0.35, 0.5, white, 10 + dx, 3.05, -16.4, 12); sphere(0.12, cherry, 10 + dx, 3.38, -16.4); }
  }

  // ---- Appliance store at x=20, z=-20; big white fridge in doorway ----
  box(12, 12, 8, cream, 20, 6, -24);
  box(12.4, 0.6, 8.4, trim, 20, 12, -24);
  roof(20, 12.3, -24, 12.2, 8.2, 3.2);
  sign("APPLIANCES", 8.6, 1.7, "#0f6264", "#fff5d6", 20, 9.5, -19.78);
  box(4.2, 8.2, 0.4, mat("#2c4148", 0.85), 20, 4.1, -19.9);
  if (p.fridgeAtDoor ?? NOON_MARKET_DEFAULTS.fridgeAtDoor) {
    const white = mat("#fbfbf8", 0.32), chrome = mat("#c9d2d8", 0.25, 0.75);
    box(3.3, 7.6, 2.5, white, 20, 3.8, -19.3);
    box(3.4, 0.2, 2.6, chrome, 20, 4.55, -19.3);
    for (const hy of [3.9, 5.8]) box(0.16, 1.0, 0.22, chrome, 21.3, hy, -17.98);
    box(3.0, 0.35, 2.2, chrome, 20, 0.18, -19.3);
  }

  // ---- Worn little house + door at (-22, 0, -6), facing +Z ----
  box(8.4, 9.4, 7.5, creamWarm, -22, 4.7, -9.75);
  box(9, 0.5, 8, trim, -22, 9.5, -9.75);
  roof(-22, 9.7, -9.75, 8.8, 7.8, 3.2);
  box(2.6, 5.6, 0.35, woodDark, -22, 2.8, -5.95);
  const wornDoor = box(2.15, 5.2, 0.22, mat("#3e7f8c", 0.88), -22, 2.6, -5.82);
  wornDoor.rotation.z = 0.015;
  box(1.6, 0.24, 1.1, mat(C.stoneLine, 0.9), -22, 0.12, -5.35);
  sphere(0.14, goldMat, -21.3, 2.6, -5.66);
  box(1.5, 1.5, 0.2, tealDark, -25.2, 4.6, -5.9); // small window
  box(1.2, 1.2, 0.12, glass, -25.2, 4.6, -5.78);
  if (p.bagAtDoor ?? NOON_MARKET_DEFAULTS.bagAtDoor) paperBag(-22, 0, -5.1);

  // ---- Lemon trees with bright yellow fruit ----
  const leafMat = mat(C.leaf, 0.85), leafDark = mat(C.leafDark, 0.9), lemonMat = mat(C.lemon, 0.45);
  const lemonTree = (x: number, z: number, s = 1) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s); scene.add(g);
    cyl(0.28, 0.42, 3.5, woodDark, 0, 1.75, 0, 7, g);
    for (const [fx, fy, fz, rad] of [[0, 4.4, 0, 1.7], [-1.1, 4.0, 0.3, 1.2], [1.1, 4.1, -0.2, 1.25], [0.2, 5.4, 0.4, 1.1]] as const)
      sphere(rad, r() > 0.5 ? leafMat : leafDark, fx, fy, fz, g);
    for (let i = 0; i < 8; i++) {
      const a = r() * Math.PI * 2, rad = 1.0 + r() * 0.9, ly = 3.5 + r() * 2.1;
      sphere(0.26, lemonMat, Math.cos(a) * rad, ly, Math.sin(a) * rad, g);
    }
    cyl(1.35, 1.15, 0.32, mat("#c9a87c", 0.9), 0, 0.16, 0, 10, g);
  };
  for (const [x, z, s] of [[-28, -14, 1.1], [-2, -23, 0.95], [13, -11, 1.0], [27, -12, 1.05], [-14, 5, 0.9], [19, 6, 0.95]] as const) lemonTree(x, z, s);

  // ---- Flower cart at (-17, 0, -9) ----
  box(3.6, 1.0, 2.0, wood, -17, 1.3, -9);
  box(3.9, 0.2, 2.3, woodDark, -17, 1.85, -9);
  for (const sx of [-1.5, 1.5]) for (const sz of [-0.8, 0.8]) cyl(0.12, 0.12, 2.6, woodDark, -17 + sx, 1.3, -9 + sz, 8);
  for (const sx of [-1.55, 1.55]) cyl(0.55, 0.55, 0.18, mat("#3b3b40", 0.7), -17 + sx, 0.55, -9, 12);
  for (const bx of [-1, 0, 1]) {
    cyl(0.36, 0.28, 0.8, mat("#b97b4c", 0.9), -17 + bx, 2.35, -9.35, 10);
    for (let i = 0; i < 4; i++) sphere(0.22, mat(["#f05a7e", "#ffcf3f", "#9b6ad0", "#ff8255"][i], 0.7), -17 + bx + (r() - 0.5) * 0.4, 2.85 + r() * 0.4, -9.35 + (r() - 0.5) * 0.4);
  }
  for (const px of [-1.6, 1.6]) cyl(0.1, 0.1, 3.2, woodDark, -17 + px, 3.4, -9.8, 8);
  awning(-17, 5.1, -10.0, 3.8, 1.7, awningTeal);

  // ---- Little food stall at (19, 0, -11) ----
  box(5.0, 1.3, 2.4, wood, 19, 0.65, -11);
  box(5.4, 0.25, 2.7, trim, 19, 1.4, -11);
  for (const px of [-2.3, 2.3]) for (const pz of [-1, 1]) cyl(0.12, 0.12, 4.6, woodDark, 19 + px, 2.3, -11 + pz, 8);
  awning(19, 4.8, -12.2, 5.4, 2.4, awningOrange);
  for (const dx of [-1.4, 0, 1.4]) cyl(0.45, 0.4, 0.5, mat("#d8c2a0", 0.85), 19 + dx, 1.78, -11, 12);
  for (const dx of [-1.4, 0, 1.4]) sphere(0.25, mat("#e08a3c", 0.7), 19 + dx, 2.15, -11);

  // ---- Bunting strings across the square ----
  const flagColors = [C.orange, C.teal, "#fff5df", C.coral, C.lemon];
  const bunting = (x0: number, z0: number, x1: number, z1: number, yHigh: number) => {
    const rope = mat("#8b6b4a", 0.9);
    const steps = 18;
    let prev: THREE.Vector3 | null = null;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, sag = Math.sin(t * Math.PI) * 1.4;
      const pt = new THREE.Vector3(x0 + (x1 - x0) * t, yHigh - sag, z0 + (z1 - z0) * t);
      if (prev) {
        const mid = prev.clone().add(pt).multiplyScalar(0.5), diff = pt.clone().sub(prev);
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, diff.length(), 5), rope);
        seg.position.copy(mid); seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize()); scene.add(seg);
      }
      if (i > 0 && i < steps) {
        const f = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.85, 3), mat(flagColors[i % flagColors.length], 0.85));
        f.position.set(pt.x, pt.y - 0.45, pt.z); f.rotation.x = Math.PI; f.castShadow = true; scene.add(f);
      }
      prev = pt;
    }
  };
  bunting(-30, -14, 30, -14, 12.4);
  bunting(-28, -4, 28, -4, 12.0);
  bunting(-20, -22, 20, -22, 13.2);

  // ---- Pigeon samosa gag: a little side table at (5, 0, -10.5) with a big samosa and a pigeon swooping off with it ----
  let fxOut: Vfx[] = [];
  if (p.pigeonSamosa ?? NOON_MARKET_DEFAULTS.pigeonSamosa) {
    // table + plate
    box(2.3, 0.22, 1.5, wood, 5, 2.35, -10.5);
    for (const sx of [-0.9, 0.9]) for (const sz of [-0.55, 0.55]) cyl(0.1, 0.1, 2.3, woodDark, 5 + sx, 1.15, -10.5 + sz, 8);
    cyl(0.72, 0.6, 0.1, mat("#fffaf0", 0.35), 5, 2.5, -10.5, 20);
    // big samosa held in the pigeon's beak (golden fried triangle with crimped edge)
    const samosaM = mat("#e2a13a", 0.55), samosaDark = mat("#c17d22", 0.6);
    const samosa = new THREE.Group(); samosa.position.set(4.55, 3.35, -10.35); samosa.rotation.set(0.2, 0.5, -0.35); samosa.scale.setScalar(1.15); scene.add(samosa);
    const py = new THREE.Mesh(new THREE.ConeGeometry(0.72, 1.0, 4), samosaM);
    py.castShadow = true; samosa.add(py);
    const crimp = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.09, 6, 4), samosaDark);
    crimp.rotation.x = Math.PI / 2; crimp.rotation.z = Math.PI / 4; crimp.position.y = -0.44; samosa.add(crimp);
    for (const [sx, sz] of [[-0.4, 0.1], [0.3, -0.25], [0.1, 0.35]] as const) sphere(0.06, samosaDark, sx, 0.42, sz, samosa);
    // pigeon (grey body, darker head, orange beak, flapping wings) at (5.55, 3.55, -10.4)
    const pig = new THREE.Group(); pig.position.set(5.55, 3.55, -10.45); scene.add(pig);
    const grey = mat("#8b96a3", 0.75), greyDark = mat("#5e6975", 0.75), beak = mat("#f2993a", 0.5), eye = mat("#15181d", 0.3);
    const body = sphere(0.62, grey, 0, 0, 0, pig); body.scale.set(1.25, 0.9, 0.95);
    const chest = sphere(0.46, greyDark, -0.42, -0.08, 0.22, pig); chest.scale.set(0.9, 1.1, 0.9);
    const head = sphere(0.36, greyDark, -0.85, 0.36, 0.12, pig);
    const beakM = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 5), beak);
    beakM.rotation.z = Math.PI / 2; beakM.position.set(-1.35, 0.34, 0.12); pig.add(beakM);
    sphere(0.07, eye, -0.98, 0.46, 0.4, pig);
    const tailM = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.9, 4), greyDark);
    tailM.rotation.z = -Math.PI / 2 - 0.35; tailM.position.set(0.8, 0.1, 0); pig.add(tailM);
    for (const s of [-1, 1]) { cyl(0.05, 0.05, 0.5, beak, -0.15, -0.62, s * 0.2, 5, pig); }
    const wingL = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.14, 1.15), grey); wingL.position.set(0.05, 0.42, 0.72); pig.add(wingL);
    const wingR = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.14, 1.15), greyDark); wingR.position.set(0.05, 0.42, -0.72); pig.add(wingR);
    pig.traverse((o) => { o.castShadow = true; });
    fxOut = [{
      object: pig,
      update: (f: number) => {
        const t = f / 30;
        pig.position.y = 3.55 + Math.sin(t * 7) * 0.12;
        wingL.rotation.x = -0.45 + Math.sin(t * 16) * 0.55;
        wingR.rotation.x = 0.45 - Math.sin(t * 16) * 0.55;
        samosa.position.y = 3.35 + Math.sin(t * 7 + 0.8) * 0.1;
        samosa.rotation.z = -0.35 + Math.sin(t * 5) * 0.1;
      },
    }];
  }

  // ---- Frozen water splash near (6, 0, -10) ----
  if (p.splash ?? NOON_MARKET_DEFAULTS.splash) {
    const water = new THREE.MeshStandardMaterial({ color: "#7fd4f5", transparent: true, opacity: 0.72, roughness: 0.12, metalness: 0.1 });
    const foam = new THREE.MeshStandardMaterial({ color: "#f4fdff", transparent: true, opacity: 0.85, roughness: 0.4 });
    const pool = new THREE.Mesh(new THREE.CircleGeometry(1.7, 24), water);
    pool.rotation.x = -Math.PI / 2; pool.position.set(6, 0.04, -10); scene.add(pool);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.16, 6, 24), foam);
    ring.rotation.x = Math.PI / 2; ring.position.set(6, 0.12, -10); scene.add(ring);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, rad = 0.9 + r() * 0.7;
      const jet = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.2 + r() * 1.4, 6), water);
      jet.position.set(6 + Math.cos(a) * rad, 0.8 + r() * 0.6, -10 + Math.sin(a) * rad);
      jet.rotation.z = -Math.cos(a) * 0.45; jet.rotation.x = Math.sin(a) * 0.45;
      jet.castShadow = true; scene.add(jet);
      sphere(0.12 + r() * 0.12, foam, 6 + Math.cos(a) * (rad + 0.45), 1.7 + r() * 1.1, -10 + Math.sin(a) * (rad + 0.45));
    }
  }

  if (fxOut.length) return fxOut;
};
