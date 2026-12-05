import type { BeeProjectionContext } from './bees';
import { GLYPH, REALISTIC_RAMP } from './palette';
import type { GridBuffer } from './types';

export type ButterflyState =
  | 'waiting'
  | 'approaching'
  | 'gliding'
  | 'perched'
  | 'startled'
  | 'returning';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Butterfly {
  state: ButterflyState;
  stateTime: number;
  dwellDuration: number;
  visible: boolean;

  // 3D position & velocity in rose-local space
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;

  // Full 3D body orientation (radians) in rose-local space
  yaw: number;
  pitch: number;
  roll: number;

  /** Articulated wing dihedral angle in radians above horizontal (0.14 = wide open, 1.12 = gently closed upward) */
  flapAngle: number;
  flapPhase: number;
  scale: number;

  // Hero resting perches right on the sunlit crimson rose crown
  readonly perchSpots: readonly { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }[];
  perchIndex: number;
  glidePhase: number;

  // Last projected screen position (CSS pixels) for responsive mobile touch hit-testing
  screenX: number;
  screenY: number;
  screenZ: number;
  lastStartleTime: number;
}

interface ScaleSparkle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  /** 0 = electric sapphire, 1 = celestial gold, 2 = aqua-pearl */
  tint: 0 | 1 | 2;
}

const MAX_SPARKLES = 42;
/** Delay in seconds after the honeybee begins departing before the Morpho butterfly glides in. */
export const BUTTERFLY_ENTRANCE_DELAY_SEC = 1.35;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function wrapAngleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Evaluates whether local wing coordinates (u: span [0..1] outward, v: chord [-1.2..1.0], +v = forward)
 * fall inside the sculpted Morpho Sapphire butterfly silhouette with graceful subtle swallowtail tips!
 */
function evalMorphoWingMask(
  u: number,
  v: number
): { inside: boolean; isFore: boolean; edgeDist: number; inTail: boolean } {
  if (u < 0.04 || u > 1.04 || v < -1.14 || v > 1.0) {
    return { inside: false, isFore: false, edgeDist: 0, inTail: false };
  }

  // 1. Soaring Upper Forewing (sweeps high & outward with iconic butterfly waist notch)
  const foreLen = 0.99;
  const uF = u / foreLen;
  let foreDist = -1;
  if (uF >= 0.04 && uF <= 1.0) {
    const leadV = 0.14 + 0.86 * Math.pow(uF, 0.56) - 0.16 * Math.pow(uF, 3.0);
    const trailV = -0.06 + 0.16 * Math.pow(uF, 1.35) + 0.024 * Math.sin(uF * Math.PI * 5);
    const tipRound = Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (uF - 0.58) / 0.42), 2.1)));
    const midV = (leadV + trailV) * 0.5;
    const halfH = Math.max(0.015, (leadV - trailV) * 0.5 * (uF > 0.58 ? 0.14 + 0.86 * tipRound : 1));
    const scallop = uF > 0.65 ? 0.024 * Math.sin((v - midV) * 22) : 0;
    const normV = Math.abs(v - midV) / (halfH + scallop);
    if (normV <= 1.0) {
      foreDist = Math.min(1 - normV, (1 - uF) * 2.4);
    }
  }

  // 2. Sculpted Lower Hindwing (lush rounded scalloped lobe)
  const hindLen = 0.68;
  const uH = (u - 0.03) / hindLen;
  let hindDist = -1;
  if (uH >= 0.04 && uH <= 1.0) {
    const topV = -0.04 - 0.08 * uH;
    const botV = -0.08 - 0.72 * Math.sin(Math.pow(uH, 0.58) * Math.PI * 0.92);
    const scallop = 0.034 * Math.sin(uH * Math.PI * 4.5);
    const lo = botV - scallop;
    if (v <= topV && v >= lo) {
      const span = Math.max(0.06, topV - lo);
      const dTop = (topV - v) / span;
      const dBot = (v - lo) / span;
      const dInner = smoothstep(0.04, 0.24, uH);
      hindDist = Math.min(dBot * 2.0, (1 - uH) * 2.2, dTop * 2.5 + 0.25) * dInner;
      if (hindDist < 0.01) hindDist = -1;
    }
  }

  // 3. Subtle Graceful Swallowtail Ribbon Tips on the Hindwings
  let tailDist = -1;
  const tailStartV = -0.66;
  const tailLen = 0.34;
  if (v <= tailStartV && v >= tailStartV - tailLen) {
    const tv = (tailStartV - v) / tailLen;
    const curveU = 0.35 + 0.06 * Math.sin(tv * Math.PI * 0.9);
    const halfW = 0.062 * (1 - 0.44 * tv) + (tv > 0.78 ? 0.02 : 0);
    const du = Math.abs(u - curveU);
    if (du <= halfW) {
      tailDist = Math.min(1 - du / halfW, (1 - tv) * 1.8) * 0.55;
    }
  }

  if (foreDist < 0 && hindDist < 0 && tailDist < 0) {
    return { inside: false, isFore: false, edgeDist: 0, inTail: false };
  }

  const isFore = foreDist >= hindDist && foreDist >= tailDist;
  const inTail = tailDist > 0 && tailDist >= hindDist && tailDist >= foreDist;
  const edgeDist = clamp(Math.max(foreDist, hindDist, tailDist), 0, 1);
  return { inside: true, isFore, edgeDist, inTail };
}

