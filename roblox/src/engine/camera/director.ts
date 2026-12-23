// Ref-style camera motion director.
// Takes a shot's authored base camera (slow dolly keys) and layers the camera language measured on the
// Tyler reference reels: fast zoom punches / pull-backs, breathing pulses on long shots and a short
// decay shake on every cut. Pure deterministic function of the shot id, frame count and base keys.
// The output is ordinary camera keys { f, pos, target, ease } for the existing evalCamera.
import { ease } from "../core/ease";
import { hash01 } from "../core/rng";

export type V3 = [number, number, number];
export type BaseKey = { f: number; pos: V3; target: V3; ease?: string };
export type CameraMotionHint = {
  /** punch | double | pull | pulse | whip | none */
  pattern?: string;
  /** amplitude multiplier for this shot (1 = default) */
  intensity?: number;
  /** cut-shake multiplier for this shot (0 = no auto cut shake) */
  shake?: number;
};
export type DirectorOptions = {
  /** global amplitude multiplier (default 1) */
  intensity?: number;
  /** global cut-shake multiplier (default 1) */
  shake?: number;
};

type Pt = { f: number; mult: number; ease?: string };

const spherical = (pos: V3, target: V3) => {
  const x = pos[0] - target[0], y = pos[1] - target[1], z = pos[2] - target[2];
  const radius = Math.hypot(x, y, z);
  return { radius, phi: Math.acos(Math.max(-1, Math.min(1, y / radius))), theta: Math.atan2(x, z) };
};

