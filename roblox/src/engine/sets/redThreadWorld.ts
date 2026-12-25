// SET — "Red Thread" story world: three variants of one street (crimson | festival | neon), fully 3D.
// Layout (world units, +Z toward camera, y=0 is the street):
//   street floor           y=0, x[-60,60], z[-60,40]
//   PAWN shop              front plane z=-11, centred x=-6.0, w=7.2 h=10; sign "PAWN" at (-6, 8.3, -10.86)
//   BAKERY                 front plane z=-11, centred x=+6.0, w=7.2 h=9.5; sign "BAKERY" at (6, 8.0, -10.86)
//   CHAPEL                 centre back x=0.4, z=-22, tower up to 19.5 + spire to 26
//   HOTEL vertical sign    x=6.9, z=-9, y 12.2..21.5 (letters stacked)
//   hero                   (-2.15, 0, 3.3)  facing +Z
//   roxy                   (+2.15, 0, 3.3)  facing +Z
//   red thread             glowing tube from hero chest (-2.15, 3.05, 3.95) to roxy chest (2.15, 3.05, 3.95)
import * as THREE from "three";
import { makeCanvas, toTexture } from "../tex/textures";
import { groundRelief, rubbleMaterial } from "../tex/relief";

export type RedThreadVariant = "crimson" | "festival" | "neon";
export type RedThreadWorldParams = { variant?: RedThreadVariant };
export const RED_THREAD_WORLD_DEFAULTS: Required<RedThreadWorldParams> = { variant: "crimson" };

type Palette = {
  wall: string; wall2: string; trim: string; roof: string; roof2: string;
  groundDark: string; groundLight: string; mortar: string; groundRough: number;
  window: string; windowGain: number; signBg: string; signFg: string; glow: string;
};

const PALETTES: Record<RedThreadVariant, Palette> = {
  crimson: {
    wall: "#5a3356", wall2: "#3d2340", trim: "#24142a", roof: "#2a1330", roof2: "#3c1d42",
    groundDark: "#3a2a44", groundLight: "#6b5880", mortar: "#170f20", groundRough: 0.72,
    window: "#ffcf7a", windowGain: 1.25, signBg: "#1c0d24", signFg: "#ffd27a", glow: "#ffb45c",
  },
  festival: {
    wall: "#f0cf9a", wall2: "#e3b678", trim: "#8a4a28", roof: "#b64a2a", roof2: "#8f3620",
    groundDark: "#b47a44", groundLight: "#f2c784", mortar: "#7a4a26", groundRough: 0.85,
    window: "#ffd9a0", windowGain: 0.9, signBg: "#7a3418", signFg: "#fff1d6", glow: "#ffb45c",
  },
  neon: {
    wall: "#1a1f3d", wall2: "#11152c", trim: "#2b3260", roof: "#0d1026", roof2: "#161b3a",
    groundDark: "#161b33", groundLight: "#3a4672", mortar: "#070913", groundRough: 0.24,
    window: "#ffb347", windowGain: 1.3, signBg: "#0d0f24", signFg: "#22e0ff", glow: "#ff2d8a",
  },
};