/**
 * Manages the enchanting 3D Morpho Sapphire & Celestial Gold Butterfly:
 * - Summoned smoothly after the honeybee departs (~1.35s later)
 * - Glides down from the starry aurora with slow, hypnotic wingbeats & shimmering sapphire-gold scale dust
 * - Perches gracefully on the crimson rose crown, slowly opening and closing its electric-blue wings
 * - When touched or brushed, lifts off in a dreamy sweeping arc with sparkling dust and settles back on the rose!
 */
export class RoseButterflySimulation {
  readonly butterfly: Butterfly;
  readonly sparkles: ScaleSparkle[] = [];
  /** Set to true on the exact frame the butterfly enters so the scene can play arrival audio & haptics once. */
  justArrived = false;
  private arrivedNotified = false;
  private rng: () => number;
  private sparkleTimer = 0;

  constructor(seed = 5173) {
    this.rng = createRng(seed);

    this.butterfly = {
      state: 'waiting',
      stateTime: 0,
      dwellDuration: 5.5,
      visible: false,
      x: 2.45,
      y: 2.55,
      z: 0.72,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: Math.PI - 0.3,
      pitch: -0.1,
      roll: 0,
      flapAngle: 0.25,
      flapPhase: 0,
      scale: 0.72,
      // 4 sunlit crown & outer-petal hero perches angled so the Morpho wings dazzle the viewer!
      perchSpots: [
        { x: 0.26, y: 1.54, z: 0.68, yaw: 1.92, pitch: 0.34, roll: -0.18 },
        { x: -0.34, y: 1.5, z: 0.66, yaw: 1.18, pitch: 0.32, roll: 0.2 },
        { x: 0.04, y: 1.16, z: 0.9, yaw: 1.58, pitch: 0.44, roll: -0.06 },
        { x: 0.58, y: 1.38, z: 0.58, yaw: 2.18, pitch: 0.28, roll: -0.22 },
      ],
      perchIndex: 0,
      glidePhase: 0,
      screenX: -999,
      screenY: -999,
      screenZ: -10,
      lastStartleTime: -10,
    };
  }

