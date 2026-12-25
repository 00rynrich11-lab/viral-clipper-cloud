// Held props for actors ("prop" on an actor spec). Every prop is parented to Avatar.handAnchor("R"):
// the group origin sits in the palm, so the item travels with the arm pose. Ready-made shapes only,
// colours come from the cast palette; propColor overrides the main colour where it helps a beat.
import * as THREE from "three";

const std = (color: string, roughness = 0.65, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

const guitarBodyShape = () => {
  const s = new THREE.Shape();
  s.moveTo(0, -1.65);
  s.bezierCurveTo(0.95, -1.7, 1.35, -1.05, 1.2, -0.55);
  s.bezierCurveTo(1.05, -0.1, 0.68, -0.05, 0.68, 0.25);
  s.bezierCurveTo(0.68, 0.55, 1.02, 0.7, 0.92, 1.12);
  s.bezierCurveTo(0.8, 1.55, 0.3, 1.65, 0, 1.65);
  s.bezierCurveTo(-0.3, 1.65, -0.8, 1.55, -0.92, 1.12);
  s.bezierCurveTo(-1.02, 0.7, -0.68, 0.55, -0.68, 0.25);
  s.bezierCurveTo(-0.68, -0.05, -1.05, -0.1, -1.2, -0.55);
  s.bezierCurveTo(-1.35, -1.05, -0.95, -1.7, 0, -1.65);
  return s;
};

const cardTexture = () => {
  const c = document.createElement("canvas"); c.width = 384; c.height = 288;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fffdf4"; g.fillRect(0, 0, 384, 288);
  g.strokeStyle = "#d4b483"; g.lineWidth = 10; g.strokeRect(10, 10, 364, 268);
  // little gold guitar drawing
  g.save(); g.translate(150, 150); g.rotate(-0.2);
  g.fillStyle = "#f0b429"; g.strokeStyle = "#8a5a12"; g.lineWidth = 8;
  g.beginPath(); g.ellipse(0, 42, 42, 48, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  g.beginPath(); g.ellipse(0, -8, 30, 36, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = "#8a5a12"; g.beginPath(); g.arc(0, 16, 15, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#f0b429"; g.fillRect(-11, -100, 22, 76); g.strokeRect(-11, -100, 22, 76);
  g.fillStyle = "#8a5a12"; g.fillRect(-17, -116, 34, 20);
  g.restore();
  // red heart
  g.fillStyle = "#e04d5a";
  g.beginPath(); g.moveTo(300, 120); g.bezierCurveTo(300, 104, 276, 96, 276, 118); g.bezierCurveTo(276, 138, 300, 150, 300, 168); g.bezierCurveTo(300, 150, 324, 138, 324, 118); g.bezierCurveTo(324, 96, 300, 104, 300, 120); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
};

export const makeHeldProp = (kind: string, color?: string): THREE.Group => {
  const g = new THREE.Group();
  const add = (m: THREE.Mesh) => { m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
  if (kind === "goldguitar") {
    const gold = std(color ?? "#f4c430", 0.22, 0.85); gold.emissive = new THREE.Color("#6b4600"); gold.emissiveIntensity = 0.18;
    const wood = std("#704526", 0.75);
    // upright in the hand: cancel the forward arm pitch so the guitar stands vertical when carried
    g.rotation.set(1.32, 0, 0.18); g.position.set(0, 0.1, 0.38);
    const inner = new THREE.Group(); inner.scale.setScalar(0.27); g.add(inner);
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(guitarBodyShape(), { depth: 0.3, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 2, curveSegments: 8 }), gold);
    body.position.set(0, -0.4, -0.15); body.castShadow = true; inner.add(body);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.32, 18), std("#2b1d0d", 0.9)); hole.position.set(0, 0.42, 0.38); inner.add(hole);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 6, 18), std("#b8861e", 0.35, 0.6)); ring.position.set(0, 0.42, 0.39); inner.add(ring);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.16, 0.12), wood); bridge.position.set(0, -0.8, 0.36); inner.add(bridge);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.8, 0.24), gold); neck.position.set(0, 2.8, 0.05); inner.add(neck);
    for (let i = 0; i < 8; i++) { const fr = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.045, 0.28), std("#b8861e", 0.4, 0.6)); fr.position.set(0, 1.35 + i * 0.4, 0.06); inner.add(fr); }
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.95, 0.22), gold); head.position.set(0, 5.15, 0.05); inner.add(head);
    for (let i = -1; i <= 1; i++) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 6), std("#fff0b0", 0.25, 0.7)); p.position.set(Math.sign(i) * 0.42, 5.0 + i * 0.26, 0.05); p.rotation.z = Math.PI / 2; inner.add(p); }
    for (let i = -2; i <= 2; i++) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.03, 5.4, 0.03), std("#fff4cf", 0.2, 0.8)); st.position.set(i * 0.07, 2.05, 0.2); inner.add(st); }
    return g;
  }
  if (kind === "samosa") {
    const M = std(color ?? "#e2a13a", 0.55), D = std("#c17d22", 0.6);
    g.position.set(0, 0.15, 0.3); g.rotation.set(1.15, 0.4, 0.2); g.scale.setScalar(0.85);
    add(new THREE.Mesh(new THREE.ConeGeometry(0.72, 1.0, 4), M));
    const crimp = add(new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.09, 6, 4), D)); crimp.rotation.x = Math.PI / 2; crimp.rotation.z = Math.PI / 4; crimp.position.y = -0.45;
    return g;
  }
  if (kind === "cash") {
    g.position.set(0, 0.22, 0.28); g.rotation.set(-0.45, 0, 0);
    const greens = ["#3f9a5c", "#63b87a", "#2d7f49", "#8fce9c"];
    for (let i = 0; i < 6; i++) {
      const note = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.6, 0.045), std(greens[i % greens.length], 0.7));
      note.position.set((i - 2.5) * 0.05, (i - 2.5) * 0.03, i * 0.05); note.rotation.z = -0.42 + i * 0.17; add(note);
      const seal = new THREE.Mesh(new THREE.CircleGeometry(0.1, 12), std("#f3e3a2", 0.7));
      seal.position.set((i - 2.5) * 0.05 + Math.cos(-0.42 + i * 0.17 + Math.PI) * 0.34, (i - 2.5) * 0.03 + Math.sin(0.42 - i * 0.17) * 0.34, i * 0.05 + 0.03); add(seal);
    }
    const band = add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.68, 0.42), std("#f5f0df", 0.8))); band.position.set(-0.12, 0, 0.14);
    return g;
  }
  if (kind === "groceries") {
    g.position.set(0, -0.6, 0.3); g.scale.setScalar(0.62);
    const paper = std("#d7b17a", 0.9);
    add(new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.7, 0.85), paper)).position.y = 0.85;
    add(new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.18, 0.9), std("#c49a63", 0.9))).position.y = 1.72;
    add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.05, 0.42), std("#f7f6ef", 0.7))).position.set(-0.26, 2.02, -0.05);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.42), std("#2f8cc9", 0.6))).position.set(-0.26, 2.6, -0.05);
    const loaf = add(new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.45, 0.5), std("#c98b47", 0.85))); loaf.position.set(0.22, 1.92, 0.02); loaf.rotation.z = -0.18;
    for (const [ax, az] of [[0.05, -0.16], [0.36, -0.14], [0.2, 0.15]]) { const ap = add(new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), std("#d63b32", 0.5))); ap.position.set(ax, 1.86, az); }
    return g;
  }
  if (kind === "coins") {
    g.position.set(0, 0.18, 0.3); g.rotation.set(-0.6, 0, 0.1);
    const gold = std(color ?? "#f4c430", 0.2, 0.9); gold.emissive = new THREE.Color("#6b4600"); gold.emissiveIntensity = 0.2;
    for (let i = 0; i < 8; i++) {
      const c = add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.07, 16), gold));
      c.position.set((i % 2 ? 0.05 : -0.04), i * 0.065, (i % 2 ? -0.03 : 0.03)); c.rotation.z = (i % 3 - 1) * 0.05;
    }
    for (const [dx, dz] of [[-0.3, 0.18], [0.3, 0.14], [0.05, 0.3]]) {
      const c = add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.07, 16), gold)); c.position.set(dx, 0.04, dz); c.rotation.x = 0.2;
    }
    return g;
  }
  if (kind === "card") {
    g.position.set(0, 0.32, 0.34); g.rotation.set(-0.32, 0.08, 0.06);
    const tex = cardTexture();
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, side: THREE.DoubleSide });
    const card = add(new THREE.Mesh(new THREE.PlaneGeometry(1.24, 0.93), m));
    const back = add(new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.97, 0.035), std("#fffdf4", 0.7))); back.position.z = -0.025;
    card.position.z = 0.005;
    return g;
  }
  if (kind === "scissors") {
    // big blocky red-handled scissors held upright, blades open a little
    g.position.set(0, -0.2, 0.38); g.rotation.set(0.18, 0.3, -0.12); g.scale.setScalar(0.72);
    const blade = std("#e6edf6", 0.28, 0.35); blade.emissive = new THREE.Color("#5a6a80"); blade.emissiveIntensity = 0.3;
    const handle = std(color ?? "#e01b2f", 0.4);
    for (const s of [-1, 1]) {
      const b = add(new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.25, 0.07), blade));
      b.position.set(s * 0.12, 0.95, 0); b.rotation.z = -s * 0.17;
      const tip = add(new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.5, 4), blade));
      tip.position.set(s * 0.12 + Math.sin(-s * 0.17) * 1.1, 2.28, 0); tip.rotation.z = -s * 0.17;
      const loop = add(new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.1, 8, 14), handle));
      loop.position.set(s * 0.34, -0.52, 0); loop.rotation.y = 0.1;
      const shank = add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.09), handle));
      shank.position.set(s * 0.22, -0.1, 0); shank.rotation.z = -s * 0.3;
    }
    add(new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), std("#f2c94c", 0.3, 0.8))).position.set(0, 0.16, 0.05);
    return g;
  }
  if (kind === "toaster") {
    // chrome retro toaster with two golden toast slices popping up
    g.position.set(0, 0.05, 0.42); g.rotation.set(-0.12, 0.12, 0); g.scale.setScalar(0.86);
    // cool self-lit chrome so the toaster still reads as silver under the warm night lamps
    const chrome = std(color ?? "#eef4fa", 0.32, 0.12); chrome.emissive = new THREE.Color("#b9c9da"); chrome.emissiveIntensity = 0.62;
    const body = add(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.68, 0.62), chrome)); body.position.y = 0.34;
    add(new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.5, 0.05), std("#dfe9f3", 0.3, 0.1))).position.set(0, 0.34, 0.33); // front face panel
    add(new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.16, 0.66), std("#1f7f86", 0.5))).position.y = 0.08;
    add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.08), std("#1a222c", 0.6))).position.set(-0.54, 0.42, 0.08); // lever slot
    add(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.14), std("#ff8a3c", 0.5))).position.set(-0.58, 0.54, 0.1); // orange lever knob
    add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.08), std("#1a222c", 0.6))).position.set(0.3, 0.26, 0.34); // dial
    for (const s of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.42), std("#141a22", 0.9))).position.set(s * 0.25, 0.69, 0);
    for (const s of [-1, 1]) {
      const toast = add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.56, 0.14), std("#ffe6b0", 0.7)));
      toast.material.emissive = new THREE.Color("#c98a3c"); toast.material.emissiveIntensity = 0.45;
      toast.position.set(s * 0.25, 0.96, 0); toast.rotation.x = 0.06;
      add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.18), std("#d08a3e", 0.85))).position.set(s * 0.25, 0.68, 0);
    }
    const lever = add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 0.16), std("#2b2026", 0.5)));
    lever.position.set(0.56, 0.42, 0);
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 10), std("#e8e3d8", 0.6))).position.set(0.58, 0.22, 0);
    return g;
  }
  if (kind === "blanket") {
    // woven crimson/cream blanket held up by its folded top edge: folded roll in the hand + striped drape hanging below
    g.position.set(0.0, 0.12, 0.22); g.rotation.set(-0.06, -0.16, 0.03); g.scale.setScalar(0.9);
    const red = std(color ?? "#b3122a", 0.9), cream = std("#f3e3cc", 0.9), deep = std("#7d0d1e", 0.9);
    // folded top roll: cream with red blocks and a deep-red centre band
    const roll = add(new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.3, 0.34), cream)); roll.position.set(0, 0.14, 0);
    for (const zx of [-0.36, 0.36]) add(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.31, 0.35), red)).position.set(zx, 0.14, 0);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.31, 0.35), deep)).position.set(0, 0.14, 0);
    // tucked second fold
    add(new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.2, 0.3), red)).position.set(0.05, -0.07, 0.2);
    // hanging drape: five striped panels with a softly wavy hem
    const hs = [1.02, 1.16, 1.27, 1.1, 0.98];
    for (let i = 0; i < 5; i++) {
      const col = i % 2 ? cream : red;
      const hh = hs[i];
      const panel = add(new THREE.Mesh(new THREE.BoxGeometry(0.3, hh, 0.1), col));
      panel.position.set(-0.6 + i * 0.3, -0.12 - hh / 2, 0.15 + (i === 2 ? 0.04 : 0));
      panel.rotation.z = (i - 2) * 0.012;
    }
    // woven deep-red hem band + cream fringe notches
    add(new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.14, 0.12), deep)).position.set(0, -0.9, 0.17);
    return g;
  }
  return g;
  }
  // unknown prop: an empty group keeps the scene safe
  return g;
};