/** identical to evalCamera's key interpolation (no shake) so injected keys stay on the authored framing */
function baseAt(keys: BaseKey[], f: number) {
  let i = 1;
  while (i < keys.length - 1 && f > keys[i].f) i++;
  const a = keys[Math.max(0, i - 1)], b = keys[Math.min(i, keys.length - 1)];
  const e = a === b ? 0 : ease(b.ease ?? "linear", (f - a.f) / (b.f - a.f));
  const target: V3 = [
    a.target[0] + (b.target[0] - a.target[0]) * e,
    a.target[1] + (b.target[1] - a.target[1]) * e,
    a.target[2] + (b.target[2] - a.target[2]) * e,
  ];
  const sa = spherical(a.pos, a.target), sb = spherical(b.pos, b.target);
  let dTheta = sb.theta - sa.theta;
  dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
  const radius = sa.radius * Math.pow(sb.radius / sa.radius, e);
  const phi = sa.phi + (sb.phi - sa.phi) * e;
  const theta = sa.theta + dTheta * e;
  const sp = Math.sin(phi);
  const pos: V3 = [
    target[0] + radius * sp * Math.sin(theta),
    target[1] + radius * Math.cos(phi),
    target[2] + radius * sp * Math.cos(theta),
  ];
  return { pos, target, radius };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

const PATTERNS = ["punch", "double", "pull", "pulse", "whip"] as const;
type Pattern = (typeof PATTERNS)[number];

function choosePattern(n: number, seed: number, hint?: string): Pattern {
  if (hint && (PATTERNS as readonly string[]).includes(hint)) return hint as Pattern;
  const r = hash01(7, seed);
  if (n <= 16) return r < 0.55 ? "whip" : r < 0.85 ? "punch" : "pull";
  if (n <= 30) return r < 0.5 ? "punch" : r < 0.75 ? "double" : r < 0.9 ? "pull" : "whip";
  return r < 0.3 ? "double" : r < 0.62 ? "pulse" : r < 0.85 ? "punch" : "pull";
}

/** zoom envelope in image-scale multiplier: 1 = authored framing, 1.4 = 40% tighter */
function envelope(pattern: Pattern, n: number, I: number, seed: number): Pt[] {
  const R = (k: number) => hash01(k, seed);
  const last = n - 1;
  const pts: Pt[] = [];
  if (pattern === "whip") {
    // immediate hard punch-in that settles: short shots hit hard on frame 0
    const d = Math.min(last, Math.max(3, Math.round(4 + R(11) * 3)));
    const amp = (0.5 + R(12) * 0.32) * I;
    pts.push({ f: 0, mult: 1 }, { f: d, mult: 1 + amp, ease: "easeOutQuad" });
    if (d < last) pts.push({ f: last, mult: 1 + amp * (0.72 + R(13) * 0.14), ease: "linear" });
    return pts;
  }
  if (pattern === "punch") {
    const d = Math.min(last, Math.max(4, Math.round(4 + R(11) * 4)));
    const amp = (0.32 + R(12) * 0.28) * I;
    pts.push({ f: 0, mult: 1 }, { f: d, mult: 1 + amp, ease: "easeOutQuad" });
    if (last - d > 10) {
      // one small secondary push for longer shots so the frame does not sit still
      const f2 = Math.min(last - 2, d + Math.round(10 + R(14) * 8));
      const amp2 = amp * (1.08 + R(15) * 0.22);
      pts.push({ f: f2, mult: 1 + amp2, ease: "easeOutQuad" });
      pts.push({ f: last, mult: 1 + amp2 * (0.9 + R(16) * 0.06), ease: "linear" });
    } else if (d < last) {
      pts.push({ f: last, mult: 1 + amp * (0.55 + R(13) * 0.2), ease: "linear" });
    }
    return pts;
  }
  if (pattern === "double") {
    const d1 = Math.min(last - 1, Math.max(4, Math.round(4 + R(11) * 3)));
    const a1 = (0.24 + R(12) * 0.18) * I;
    const f2 = Math.min(last - 2, Math.max(d1 + 4, Math.round(n * (0.42 + R(13) * 0.12))));
    const a2 = a1 * (0.3 + R(14) * 0.2);
    const d2 = Math.min(last, f2 + Math.max(4, Math.round(4 + R(15) * 3)));
    const a3 = a1 + (0.2 + R(16) * 0.18) * I;
    pts.push(
      { f: 0, mult: 1 },
      { f: d1, mult: 1 + a1, ease: "easeOutQuad" },
      { f: f2, mult: 1 + a2, ease: "easeInOutSine" },
      { f: d2, mult: 1 + a3, ease: "easeOutQuad" },
      { f: last, mult: 1 + a3 * (0.86 + R(17) * 0.1), ease: "linear" },
    );
    return pts;
  }
  if (pattern === "pull") {
    // ref3-style reveal: start tight, whip back to the authored framing, then creep in again
    const f1 = Math.min(last, Math.max(8, Math.round(n * (0.32 + R(11) * 0.16))));
    const a0 = (0.42 + R(12) * 0.34) * I;
    const a1 = (0.1 + R(13) * 0.14) * I;
    pts.push({ f: 0, mult: 1 + a0 }, { f: f1, mult: 1.0, ease: "easeOutCubic" });
    if (f1 < last) pts.push({ f: last, mult: 1 + a1, ease: "easeInOutSine" });
    return pts;
  }
  // pulse: sustained zoom breathing for long shots (period ~0.6-0.9 s)
  const hi = (0.2 + R(12) * 0.14) * I, lo = (0.02 + R(13) * 0.05) * I;
  const period = Math.max(14, Math.round(17 + R(11) * 7));
  pts.push({ f: 0, mult: 1 + lo });
  let f = 0, up = true;
  while (f < last - 3) {
    const step = up ? Math.max(4, Math.round(period * 0.34)) : Math.round(period * 0.66);
    const nf = Math.min(last, f + step);
    if (nf <= f + 1) break;
    pts.push({ f: nf, mult: Math.max(1, 1 + (up ? hi : lo)), ease: up ? "easeOutQuad" : "easeInOutSine" });
    f = nf;
    up = !up;
  }
  if (pts[pts.length - 1].f < last) {
    // end on a push into the cut
    pts.push({ f: last, mult: pts[pts.length - 1].mult + 0.09 * I, ease: "easeInQuad" });
  }
  return pts;
}

export function directCamera(args: {
  id: string;
  index: number;
  frames: number;
  keys: BaseKey[];
  shake?: unknown[];
  hint?: CameraMotionHint | string | null;
  opts?: DirectorOptions;
}): { keys: BaseKey[]; shake: unknown[] } {
  const { id, index, frames, keys } = args;
  const opts = args.opts ?? {};
  const hint: CameraMotionHint = typeof args.hint === "object" && args.hint ? args.hint : { pattern: typeof args.hint === "string" ? args.hint : undefined };
  if (hint.pattern === "none" || (typeof args.hint === "string" && args.hint === "off")) {
    return { keys, shake: args.shake ?? [] };
  }
  let seed = (index + 1) * 7919;
  for (let i = 0; i < id.length; i++) seed = (Math.imul(seed, 31) + id.charCodeAt(i)) | 0;
  const I = (opts.intensity ?? 1) * (hint.intensity ?? 1);
  const S = (opts.shake ?? 1) * (hint.shake ?? 1);
  const n = frames;
  const pattern = choosePattern(n, seed, hint.pattern);
  const env = envelope(pattern, n, I, seed);
  const out: BaseKey[] = env.map((p) => {
    const b = baseAt(keys, p.f);
    const pos: V3 = [
      b.target[0] + (b.pos[0] - b.target[0]) / p.mult,
      b.target[1] + (b.pos[1] - b.target[1]) / p.mult,
      b.target[2] + (b.pos[2] - b.target[2]) / p.mult,
    ];
    const k: BaseKey = { f: p.f, pos: [round2(pos[0]), round2(pos[1]), round2(pos[2])], target: [round2(b.target[0]), round2(b.target[1]), round2(b.target[2])] };
    if (p.f !== 0 && p.ease) k.ease = p.ease;
    return k;
  });
  // cut shake (alternating or random) + a smaller impact shake on the 2nd punch of double/pulse patterns
  const shakes: any[] = [...(args.shake ?? [])];
  if (S > 0) {
    const R = (k: number) => hash01(k, seed + 17);
    const dur = Math.min(n, Math.round(5 + R(21) * 4));
    shakes.push({
      f0: 0, f1: dur,
      ampDeg: [round2((0.45 + R(22) * 0.35) * I * S), round2((0.4 + R(23) * 0.3) * I * S)],
      mode: R(24) < 0.65 ? "alt" : "random", decay: round2(0.72 + R(25) * 0.08),
    });
    if ((pattern === "double" || pattern === "pulse") && env.length >= 4) {
      const f = env[env.length - 2].f;
      if (f > 2) {
        const amp = (0.3 + R(26) * 0.25) * I * S;
        shakes.push({ f0: f, f1: Math.min(n - 1, f + 4), ampDeg: [round2(amp), round2(amp * 0.85)], mode: "random", decay: 0.7 });
      }
    }
  }
  return { keys: out, shake: shakes };
}

/** summary of the zoom speed profile of a key list (for analytics / tests; mirrors evalCamera radius) */
export function zoomProfile(keys: BaseKey[], frames: number) {
  const radii: number[] = [];
  for (let f = 0; f < frames; f++) radii.push(baseAt(keys, f).radius);
  const z: number[] = [];
  for (let f = 1; f < frames; f++) z.push((radii[f - 1] / radii[f] - 1) * 100);
  const abs = z.map(Math.abs);
  const mean = abs.reduce((a, b) => a + b, 0) / Math.max(1, abs.length);
  const frac = (thr: number) => abs.filter((v) => v > thr).length / Math.max(1, abs.length);
  return { abszMean: mean, frac_0_3: frac(0.3), frac_0_8: frac(0.8), frac_2: frac(2), frac_4: frac(4) };
}