  /**
   * Advances butterfly arrival, majestic sinusoidal gliding flight, slow living perch breathing,
   * touch startle & graceful curved return, and shimmering sapphire-gold scale sparkles.
   */
  step(dt: number, elapsedSec: number, beeDepartedAt: number | null): void {
    const safeDt = Math.min(0.05, Math.max(0.0005, dt));
    const bf = this.butterfly;
    this.justArrived = false;

    this.sparkleTimer += safeDt;
    const emitSparkleTick = this.sparkleTimer >= 0.055;
    if (emitSparkleTick) this.sparkleTimer = 0;

    if (bf.state === 'waiting') {
      if (beeDepartedAt !== null && elapsedSec >= beeDepartedAt + BUTTERFLY_ENTRANCE_DELAY_SEC) {
        bf.state = 'approaching';
        bf.stateTime = 0;
        bf.visible = true;
        if (!this.arrivedNotified) {
          this.arrivedNotified = true;
          this.justArrived = true;
        }
      }
      return;
    }

    bf.stateTime += safeDt;
    bf.glidePhase += safeDt * 1.45;

    // Wing animation: slow, dreamy breathing when perched; majestic soaring flaps in flight!
    let targetFlap: number;
    if (bf.state === 'perched') {
      bf.flapPhase += safeDt * 1.55;
      // Slow hypnotic open-and-close breathing on the rose crown (~4s cycle)
      const breathe = 0.5 + 0.5 * Math.sin(bf.flapPhase - Math.PI * 0.35);
      // Linger slightly longer in the glorious wide-open showcase pose!
      const openEase = Math.pow(breathe, 1.55);
      targetFlap = 0.16 + openEase * 0.86;
    } else if (bf.state === 'startled') {
      bf.flapPhase += safeDt * 16.5;
      targetFlap = 0.52 + 0.62 * Math.sin(bf.flapPhase);
    } else {
      // Graceful soaring butterfly rhythm: strong gentle flaps with airy glides
      bf.flapPhase += safeDt * 10.5;
      const wave = Math.sin(bf.flapPhase);
      targetFlap = 0.44 + 0.58 * wave;
    }
    bf.flapAngle += (targetFlap - bf.flapAngle) * (1 - Math.exp(-14 * safeDt));

    const spot = bf.perchSpots[bf.perchIndex];
    let targetX = spot.x;
    let targetY = spot.y;
    let targetZ = spot.z;
    let springK = 4.6;
    let damp = 3.2;

    if (bf.state === 'approaching') {
      // Sweeping fairy-tale descent curving gently around the rose crown before alighting
      const sway = Math.sin(bf.stateTime * 1.9) * 0.32;
      const lift = Math.max(0, 1 - bf.stateTime / 3.0) * 0.38;
      targetX = spot.x + sway;
      targetY = spot.y + lift + Math.sin(bf.flapPhase) * 0.06;
      targetZ = spot.z + 0.18;
      springK = 3.2;
      damp = 2.6;

      if (emitSparkleTick) {
        this.spawnTrailSparkle(bf, 0.55);
      }

      const dist = Math.hypot(bf.x - spot.x, bf.y - spot.y, bf.z - spot.z);
      if (dist < 0.2 || bf.stateTime > 3.8) {
        bf.state = 'perched';
        bf.stateTime = 0;
        bf.dwellDuration = 5.0 + this.rng() * 3.0;
      }
    } else if (bf.state === 'perched') {
      // Resting delicately on the rose crown with micro-floating synergy
      targetX = spot.x + Math.sin(bf.glidePhase * 0.5) * 0.014;
      targetY = spot.y + Math.cos(bf.flapPhase) * 0.01;
      targetZ = spot.z + Math.cos(bf.glidePhase * 0.5) * 0.012;
      springK = 12.0;
      damp = 6.2;

      if (bf.stateTime >= bf.dwellDuration) {
        bf.perchIndex = (bf.perchIndex + 1) % bf.perchSpots.length;
        bf.state = 'gliding';
        bf.stateTime = 0;
        bf.dwellDuration = 2.6 + this.rng() * 1.4;
      }
    } else if (bf.state === 'gliding') {
      // Dreamy buoyant figure-8 glide over the rose blossom before landing on the next petal
      targetX = spot.x + Math.cos(bf.glidePhase * 1.4) * 0.42;
      targetY = spot.y + 0.28 + Math.sin(bf.glidePhase * 2.1) * 0.16;
      targetZ = spot.z + 0.22 + Math.sin(bf.glidePhase * 1.4) * 0.22;
      springK = 4.2;
      damp = 2.8;

      if (emitSparkleTick) {
        this.spawnTrailSparkle(bf, 0.5);
      }

      if (bf.stateTime >= bf.dwellDuration) {
        bf.state = 'returning';
        bf.stateTime = 0;
      }
    } else if (bf.state === 'startled') {
      // Buoyant, dreamy flutter upward off the rose when touched, then glides gracefully back!
      const drag = Math.exp(-2.4 * safeDt);
      bf.vx *= drag;
      bf.vy *= drag;
      bf.vz *= drag;
      bf.vy += (0.32 + Math.sin(bf.flapPhase) * 0.48) * safeDt;
      bf.x += bf.vx * safeDt;
      bf.y += bf.vy * safeDt;
      bf.z += bf.vz * safeDt;

      this.updateOrientation(bf, safeDt, spot);

      if (emitSparkleTick) {
        this.spawnTrailSparkle(bf, 0.58);
      }

      if (bf.stateTime >= 0.78) {
        bf.perchIndex = (bf.perchIndex + 1) % bf.perchSpots.length;
        bf.state = 'returning';
        bf.stateTime = 0;
      }
      this.stepSparkles(safeDt);
      return;
    } else if (bf.state === 'returning') {
      const arcLift = Math.sin(Math.min(1, bf.stateTime / 1.4) * Math.PI) * 0.24;
      targetX = spot.x;
      targetY = spot.y + arcLift;
      targetZ = spot.z + 0.06;
      springK = 6.2;
      damp = 3.6;

      if (emitSparkleTick) {
        this.spawnTrailSparkle(bf, 0.46);
      }

      const dist = Math.hypot(bf.x - spot.x, bf.y - spot.y, bf.z - spot.z);
      if (dist < 0.12 || bf.stateTime > 2.1) {
        bf.state = 'perched';
        bf.stateTime = 0;
        bf.dwellDuration = 5.2 + this.rng() * 3.0;
      }
    }

    bf.vx += ((targetX - bf.x) * springK - bf.vx * damp) * safeDt;
    bf.vy += ((targetY - bf.y) * springK - bf.vy * damp) * safeDt;
    bf.vz += ((targetZ - bf.z) * springK - bf.vz * damp) * safeDt;

    // Gentle buoyant wingbeat bob while airborne
    if (bf.state !== 'perched') {
      bf.vy += Math.sin(bf.flapPhase - 0.6) * 0.22 * safeDt;
    }

    const speed = Math.hypot(bf.vx, bf.vy, bf.vz);
    const maxSpeed = bf.state === 'returning' ? 1.85 : 1.45;
    if (speed > maxSpeed) {
      const s = maxSpeed / speed;
      bf.vx *= s;
      bf.vy *= s;
      bf.vz *= s;
    }

    bf.x += bf.vx * safeDt;
    bf.y += bf.vy * safeDt;
    bf.z += bf.vz * safeDt;

    this.updateOrientation(bf, safeDt, spot);
    this.stepSparkles(safeDt);
  }