export const buildRedThreadWorld = (scene: THREE.Scene, p: RedThreadWorldParams): void => {
  const variant = p.variant ?? "crimson";
  const C = PALETTES[variant];
  const std = (color: string, roughness = 0.85, metalness = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const glowMat = (color: string, gain = 1.7, fog = true) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(gain) });
    m.fog = fog; m.toneMapped = false;
    return m;
  };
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
  const sphere = (r: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene) => {
    const o = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), m);
    o.position.set(x, y, z); parent.add(o);
    return o;
  };

  // ---------- ground: cobble / plaza / wet asphalt ----------
  const groundMat = variant === "neon"
    ? new THREE.MeshStandardMaterial({ color: "#1a2140", roughness: C.groundRough, metalness: 0.35 })
    : rubbleMaterial({ seed: variant === "crimson" ? 41 : 53, cells: 14, aspect: 1.25, joint: 0.13, light: C.groundLight, dark: C.groundDark, mortar: C.mortar, roughness: C.groundRough, cavity: 0.5, repeat: [14, 14] });
  let ground: THREE.Mesh;
  if (variant === "neon") {
    const c = document.createElement("canvas"); c.width = c.height = 512;
    const g = c.getContext("2d")!;
    g.fillStyle = "#151b34"; g.fillRect(0, 0, 512, 512);
    let gs = 20261225;
    const grnd = () => { gs = (gs * 1664525 + 1013904223) >>> 0; return gs / 4294967296; };
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(${120 + grnd() * 60},${140 + grnd() * 60},${190 + grnd() * 50},${0.05 + grnd() * 0.1})`; g.fillRect(grnd() * 512, grnd() * 512, 2, 2); }
    const t = toTexture(c, [12, 12]);
    ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ map: t, roughness: C.groundRough, metalness: 0.4, color: "#2a355c" }));
  } else {
    const c = document.createElement("canvas"); c.width = c.height = 512;
    const g = c.getContext("2d")!;
    g.fillStyle = C.groundDark; g.fillRect(0, 0, 512, 512);
    let gs = 20261226;
    const grnd = () => { gs = (gs * 1664525 + 1013904223) >>> 0; return gs / 4294967296; };
    for (let i = 0; i < 300; i++) { g.fillStyle = i % 2 ? C.groundLight : C.groundDark; g.globalAlpha = 0.25; g.beginPath(); g.ellipse(grnd() * 512, grnd() * 512, 8 + grnd() * 18, 5 + grnd() * 10, grnd() * 3, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1;
    ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), groundRelief(c, 23, { repeat: [14, 14], strength: 1.8, roughness: C.groundRough, cells: 48 }));
  }
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  // ---------- materials ----------
  const wallMat = std(C.wall, 0.9), wall2Mat = std(C.wall2, 0.9), trimMat = std(C.trim, 0.8);
  const roofMat = std(C.roof, 0.85), roof2Mat = std(C.roof2, 0.85);
  const lit = glowMat(C.window, C.windowGain, false);
  const darkWinMat = std("#120b18", 0.4);

  // ---------- sign helper ----------
  const signPlane = (text: string, w: number, h: number, bg: string, fg: string, x: number, y: number, z: number, fontSize = 150, glowGain = 1.15, border?: string) => {
    const W = 640, H = Math.round((W * h) / w), { canvas, ctx } = makeCanvas(W, H);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    if (border) { ctx.strokeStyle = border; ctx.lineWidth = 14; ctx.strokeRect(14, 14, W - 28, H - 28); }
    ctx.font = `900 ${fontSize}px Arial Black, Arial, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.shadowColor = fg; ctx.shadowBlur = 26;
    ctx.fillStyle = fg; ctx.fillText(text, W / 2, H / 2 + 6);
    ctx.fillText(text, W / 2, H / 2 + 6);
    const m = new THREE.MeshBasicMaterial({ map: toTexture(canvas), color: new THREE.Color("#ffffff").multiplyScalar(glowGain) });
    m.toneMapped = false;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    mesh.position.set(x, y, z); scene.add(mesh);
    return mesh;
  };

  // vertical HOTEL sign: canvas with stacked letters
  const hotelSign = (x: number, z: number, y0: number, y1: number, fg: string, bg: string) => {
    const W = 256, H = 1024, { canvas, ctx } = makeCanvas(W, H);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = fg; ctx.lineWidth = 10; ctx.strokeRect(10, 10, W - 20, H - 20);
    const letters = ["H", "O", "T", "E", "L"];
    letters.forEach((ch, i) => {
      ctx.font = "900 150px Arial Black, Arial, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.shadowColor = fg; ctx.shadowBlur = 30;
      ctx.fillStyle = fg; ctx.fillText(ch, W / 2, 110 + i * 200);
      ctx.fillText(ch, W / 2, 110 + i * 200);
    });
    const m = new THREE.MeshBasicMaterial({ map: toTexture(canvas), color: new THREE.Color("#ffffff").multiplyScalar(1.75), side: THREE.DoubleSide });
    m.toneMapped = false;
    const h = y1 - y0, w = h * (W / H);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    mesh.position.set(x, (y0 + y1) / 2, z); scene.add(mesh);
    // dark frame + support pole
    box(w + 0.5, 0.35, 0.35, trimMat, x, y1 + 0.2, z - 0.12);
    box(w + 0.5, 0.35, 0.35, trimMat, x, y0 - 0.2, z - 0.12);
    box(0.28, 0.28, 0.28, trimMat, x, y0 - 1.6, z - 0.12);
    return mesh;
  };

  // ---------- buildings ----------
  const pyramid = (x: number, y: number, z: number, w: number, d: number, h: number, m: THREE.Material, parent: THREE.Object3D = scene) => {
    const cap = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4), m);
    cap.rotation.y = Math.PI / 4; cap.scale.set(w * 1.12, h, d * 1.12);
    cap.position.set(x, y + h / 2, z); cap.castShadow = true; cap.receiveShadow = true; parent.add(cap);
    return cap;
  };

  const windowsOn = (x: number, zFront: number, w: number, h: number, rows: number, cols: number, yStart: number, m: THREE.Material) => {
    const ww = Math.min(1.3, (w * 0.8) / cols * 0.55), wh = Math.min(1.9, (h * 0.6) / rows * 0.55);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const o = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh), m);
        o.position.set(x + ((c + 0.5) / cols - 0.5) * w * 0.78, yStart + r * (h * 0.55 / Math.max(1, rows - 1 || 1)) * 0.7, zFront + 0.06);
        scene.add(o);
      }
  };

  // striped awning
  const stripeMat = (a: string, b: string) => {
    const { canvas, ctx } = makeCanvas(128, 128);
    for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? a : b; ctx.fillRect(i * 16, 0, 16, 128); }
    const m = new THREE.MeshStandardMaterial({ map: toTexture(canvas), roughness: 0.9, side: THREE.DoubleSide });
    return m;
  };
  const awning = (x: number, y: number, zFront: number, w: number, depth: number, m: THREE.Material) => {
    const slope = box(w, 0.16, depth, m, x, y, zFront + depth * 0.42);
    slope.rotation.x = 0.42;
    box(w, 0.6, 0.12, m, x, y - depth * 0.2 - 0.25, zFront + depth * 0.84);
  };

  // PAWN shop (left)
  {
    const x = -6.0, zF = -11, w = 7.4, d = 6.2, h = 10.2;
    box(w, h, d, wallMat, x, h / 2, zF - d / 2);
    box(w + 0.5, 0.55, d + 0.5, trimMat, x, h + 0.15, zF - d / 2);
    // corner pilasters + plinth
    box(0.55, h, 0.55, trimMat, x - w / 2 + 0.1, h / 2, zF + 0.05);
    box(0.55, h, 0.55, trimMat, x + w / 2 - 0.1, h / 2, zF + 0.05);
    box(w + 0.3, 0.7, 0.5, trimMat, x, 0.35, zF + 0.05);
    // upper windows (two rows)
    windowsOn(x, zF, w, h, 2, 3, 6.4, variant === "crimson" ? lit : variant === "neon" ? glowMat("#ffb347", 1.2, false) : lit);
    // shopfront window (warm)
    const shopWin = signPlane(" ", 4.2, 2.9, variant === "neon" ? "#0b0f22" : "#3a2418", C.window, x - 0.4, 4.25, zF + 0.08, 20, variant === "crimson" ? 1.0 : 0.75);
    if (variant === "neon") { shopWin.material = new THREE.MeshBasicMaterial({ color: "#1d2a55" }); }
    // door
    box(1.5, 3.4, 0.16, trimMat, x + 2.3, 1.7, zF + 0.1);
    box(1.2, 3.05, 0.14, std("#2a1520", 0.5), x + 2.3, 1.6, zF + 0.18);
    sphere(0.1, glowMat(C.glow, 1.8), x + 2.75, 1.7, zF + 0.26);
    // awning
    if (variant === "festival") awning(x, 6.3, zF + 0.1, w * 0.86, 1.8, stripeMat("#e07b2e", "#fff3dc"));
    else if (variant === "neon") { box(w * 0.86, 0.22, 1.1, glowMat("#ff2d8a", 1.7), x, 6.3, zF + 0.55); }
    else awning(x, 6.2, zF + 0.1, w * 0.86, 1.7, stripeMat("#7a2a44", "#2a1628"));
    // sign
    signPlane("PAWN", 4.6, 1.55, C.signBg, variant === "neon" ? "#22e0ff" : C.signFg, x, 7.75, zF + 0.12, 190, variant === "neon" ? 1.8 : 1.25, variant === "neon" ? "#ff2d8a" : undefined);
    // roof
    if (variant === "neon") box(w + 0.2, 0.9, d + 0.2, trimMat, x, h + 0.75, zF - d / 2);
    else pyramid(x, h + 0.4, zF - d / 2, w, d, 2.8, roofMat);
    // glowing red spool of thread on the roof (the Red Thread motif)
    const spG = new THREE.Group(); spG.position.set(x - 2.55, variant === "neon" ? h + 2.3 : h + 3.9, zF - d / 2 + 0.4); scene.add(spG);
    cyl(0.16, 0.16, 2.6, trimMat, 0, 1.0, 0, 8, spG);
    const spoolRed = glowMat("#ff2d44", 2.1);
    const flange = 1.05, flangeH = 0.16;
    const mkFlange = (yy: number) => {
      const f = new THREE.Mesh(new THREE.CylinderGeometry(flange, flange, flangeH, 24), spoolRed);
      f.position.set(0, yy, 0); f.castShadow = true; spG.add(f);
    };
    mkFlange(1.82); mkFlange(2.72);
    const wind = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.72, 24), glowMat("#ff2d44", 1.25));
    wind.position.set(0, 2.27, 0); spG.add(wind);
    for (let k = 0; k < 5; k++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.06, 8, 24), spoolRed);
      ring.rotation.x = Math.PI / 2; ring.position.set(0, 1.96 + k * 0.15, 0); spG.add(ring);
    }
  }

  // BAKERY (right)
  {
    const x = 6.0, zF = -11, w = 7.4, d = 6.2, h = 9.6;
    box(w, h, d, variant === "neon" ? wall2Mat : wallMat, x, h / 2, zF - d / 2);
    box(w + 0.5, 0.55, d + 0.5, trimMat, x, h + 0.15, zF - d / 2);
    box(0.55, h, 0.55, trimMat, x - w / 2 + 0.1, h / 2, zF + 0.05);
    box(0.55, h, 0.55, trimMat, x + w / 2 - 0.1, h / 2, zF + 0.05);
    box(w + 0.3, 0.7, 0.5, trimMat, x, 0.35, zF + 0.05);
    windowsOn(x, zF, w, h, 2, 3, 6.2, variant === "neon" ? glowMat("#ffb347", 1.2, false) : lit);
    // shop window warm
    if (variant !== "neon") signPlane(" ", 4.2, 2.7, "#3a2418", C.window, x - 0.3, 4.15, zF + 0.08, 20, 0.85);
    else { shopGlassNeon(x, zF, 4.2, 2.7); }
    function shopGlassNeon(xx: number, zz: number, ww: number, hh: number) { const gg = new THREE.Mesh(new THREE.PlaneGeometry(ww, hh), glowMat("#1a3b6e", 0.7, false)); gg.position.set(xx - 0.3, 4.15, zz + 0.08); scene.add(gg); }
    box(1.5, 3.4, 0.16, trimMat, x + 2.3, 1.7, zF + 0.1);
    box(1.2, 3.05, 0.14, std("#3a2030", 0.5), x + 2.3, 1.6, zF + 0.18);
    sphere(0.1, glowMat(C.glow, 1.8), x - 0.8, 1.7, zF + 0.26);
    // awning
    if (variant === "festival") awning(x, 6.1, zF + 0.1, w * 0.86, 1.8, stripeMat("#d96a2a", "#fff3dc"));
    else if (variant === "neon") box(w * 0.86, 0.22, 1.1, glowMat("#ffb347", 1.25), x, 6.1, zF + 0.55);
    else awning(x, 6.0, zF + 0.1, w * 0.86, 1.7, stripeMat("#c9862a", "#3a2018"));
    signPlane("BAKERY", 4.8, 1.45, variant === "festival" ? "#7a3418" : C.signBg, variant === "festival" ? "#fff1d6" : C.signFg, x, 7.5, zF + 0.12, 165, variant === "neon" ? 1.7 : 1.2, variant === "neon" ? "#ff2d8a" : undefined);
    if (variant === "neon") box(w + 0.2, 0.9, d + 0.2, trimMat, x, h + 0.75, zF - d / 2);
    else pyramid(x, h + 0.4, zF - d / 2, w, d, 2.7, roofMat);
    // bread loaf sign: little golden loaf on a bracket
    const loaf = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 8), glowMat("#e9a84a", 0.95));
    loaf.scale.set(1.5, 0.75, 0.9); loaf.position.set(x - 3.05, 6.2, zF + 0.75); scene.add(loaf);
  }

  // CHAPEL (centre, set back)
  {
    const x = 0.4, zF = -21.5, w = 5.8, d = 7, h = 12.5;
    box(w, h, d, variant === "festival" ? std("#f4dfb8", 0.9) : variant === "neon" ? wall2Mat : wallMat, x, h / 2, zF - d / 2);
    box(w + 0.4, 0.5, d + 0.4, trimMat, x, h + 0.1, zF - d / 2);
    if (variant === "festival") pyramid(x, h + 0.35, zF - d / 2, w, d, 3.2, roofMat);
    else pyramid(x, h + 0.35, zF - d / 2, w, d, 3.4, cropMatRoof());
    function cropMatRoof() { return variant === "neon" ? roof2Mat : roofMat; }
    // tower
    const tw = 2.7, th = 20.2;
    box(tw, th, tw, variant === "festival" ? std("#f8e6c4", 0.9) : variant === "neon" ? wall2Mat : wallMat, x, th / 2, zF + 0.4);
    box(tw + 0.4, 0.5, tw + 0.4, trimMat, x, th, zF + 0.4);
    box(tw + 0.3, 0.4, tw + 0.3, trimMat, x, th * 0.72, zF + 0.4);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(tw * 0.78, 6.2, 4), variant === "neon" ? roof2Mat : roofMat);
    spire.rotation.y = Math.PI / 4; spire.position.set(x, th + 3.3, zF + 0.4); spire.castShadow = true; scene.add(spire);
    // cross
    box(0.16, 1.6, 0.16, glowMat(variant === "neon" ? "#22e0ff" : "#ffd27a", 1.5), x, th + 7.0, zF + 0.4);
    box(0.9, 0.16, 0.16, glowMat(variant === "neon" ? "#22e0ff" : "#ffd27a", 1.5), x, th + 7.2, zF + 0.4);
    // arched window on tower face
    const A = 256, B = 384, { canvas, ctx } = makeCanvas(A, B);
    ctx.clearRect(0, 0, A, B);
    ctx.fillStyle = variant === "neon" ? "#2a63c9" : "#ffd27a";
    ctx.beginPath(); ctx.moveTo(28, B - 20); ctx.lineTo(28, 120); ctx.arc(A / 2, 120, A / 2 - 28, Math.PI, 0); ctx.lineTo(A - 28, B - 20); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#20121c"; ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(A / 2, 20); ctx.lineTo(A / 2, B - 20); ctx.moveTo(28, 190); ctx.lineTo(A - 28, 190); ctx.stroke();
    const am = new THREE.MeshBasicMaterial({ map: toTexture(canvas), transparent: true, color: new THREE.Color("#ffffff").multiplyScalar(variant === "neon" ? 1.4 : 1.05) });
    am.toneMapped = false;
    const arch = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.25), am);
    arch.position.set(x, 16.0, zF + 0.4 + tw / 2 + 0.05); scene.add(arch);
    // rose window on main body
    const rose = new THREE.Mesh(new THREE.CircleGeometry(0.95, 24), glowMat(variant === "neon" ? "#22e0ff" : "#ffcf7a", variant === "neon" ? 1.2 : 0.9, false));
    rose.position.set(x, 9.2, zF + 0.06); rose.scale.y = 1; scene.add(rose);
    const roseRim = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.12, 8, 28), trimMat);
    roseRim.position.copy(rose.position); scene.add(roseRim);
    // chapel door
    box(1.7, 3.2, 0.2, trimMat, x, 1.6, zF + 0.08);
    box(1.35, 2.9, 0.16, std("#24131c", 0.55), x, 1.5, zF + 0.16);
  }

  // side buildings to close the street
  const sideHouse = (x: number, z: number, w: number, d: number, h: number, m: THREE.Material) => {
    box(w, h, d, m, x, h / 2, z - d / 2);
    box(w + 0.35, 0.75, d + 0.35, trimMat, x, h + 0.2, z - d / 2);
    if (variant === "neon") box(w + 0.1, 0.7, d + 0.1, trimMat, x, h + 0.85, z - d / 2);
    else pyramid(x, h + 0.5, z - d / 2, w, d, 2.6, roofMat);
    windowsOn(x, z, w, h, 3, Math.max(2, Math.round(w / 3.2)), 4.2, variant === "neon" ? glowMat("#22e0ff", 0.7, false) : lit);
  };
  sideHouse(-13.2, -9, 8.5, 7, 13.5, wall2Mat);
  sideHouse(13.2, -9, 8.5, 7, 12.8, wall2Mat);
  sideHouse(-11.8, -17.5, 9, 7, 10.5, variant === "neon" ? wallMat : wallMat);
  sideHouse(11.8, -17.5, 9, 7, 11.2, variant === "neon" ? wallMat : wallMat2());

  function wallMat2() { return wallMat; }

  // HOTEL sign
  if (variant === "neon") hotelSign(6.9, -8.5, 11.6, 21.2, "#22e0ff", "#0a0c20");
  else if (variant === "festival") hotelSign(6.9, -8.5, 11.6, 20.0, "#fff0d0", "#7a3418");
  else hotelSign(6.9, -8.5, 11.8, 20.6, "#ff3a4a", "#1a0b22");

  // ---------- variant dressing ----------
  if (variant === "crimson") {
    // moon
    const moon = new THREE.Mesh(new THREE.CircleGeometry(5.2, 40), new THREE.MeshBasicMaterial({ color: "#ffe9c4" }));
    moon.material.fog = false; moon.position.set(-15, 38, -80); scene.add(moon);
    const halo = new THREE.Mesh(new THREE.CircleGeometry(8.6, 40), new THREE.MeshBasicMaterial({ color: "#ffe9c4", transparent: true, opacity: 0.12 }));
    halo.material.fog = false; halo.position.set(-15, 38, -80.5); scene.add(halo);
    // string of lanterns across the street at z=-2.5, sagging
    const lanternCols = ["#ffb347", "#ffcf7a", "#ff8a3c", "#ffd98a"];
    const pts = [new THREE.Vector3(-11, 11.4, -2.2), new THREE.Vector3(-6, 8.9, -2.2), new THREE.Vector3(0, 7.8, -2.2), new THREE.Vector3(6, 8.9, -2.2), new THREE.Vector3(11, 11.4, -2.2)];
    const ropeCurve = new THREE.CatmullRomCurve3(pts);
    const rope = new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 40, 0.035, 6, false), std("#1e1018", 0.8));
    scene.add(rope);
    for (let i = 1; i < 10; i++) {
      const u = i / 10, pos = ropeCurve.getPoint(u), col = lanternCols[i % lanternCols.length];
      const L = new THREE.Group(); L.position.set(pos.x, pos.y - 0.55, pos.z); scene.add(L);
      cyl(0.42, 0.42, 0.86, glowMat(col, 2.0, false), 0, 0, 0, 12, L);
      cyl(0.22, 0.34, 0.22, std("#1e1018", 0.7), 0, 0.52, 0, 8, L);
      cyl(0.22, 0.2, 0.2, std("#1e1018", 0.7), 0, -0.52, 0, 8, L);
      cyl(0.03, 0.03, 0.34, std("#1e1018", 0.7), 0, 0.72, 0, 6, L);
      if (i === 1 || i === 4 || i === 7) {
        const pl = new THREE.PointLight(col, 22, 20, 1.6); pl.position.set(pos.x, pos.y - 0.7, pos.z + 1.2); scene.add(pl);
      }
    }
    // lamp posts either side of the pair (behind them)
    const lamp = (x: number, z: number) => {
      cyl(0.13, 0.17, 7.2, std("#170d18", 0.6), x, 3.6, z, 8);
      cyl(0.38, 0.3, 0.36, std("#170d18", 0.6), x, 7.3, z, 8);
      sphere(0.34, glowMat("#ffb347", 2.0, false), x, 7.65, z);
      const pl = new THREE.PointLight("#ffb060", 20, 16, 1.6); pl.position.set(x, 7.7, z + 0.6); scene.add(pl);
    };
    lamp(-5.0, -3.2); lamp(5.0, -3.2);
  }

  if (variant === "festival") {
    // low golden sun
    const sun = new THREE.Mesh(new THREE.CircleGeometry(7.5, 40), new THREE.MeshBasicMaterial({ color: "#fff0b8" })); sun.material.fog = false; sun.position.set(-14, 31, -82); scene.add(sun);
    const sunH = new THREE.Mesh(new THREE.CircleGeometry(13, 40), new THREE.MeshBasicMaterial({ color: "#ffc060", transparent: true, opacity: 0.22 })); sunH.material.fog = false; sunH.position.set(-14, 31, -82.5); scene.add(sunH);
    // bunting strings
    const buntCols = ["#e04a2a", "#f2b23a", "#2a9a8a", "#f6ead2", "#d9482b"];
    const flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute("position", new THREE.Float32BufferAttribute([-0.62, 0.42, 0, 0.62, 0.42, 0, 0, -0.62, 0], 3));
    flagGeo.computeVertexNormals();
    const strings = [
      [new THREE.Vector3(-11, 11.3, -2.4), new THREE.Vector3(0, 9.0, -2.4), new THREE.Vector3(11, 11.3, -2.4)],
      [new THREE.Vector3(-10, 9.6, 0.4), new THREE.Vector3(0, 7.7, 0.4), new THREE.Vector3(10, 9.6, 0.4)],
    ];
    strings.forEach((sp, si) => {
      const cr = new THREE.CatmullRomCurve3(sp);
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(cr, 40, 0.03, 6, false), std("#4a2a18", 0.8)));
      const n = 15;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n, pos = cr.getPoint(u), tang = cr.getTangent(u);
        const fm = new THREE.MeshStandardMaterial({ color: buntCols[(i + si * 2) % buntCols.length], roughness: 0.8, side: THREE.DoubleSide });
        const flag = new THREE.Mesh(flagGeo, fm);
        flag.position.set(pos.x, pos.y - 0.48, pos.z);
        flag.rotation.z = -Math.atan2(tang.y, tang.x);
        scene.add(flag);
      }
    });
    // striped market stalls left/right behind the pair
    const stall = (x: number, z: number) => {
      box(4.6, 0.35, 2.8, std("#8a5630", 0.85), x, 3.2, z);
      box(4.4, 3.0, 2.6, std("#b9824a", 0.9), x, 1.5, z);
      for (const sx of [-2.2, 2.2]) box(0.22, 6.2, 0.22, std("#6a3c20", 0.85), x + sx, 3.1, z + 1.2);
      const awnM = stripeMat(x < 0 ? "#e07b2e" : "#2a9a8a", "#fff3dc");
      const awn = box(5.2, 0.18, 3.4, awnM, x, 6.2, z + 0.9); awn.rotation.x = 0.3;
      // fruit / bread crates on the counter
      for (let k = 0; k < 4; k++) {
        box(0.75, 0.32, 0.75, std("#7a4a28", 0.9), x - 1.5 + k * 1.0, 3.55, z + 0.7);
        sphere(0.27, std(k % 2 ? "#e04a2a" : "#f0b03a", 0.7), x - 1.5 + k * 1.0, 3.82, z + 0.7);
      }
      // hanging warm bulb under awning
      sphere(0.24, glowMat("#ffe2a8", 2.0, false), x, 5.35, z + 1.4);
      const pl = new THREE.PointLight("#ffd69a", 18, 16, 1.6); pl.position.set(x, 5.3, z + 2.0); scene.add(pl);
    };
    stall(-8.6, -4.6); stall(8.6, -4.6);
    // flower boxes under pawn/bakery windows
    for (const x of [-8.6, -4.5, 4.2, 8.5]) {
      box(1.6, 0.42, 0.5, std("#8a4a28", 0.85), x, 5.2, -10.7);
      sphere(0.24, std("#e04a2a", 0.7), x - 0.4, 5.5, -10.7); sphere(0.24, std("#f2b23a", 0.7), x + 0.35, 5.5, -10.7);
    }
    // string lights on the far posts
    for (const x of [-5.4, 5.4]) {
      cyl(0.11, 0.14, 8.2, std("#4a2a18", 0.8), x, 4.1, -1.6, 8);
      sphere(0.28, glowMat("#ffe2a8", 1.8, false), x, 8.4, -1.6);
    }
  }

  if (variant === "neon") {
    // background glass towers (emissive window grid canvas), behind the main street
    const towerCanvas = (seed: number, tint: string) => {
      const W = 256, H = 512, { canvas, ctx } = makeCanvas(W, H);
      ctx.fillStyle = "#0a0e22"; ctx.fillRect(0, 0, W, H);
      // deterministic pseudo-random windows
      let s = seed;
      const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      for (let y = 10; y < H - 10; y += 22)
        for (let x = 10; x < W - 10; x += 20) {
          const v = rnd();
          if (v < 0.28) continue;
          ctx.fillStyle = v > 0.86 ? tint : v > 0.55 ? "#ffb347" : "#4a5a9a";
          ctx.globalAlpha = 0.35 + rnd() * 0.55;
          ctx.fillRect(x, y, 12, 14);
        }
      ctx.globalAlpha = 1;
      return toTexture(canvas);
    };
    const tower = (x: number, z: number, w: number, d: number, h: number, seed: number, tint: string) => {
      const m = new THREE.MeshBasicMaterial({ map: towerCanvas(seed, tint), fog: false });
      m.color = new THREE.Color("#ffffff").multiplyScalar(0.72);
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [m, m, std("#0a0e22"), m, m, m]);
      o.position.set(x, h / 2, z); scene.add(o);
      // antenna light
      sphere(0.3, glowMat("#ff2d8a", 2.2, false), x, h + 0.5, z);
      box(0.12, 2.2, 0.12, std("#0a0e22", 0.5), x, h + 0.9, z);
    };
    tower(-15, -46, 11, 10, 40, 7, "#22e0ff"); tower(-3, -54, 12, 10, 52, 11, "#ff2d8a");
    tower(10, -50, 13, 10, 44, 19, "#22e0ff"); tower(22, -42, 12, 10, 36, 23, "#ff2d8a");
    tower(-25, -34, 12, 10, 30, 29, "#ffb347");
    // giant billboard
    const BW = 1024, BH = 420, { canvas: bc, ctx: bg } = makeCanvas(BW, BH);
    const grad = bg.createLinearGradient(0, 0, BW, BH); grad.addColorStop(0, "#150b38"); grad.addColorStop(1, "#3a0d3c");
    bg.fillStyle = grad; bg.fillRect(0, 0, BW, BH);
    bg.strokeStyle = "#22e0ff"; bg.lineWidth = 14; bg.strokeRect(12, 12, BW - 24, BH - 24);
    bg.font = "900 190px Arial Black, Arial, sans-serif"; bg.textAlign = "center"; bg.textBaseline = "middle";
    bg.shadowColor = "#ff2d8a"; bg.shadowBlur = 40; bg.fillStyle = "#ff5aa8"; bg.fillText("HOTEL", BW / 2, 160); bg.fillText("HOTEL", BW / 2, 160);
    bg.shadowColor = "#22e0ff"; bg.fillStyle = "#7af0ff"; bg.font = "900 96px Arial Black, Arial, sans-serif"; bg.fillText("VACANCY", BW / 2, 330); bg.fillText("VACANCY", BW / 2, 330);
    const bm = new THREE.MeshBasicMaterial({ map: toTexture(bc), fog: false }); bm.color = new THREE.Color("#ffffff").multiplyScalar(1.5); bm.toneMapped = false;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 4.7), bm); board.position.set(1.0, 18.4, -17.5); scene.add(board);
    box(12.0, 5.1, 0.3, std("#0a0d20", 0.6), 1.0, 18.4, -17.7);
    for (const sx of [-4.2, 4.4]) box(0.3, 8, 0.3, std("#0a0d20", 0.6), 1.0 + sx, 12.5, -17.7);
    // neon piping along facades
    box(7.8, 0.16, 0.16, glowMat("#22e0ff", 1.9), -6.0, 4.0, -10.85);
    box(0.18, 6.0, 0.18, glowMat("#ff2d8a", 1.9), -2.25, 5.0, -10.85);
    box(0.18, 6.0, 0.18, glowMat("#22e0ff", 1.9), 2.25, 5.0, -10.85);
    box(7.8, 0.16, 0.16, glowMat("#ffb347", 1.9), 6.0, 4.0, -10.85);
    // wet-street reflection streaks
    const reflect = (x: number, z: number, w: number, len: number, color: string, op: number) => {
      const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false });
      m.fog = false;
      const r = new THREE.Mesh(new THREE.PlaneGeometry(w, len), m);
      r.rotation.x = -Math.PI / 2; r.position.set(x, 0.03, z); scene.add(r);
    };
    reflect(-6, -4.5, 1.4, 10, "#ffb347", 0.22); reflect(6, -4.5, 1.4, 10, "#ffb347", 0.2);
    reflect(-3.2, -3.5, 0.7, 12, "#22e0ff", 0.2); reflect(3.2, -3.5, 0.7, 12, "#ff2d8a", 0.2);
    reflect(0.8, -5.5, 3.2, 9, "#22e0ff", 0.12); reflect(6.9, -2.5, 1.2, 8, "#22e0ff", 0.16);
    // street neon strip lights
    for (const x of [-4.9, 4.9]) {
      cyl(0.12, 0.16, 6.4, std("#0a0d20", 0.5, 0.4), x, 3.2, -2.2, 8);
      box(0.34, 0.9, 0.34, glowMat(x < 0 ? "#22e0ff" : "#ff2d8a", 2.0), x, 6.6, -2.2);
      const pl = new THREE.PointLight(x < 0 ? "#22c8ff" : "#ff2d8a", 18, 16, 1.6); pl.position.set(x, 6.6, -1.2); scene.add(pl);
    }
  }

  // ---------- glowing red thread between the pair (hero chest -> Roxy chest) ----------
  const threadPts = [
    new THREE.Vector3(-2.15, 3.1, 3.95), new THREE.Vector3(-1.45, 2.78, 4.28), new THREE.Vector3(-0.6, 2.55, 4.45),
    new THREE.Vector3(0, 2.48, 4.5), new THREE.Vector3(0.6, 2.55, 4.45), new THREE.Vector3(1.45, 2.78, 4.28), new THREE.Vector3(2.15, 3.1, 3.95),
  ];
  const threadCurve = new THREE.CatmullRomCurve3(threadPts);
  const core = new THREE.Mesh(new THREE.TubeGeometry(threadCurve, 64, 0.075, 8, false), glowMat("#ff2438", 2.6, false));
  scene.add(core);
  const halo = new THREE.Mesh(new THREE.TubeGeometry(threadCurve, 64, 0.19, 8, false), new THREE.MeshBasicMaterial({ color: "#ff2438", transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.material.fog = false; scene.add(halo);
  // little glowing knot at each end where the thread meets the chest
  sphere(0.13, glowMat("#ff3040", 2.6, false), -2.15, 3.1, 3.96);
  sphere(0.13, glowMat("#ff3040", 2.6, false), 2.15, 3.1, 3.96);
};