  private updateOrientation(
    bf: Butterfly,
    dt: number,
    spot: { yaw: number; pitch: number; roll: number }
  ): void {
    const speedXZ = Math.hypot(bf.vx, bf.vz);
    let targetYaw = spot.yaw;
    let targetPitch = spot.pitch;
    let targetRoll = spot.roll;

    if (bf.state !== 'perched') {
      if (speedXZ > 0.08) {
        targetYaw = Math.atan2(-bf.vz, bf.vx);
      }
      targetPitch = 0.24 + clamp(bf.vy * 0.28, -0.25, 0.45);
      const yawDiff = wrapAngleDiff(targetYaw, bf.yaw);
      targetRoll = clamp(yawDiff * 0.45, -0.42, 0.42);
    }

    const yawFollow = 1 - Math.exp(-(bf.state === 'perched' ? 3.8 : 6.0) * dt);
    const attFollow = 1 - Math.exp(-5.5 * dt);
    bf.yaw += wrapAngleDiff(targetYaw, bf.yaw) * yawFollow;
    bf.pitch += (targetPitch - bf.pitch) * attFollow;
    bf.roll += (targetRoll - bf.roll) * attFollow;
  }

  private stepSparkles(dt: number): void {
    for (let i = this.sparkles.length - 1; i >= 0; i--) {
      const sp = this.sparkles[i];
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        this.sparkles.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-3.4 * dt);
      sp.vx *= damp;
      sp.vy = sp.vy * damp - 0.05 * dt;
      sp.vz *= damp;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
    }
  }

  /**
   * Checks whether a screen touch/click hits the Morpho butterfly.
   */
  tryStartleAt(xPx: number, yPx: number, elapsedSec: number, hitRadiusPx = 64): Butterfly | null {
    const bf = this.butterfly;
    if (!bf.visible || bf.state === 'waiting') return null;
    if (elapsedSec - bf.lastStartleTime < 0.34) return null;

    const dx = xPx - bf.screenX;
    const dy = yPx - bf.screenY;
    if (dx * dx + dy * dy > hitRadiusPx * hitRadiusPx) return null;

    this.startleButterfly(elapsedSec);
    return bf;
  }

  /**
   * Startles the Morpho butterfly regardless of screen coordinates (used for phone-shake gestures).
   */
  tryStartleAny(elapsedSec: number): Butterfly | null {
    const bf = this.butterfly;
    if (!bf.visible || bf.state === 'waiting') return null;
    if (elapsedSec - bf.lastStartleTime < 0.34) return null;

    this.startleButterfly(elapsedSec);
    return bf;
  }

  startleButterfly(elapsedSec: number): void {
    const bf = this.butterfly;
    bf.lastStartleTime = elapsedSec;
    bf.state = 'startled';
    bf.stateTime = 0;

    // Dreamy upward & outward flutter arc staying beautifully framed in portrait mobile screens
    const sideDir = bf.x >= 0 ? -0.45 : 0.45;
    bf.vx = sideDir * (1.05 + this.rng() * 0.35);
    bf.vy = 1.08 + this.rng() * 0.28;
    bf.vz = 0.42 + this.rng() * 0.24;

    this.spawnBurstSparkles(bf.x, bf.y, bf.z, 12);
  }

  /**
   * Projects and ray-casts the 3D Morpho Sapphire & Celestial Gold butterfly
   * (articulated wings, radial veins, obsidian-gold pearl borders, swallowtail tips,
   * curved V-antennae, and sapphire-gold scale sparkles) onto `grid`!
   */
  rasterize(
    grid: GridBuffer,
    zBuffer: Float32Array,
    proj: BeeProjectionContext
  ): void {
    const { cols, rows, cellW, cellH, glyphIdx, rgba } = grid;

    const keyLx = proj.keyLx ?? 0.62;
    const keyLy = proj.keyLy ?? 0.58;
    const keyLz = proj.keyLz ?? 0.52;
    const hx = proj.hx ?? 0.37;
    const hy = proj.hy ?? 0.35;
    const hz = proj.hz ?? 0.86;

    const aurLx = proj.aurLx ?? -0.68;
    const aurLy = proj.aurLy ?? 0.64;
    const aurLz = proj.aurLz ?? 0.35;
    const ptrLx = proj.ptrLx ?? 0;
    const ptrLy = proj.ptrLy ?? 0;
    const ptrLz = proj.ptrLz ?? 1;
    const ptrStr = proj.pointerLightStrength ?? 0;

    // 1. Render shimmering sapphire & celestial-gold scale dust sparkles
    for (let i = 0; i < this.sparkles.length; i++) {
      const sp = this.sparkles[i];
      const p = this.projectPoint(sp.x, sp.y, sp.z, proj);
      if (p.z2 > proj.cameraDist - 0.85) continue;

      const col = Math.floor(p.screenX / cellW);
      const row = Math.floor(p.screenY / cellH);
      if (col < 0 || col >= cols || row < 0 || row >= rows) continue;

      const idx = row * cols + col;
      if (p.z2 + 0.14 <= zBuffer[idx]) continue;

      const life = 1 - sp.age / sp.maxAge;
      if (life < 0.14) continue;

      zBuffer[idx] = p.z2 + 0.14;
      glyphIdx[idx] = life > 0.68 ? GLYPH.STAR : life > 0.38 ? GLYPH.APOS : GLYPH.DOT;

      const o = idx * 4;
      const g = 0.32 + 0.68 * life;
      if (sp.tint === 0) {
        // Electric Morpho sapphire dust
        rgba[o] = clamp(Math.round(38 * g + 10), 0, 240);
        rgba[o + 1] = clamp(Math.round(204 * g + 16), 0, 248);
        rgba[o + 2] = clamp(Math.round(252 * g), 0, 255);
      } else if (sp.tint === 1) {
        // Celestial gold pearl dust
        rgba[o] = clamp(Math.round(250 * g), 0, 252);
        rgba[o + 1] = clamp(Math.round(212 * g), 0, 232);
        rgba[o + 2] = clamp(Math.round(82 * g), 0, 128);
      } else {
        // Luminous aqua-ice glint
        rgba[o] = clamp(Math.round(142 * g), 0, 230);
        rgba[o + 1] = clamp(Math.round(244 * g), 0, 252);
        rgba[o + 2] = clamp(Math.round(250 * g), 0, 255);
      }
      rgba[o + 3] = 255;
    }

    // 2. Render 3D Morpho Sapphire butterfly if active
    const bf = this.butterfly;
    if (!bf.visible || bf.state === 'waiting') return;

    const projC = this.projectPoint(bf.x, bf.y, bf.z, proj);
    bf.screenX = projC.screenX;
    bf.screenY = projC.screenY;
    bf.screenZ = projC.z2;
    if (bf.screenZ > proj.cameraDist - 0.9) return;

    // Orthonormal 3D frame (F, U, R) in view space
    const cy = Math.cos(bf.yaw);
    const sy = Math.sin(bf.yaw);
    const cp = Math.cos(bf.pitch);
    const sp = Math.sin(bf.pitch);
    const cr = Math.cos(bf.roll);
    const sr = Math.sin(bf.roll);

    const fLocX = cy * cp;
    const fLocY = sp;
    const fLocZ = -sy * cp;

    const r0X = sy;
    const r0Y = 0;
    const r0Z = cy;

    const u0X = -cy * sp;
    const u0Y = cp;
    const u0Z = sy * sp;

    const rLocX = r0X * cr + u0X * sr;
    const rLocY = r0Y * cr + u0Y * sr;
    const rLocZ = r0Z * cr + u0Z * sr;

    const uLocX = u0X * cr - r0X * sr;
    const uLocY = u0Y * cr - r0Y * sr;
    const uLocZ = u0Z * cr - r0Z * sr;

    const cView = this.toViewPoint(bf.x, bf.y, bf.z, proj);
    const F = this.toViewDir(fLocX, fLocY, fLocZ, proj);
    const U = this.toViewDir(uLocX, uLocY, uLocZ, proj);
    const R = this.toViewDir(rLocX, rLocY, rLocZ, proj);

    const scale = bf.scale;
    const invScale = 1 / scale;
    const wingLen = 0.58;
    const wingChord = 0.52;
    const cf = Math.cos(bf.flapAngle);
    const sf = Math.sin(bf.flapAngle);

    const planes = [
      { side: -1 as const, hx: 0.02, hy: 0.025, hz: -0.022, uX: 0, uY: sf, uZ: -cf, nY: -cf, nZ: -sf },
      { side: 1 as const, hx: 0.02, hy: 0.025, hz: 0.022, uX: 0, uY: sf, uZ: cf, nY: cf, nZ: -sf },
    ];

    const invZ = 1 / Math.max(0.9, proj.cameraDist - cView.z);
    const boundPx = 0.8 * scale * proj.fovScale * invZ;
    const minCol = Math.max(0, Math.floor((bf.screenX - boundPx) / cellW) - 1);
    const maxCol = Math.min(cols - 1, Math.ceil((bf.screenX + boundPx) / cellW) + 1);
    const minRow = Math.max(0, Math.floor((bf.screenY - boundPx) / cellH) - 1);
    const maxRow = Math.min(rows - 1, Math.ceil((bf.screenY + boundPx) / cellH) + 1);

    const ocX = -cView.x;
    const ocY = -cView.y;
    const ocZ = proj.cameraDist - cView.z;
    const roX = (ocX * F.x + ocY * F.y + ocZ * F.z) * invScale;
    const roY = (ocX * U.x + ocY * U.y + ocZ * U.z) * invScale;
    const roZ = (ocX * R.x + ocY * R.y + ocZ * R.z) * invScale;

    // Gentle forward bias keeps the perched butterfly resting cleanly ON TOP of the rose petals
    const zBias = bf.state === 'perched' ? 0.34 : 0.24;

    // Slender dark-indigo butterfly body ellipsoids (head, thorax, tapered abdomen)
    const bodyParts = [
      { cx: 0.16, cy: 0.015, cz: 0, irx: 1 / 0.036, iry: 1 / 0.036, irz: 1 / 0.036 },
      { cx: 0.04, cy: 0.01, cz: 0, irx: 1 / 0.09, iry: 1 / 0.042, irz: 1 / 0.04 },
      { cx: -0.15, cy: -0.012, cz: 0, irx: 1 / 0.15, iry: 1 / 0.028, irz: 1 / 0.026 },
    ];

    const rampMax = REALISTIC_RAMP.length - 1;

    for (let row = minRow; row <= maxRow; row++) {
      const rowOff = row * cols;
      const py = (row + 0.5) * cellH;
      const dRawY = -(py - proj.centerY) / proj.fovScale;

      for (let col = minCol; col <= maxCol; col++) {
        const idx = rowOff + col;
        const px = (col + 0.5) * cellW;
        const dRawX = (px - proj.centerX) / proj.fovScale;
        const dInv = 1 / Math.hypot(dRawX, dRawY, -1);
        const dvx = dRawX * dInv;
        const dvy = dRawY * dInv;
        const dvz = -dInv;

        const rdx = dvx * F.x + dvy * F.y + dvz * F.z;
        const rdy = dvx * U.x + dvy * U.y + dvz * U.z;
        const rdz = dvx * R.x + dvy * R.y + dvz * R.z;

        let bestZ = zBuffer[idx];
        let wrote = false;
        let outR = 0;
        let outG = 0;
        let outB = 0;
        let outGlyph: number = GLYPH.SPACE;

        // A) Slender 3D butterfly body
        let bodyT = 1e9;
        let hitBody = false;
        let bnx = 0;
        let bny = 1;
        let bnz = 0;

        for (let pIdx = 0; pIdx < bodyParts.length; pIdx++) {
          const p = bodyParts[pIdx];
          const ox = (roX - p.cx) * p.irx;
          const oy = (roY - p.cy) * p.iry;
          const oz = (roZ - p.cz) * p.irz;
          const dx = rdx * p.irx;
          const dy = rdy * p.iry;
          const dz = rdz * p.irz;
          const a = dx * dx + dy * dy + dz * dz;
          const b = ox * dx + oy * dy + oz * dz;
          const cVal = ox * ox + oy * oy + oz * oz - 1;
          const disc = b * b - a * cVal;
          if (disc < 0) continue;
          const t = (-b - Math.sqrt(disc)) / a;
          if (t > 0.05 && t < bodyT) {
            bodyT = t;
            hitBody = true;
            const lhx = roX + rdx * t;
            const lhy = roY + rdy * t;
            const lhz = roZ + rdz * t;
            const nx = (lhx - p.cx) * p.irx * p.irx;
            const ny = (lhy - p.cy) * p.iry * p.iry;
            const nz = (lhz - p.cz) * p.irz * p.irz;
            const nl = Math.hypot(nx, ny, nz) || 1;
            bnx = nx / nl;
            bny = ny / nl;
            bnz = nz / nl;
          }
        }

        if (hitBody) {
          const vz = proj.cameraDist + dvz * (bodyT * scale) + zBias + 0.02;
          if (vz > bestZ) {
            const vnx = bnx * F.x + bny * U.x + bnz * R.x;
            const vny = bnx * F.y + bny * U.y + bnz * R.y;
            const vnz = bnx * F.z + bny * U.z + bnz * R.z;
            const wrap = Math.max(0, (vnx * keyLx + vny * keyLy + vnz * keyLz + 0.35) / 1.35);
            const spec = Math.pow(Math.max(0, vnx * hx + vny * hy + vnz * hz), 18);
            bestZ = vz;
            wrote = true;
            outR = clamp(Math.round(78 * (0.45 + 0.55 * wrap) + spec * 150), 0, 245);
            outG = clamp(Math.round(70 * (0.45 + 0.55 * wrap) + spec * 140), 0, 245);
            outB = clamp(Math.round(108 * (0.45 + 0.55 * wrap) + spec * 145), 0, 250);
            outGlyph = spec > 0.35 ? GLYPH.PERCENT : GLYPH.HASH;
          }
        }

        // B) Articulated Left & Right Morpho Sapphire & Celestial Gold Wings!
        for (let pIdx = 0; pIdx < planes.length; pIdx++) {
          const wp = planes[pIdx];
          const denom = rdy * wp.nY + rdz * wp.nZ;
          if (Math.abs(denom) < 0.04) continue;
          const tW = ((wp.hy - roY) * wp.nY + (wp.hz - roZ) * wp.nZ) / denom;
          if (tW <= 0.05) continue;
          const vz = proj.cameraDist + dvz * (tW * scale) + zBias;
          if (vz <= bestZ) continue;

          const wx = roX + rdx * tW - wp.hx;
          const wy = roY + rdy * tW - wp.hy;
          const wz = roZ + rdz * tW - wp.hz;

          const u = (wy * wp.uY + wz * wp.uZ) / wingLen;
          const v = wx / wingChord;

          const mask = evalMorphoWingMask(u, v);
          if (!mask.inside) continue;

          let vnx = wp.nY * U.x + wp.nZ * R.x;
          let vny = wp.nY * U.y + wp.nZ * R.y;
          let vnz = wp.nY * U.z + wp.nZ * R.z;
          if (vnz < 0) {
            vnx = -vnx;
            vny = -vny;
            vnz = -vnz;
          }

          const wrapKey = Math.max(0, (vnx * keyLx + vny * keyLy + vnz * keyLz + 0.35) / 1.35);
          const spec = Math.pow(Math.max(0, vnx * hx + vny * hy + vnz * hz), 12);
          const ndotAur = Math.max(0, vnx * aurLx + vny * aurLy + vnz * aurLz);
          const touchDiff =
            ptrStr > 0.01 ? Math.max(0, vnx * ptrLx + vny * ptrLy + vnz * ptrLz) * ptrStr : 0;
          const fresnel = Math.pow(clamp(1 - vnz, 0, 1), 1.55);

          // Morpho Sapphire & Celestial Gold artistic wing shader
          const angle = Math.atan2(v, u + 0.04);
          const veinWave = Math.abs(Math.sin(angle * (mask.isFore ? 8.5 : 7.0)));
          const isVein = veinWave < 0.12 && u > 0.14 && mask.edgeDist > 0.1;
          const borderWidth = 0.2;
          const isBorder = mask.edgeDist < borderWidth && !mask.inTail;
          const dotPhase = Math.sin(angle * 15.5 + (mask.isFore ? 0.4 : 1.1));
          const isMarginalDot =
            mask.edgeDist > borderWidth * 0.22 &&
            mask.edgeDist < borderWidth * 0.78 &&
            dotPhase > 0.72 &&
            !mask.inTail;

          let wr: number;
          let wg: number;
          let wb: number;
          let lum: number;

          if (isMarginalDot) {
            // Luminous celestial gold pearls studded along the velvet border!
            wr = 250;
            wg = 216;
            wb = 86;
            lum = 0.94;
            outGlyph = GLYPH.LOWER_O;
          } else if (mask.inTail) {
            // Graceful electric-sapphire-to-gold swallowtail ribbon tips
            const tGrad = clamp((-v - 0.66) / 0.34, 0, 1);
            wr = 36 + tGrad * 188;
            wg = 165 + tGrad * 42;
            wb = 248 - tGrad * 145;
            lum = 0.74 - tGrad * 0.12;
            outGlyph = GLYPH.TILDE;
          } else if (isBorder) {
            // Deep velvety obsidian-indigo outer frame
            wr = 24 + fresnel * 34;
            wg = 36 + fresnel * 50;
            wb = 92 + fresnel * 74;
            lum = 0.36;
            outGlyph = mask.edgeDist < 0.06 ? GLYPH.COLON : GLYPH.HASH;
          } else {
            // Luminous iridescent Morpho electric sapphire -> aqua shimmer (gyro-reactive!)
            const irid = clamp(0.18 + 0.62 * (1 - u * 0.55) + fresnel * 0.48 + spec * 0.42 + touchDiff * 0.25, 0, 1);
            wr = 18 + irid * 52 + spec * 88 + ndotAur * 14;
            wg = 114 + irid * 118 + spec * 68 + ndotAur * 24;
            wb = 226 + irid * 26;

            // Warm celestial gold shimmer dusting near the wing root
            const rootGold = smoothstep(0.26, 0.06, u);
            wr = wr * (1 - rootGold) + 238 * rootGold;
            wg = wg * (1 - rootGold) + 194 * rootGold;
            wb = wb * (1 - rootGold) + 64 * rootGold;

            if (isVein) {
              wr *= 0.44;
              wg *= 0.54;
              wb *= 0.74;
              lum = 0.44;
              outGlyph = wp.side > 0 ? GLYPH.SLASH : GLYPH.BSLASH;
            } else {
              lum = clamp((0.54 + irid * 0.34 + spec * 0.12) * (0.82 + 0.22 * wrapKey), 0.24, 0.96);
              const gIdx = Math.min(rampMax, Math.max(0, Math.floor(lum * (rampMax + 0.2))));
              outGlyph = REALISTIC_RAMP[gIdx];
            }
          }

          const lit = 0.74 + 0.32 * wrapKey + touchDiff * 0.16;
          bestZ = vz;
          wrote = true;
          outR = clamp(Math.round(wr * lit + spec * 34), 0, 248);
          outG = clamp(Math.round(wg * lit + spec * 30), 0, 246);
          outB = clamp(Math.round(wb * lit + spec * 36), 0, 252);
        }

        if (wrote) {
          zBuffer[idx] = bestZ;
          glyphIdx[idx] = outGlyph;
          const o = idx * 4;
          rgba[o] = outR;
          rgba[o + 1] = outG;
          rgba[o + 2] = outB;
          rgba[o + 3] = 255;
        }
      }
    }

    // 3. Graceful curved 3D V-antennae with glowing celestial-gold clubbed tips
    for (let side = -1; side <= 1; side += 2) {
      const pts = [
        { lx: 0.2, ly: 0.036, lz: side * 0.026, g: side < 0 ? GLYPH.BSLASH : GLYPH.SLASH, tip: false },
        { lx: 0.25, ly: 0.06, lz: side * 0.052, g: side < 0 ? GLYPH.BSLASH : GLYPH.SLASH, tip: false },
        { lx: 0.295, ly: 0.082, lz: side * 0.078, g: GLYPH.LOWER_O, tip: true },
      ];
      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const sx = pt.lx * scale;
        const sy2 = pt.ly * scale;
        const sz = pt.lz * scale;
        const vx = cView.x + sx * F.x + sy2 * U.x + sz * R.x;
        const vy = cView.y + sx * F.y + sy2 * U.y + sz * R.y;
        const vz = cView.z + sx * F.z + sy2 * U.z + sz * R.z;
        if (vz > proj.cameraDist - 0.85) continue;
        const invZ2 = 1 / Math.max(0.9, proj.cameraDist - vz);
        const col = Math.floor((proj.centerX + vx * proj.fovScale * invZ2) / cellW);
        const row = Math.floor((proj.centerY - vy * proj.fovScale * invZ2) / cellH);
        if (col < 0 || col >= cols || row < 0 || row >= rows) continue;
        const idx = row * cols + col;
        if (vz + zBias <= zBuffer[idx]) continue;
        zBuffer[idx] = vz + zBias;
        glyphIdx[idx] = pt.g;
        const o = idx * 4;
        rgba[o] = pt.tip ? 250 : 188;
        rgba[o + 1] = pt.tip ? 218 : 184;
        rgba[o + 2] = pt.tip ? 104 : 228;
        rgba[o + 3] = 255;
      }
    }
  }

  private toViewPoint(x: number, y: number, z: number, proj: BeeProjectionContext): Vec3 {
    const vy = y + proj.floatY;
    const x1 = x * proj.cosY + z * proj.sinY;
    const z1 = -x * proj.sinY + z * proj.cosY;
    const y2 = vy * proj.cosP - z1 * proj.sinP;
    const z2 = vy * proj.sinP + z1 * proj.cosP;
    return { x: x1, y: y2, z: z2 };
  }

  private toViewDir(dx: number, dy: number, dz: number, proj: BeeProjectionContext): Vec3 {
    const x1 = dx * proj.cosY + dz * proj.sinY;
    const z1 = -dx * proj.sinY + dz * proj.cosY;
    const y2 = dy * proj.cosP - z1 * proj.sinP;
    const z2 = dy * proj.sinP + z1 * proj.cosP;
    return { x: x1, y: y2, z: z2 };
  }

  private projectPoint(
    x: number,
    y: number,
    z: number,
    proj: BeeProjectionContext
  ): { screenX: number; screenY: number; z2: number } {
    const v = this.toViewPoint(x, y, z, proj);
    const invZ = 1 / Math.max(0.9, proj.cameraDist - v.z);
    return {
      screenX: proj.centerX + v.x * proj.fovScale * invZ,
      screenY: proj.centerY - v.y * proj.fovScale * invZ,
      z2: v.z,
    };
  }

  private spawnTrailSparkle(bf: Butterfly, baseLife: number): void {
    if (this.sparkles.length >= MAX_SPARKLES) {
      this.sparkles.shift();
    }
    const spread = 0.24 * bf.scale;
    const rTint = this.rng();
    this.sparkles.push({
      x: bf.x + (this.rng() - 0.5) * spread,
      y: bf.y + (this.rng() - 0.5) * 0.14,
      z: bf.z + (this.rng() - 0.5) * spread,
      vx: -bf.vx * 0.08 + (this.rng() - 0.5) * 0.12,
      vy: -bf.vy * 0.05 + (this.rng() - 0.35) * 0.1,
      vz: -bf.vz * 0.08 + (this.rng() - 0.5) * 0.12,
      age: 0,
      maxAge: baseLife + this.rng() * 0.22,
      tint: rTint < 0.48 ? 0 : rTint < 0.8 ? 1 : 2,
    });
  }

  private spawnBurstSparkles(x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.sparkles.length >= MAX_SPARKLES) {
        this.sparkles.shift();
      }
      this.sparkles.push({
        x: x + (this.rng() - 0.5) * 0.16,
        y: y + (this.rng() - 0.5) * 0.12,
        z: z + (this.rng() - 0.5) * 0.16,
        vx: (this.rng() - 0.5) * 0.48,
        vy: (this.rng() - 0.2) * 0.38,
        vz: (this.rng() - 0.5) * 0.44,
        age: 0,
        maxAge: 0.46 + this.rng() * 0.32,
        tint: (i % 3) as 0 | 1 | 2,
      });
    }
  }
}
