import { GLYPH, REALISTIC_RAMP } from './palette';
import type { GridBuffer } from './types';

export const MAX_BEES = 1;
/** Number of playful touches/brushes before the honeybee gracefully departs to make way for the butterfly. */
export const BEE_FAREWELL_TOUCHES = 3;
/** Contemplative fallback time (seconds from Scene 2 start, ~28s after arrival) if user only admires without touching 3x. */
export const BEE_AUTO_DEPART_SEC = 34.6;

export type BeeState =
  | 'waiting'
  | 'approaching'
  | 'hovering'
  | 'perched'
  | 'startled'
  | 'returning'
  | 'departing'
  | 'gone';

export interface BeeProjectionContext {
  cosY: number;
  sinY: number;
  cosP: number;
  sinP: number;
  floatY: number;
  cameraDist: number;
  fovScale: number;
  centerX: number;
  centerY: number;
  /** Optional live 3-source scene lighting (shared with the 3D rose). */
  time?: number;
  keyLx?: number;
  keyLy?: number;
  keyLz?: number;
  hx?: number;
  hy?: number;
  hz?: number;
  aurLx?: number;
  aurLy?: number;
  aurLz?: number;
  ahx?: number;
  ahy?: number;
  ahz?: number;
  ptrLx?: number;
  ptrLy?: number;
  ptrLz?: number;
  phx?: number;
  phy?: number;
  phz?: number;
  pointerLightStrength?: number;
  auroraPhase?: number;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Bee {
  id: number;
  state: BeeState;
  spawnDelaySec: number;
  stateTime: number;
  dwellDuration: number;
  /** Number of times the user has playfully touched/brushed the bee. */
  touchCount: number;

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
  /** Wing fold amount [0 = spread/flapping in flight, 1 = neatly folded in V over back while perched] */
  wingFold: number;
  /** Delicate 3D scale factor */
  scale: number;

  // Perch / hover anchors right on the sculpted rose petals
  readonly perchSpots: readonly Vec3[];
  perchIndex: number;
  orbitPhase: number;
  orbitSpeed: number;
  wingPhase: number;
  wingSpeed: number;
  facingRight: boolean;
  variant: 0 | 1 | 2;

  // Last projected screen position (CSS pixels) for responsive mobile touch hit-testing
  screenX: number;
  screenY: number;
  screenZ: number;
  visible: boolean;
  lastStartleTime: number;
}

interface PollenMote {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  tint: number; // 0 = bright honey gold, 1 = warm amber, 2 = iridescent wing dust
}

const enum BeeBodyPart {
  None = 0,
  Abdomen = 1,
  Thorax = 2,
  Head = 3,
  Eye = 4,
  PollenBasket = 5,
}

interface BodyHit {
  t: number;
  part: BeeBodyPart;
  lx: number;
  ly: number;
  lz: number;
  nx: number;
  ny: number;
  nz: number;
}

interface WingSpec {
  hx: number;
  hy: number;
  hz: number;
  lenX: number;
  lenY: number;
  lenZ: number;
  chX: number;
  chY: number;
  chZ: number;
  nX: number;
  nY: number;
  nZ: number;
  length: number;
  width: number;
  opacityScale: number;
  side: -1 | 1;
}

const MAX_POLLEN = 36;
const ROSE_NECTAR_HEART: Vec3 = { x: 0, y: 1.32, z: 0.08 };

// High-detail anatomical 3D honeybee geometry (5-tergite arched abdomen, narrow petiole waist,
// plump fuzzy thorax, sculpted head + 2 glossy compound eyes + hind tibial pollen baskets).
// Bee local frame: +X = forward (head), +Y = dorsal up (wings), +Z = right side.
const ABD_SEG_1 = { cx: -0.056, cy: -0.002, cz: 0, irx: 1 / 0.056, iry: 1 / 0.058, irz: 1 / 0.056 };
const ABD_SEG_2 = { cx: -0.104, cy: -0.008, cz: 0, irx: 1 / 0.062, iry: 1 / 0.065, irz: 1 / 0.062 };
const ABD_SEG_3 = { cx: -0.154, cy: -0.018, cz: 0, irx: 1 / 0.056, iry: 1 / 0.055, irz: 1 / 0.053 };
const ABD_SEG_4 = { cx: -0.198, cy: -0.032, cz: 0, irx: 1 / 0.044, iry: 1 / 0.039, irz: 1 / 0.038 };
const ABD_TIP = { cx: -0.236, cy: -0.046, cz: 0, irx: 1 / 0.026, iry: 1 / 0.018, irz: 1 / 0.018 };

const THORAX = { cx: 0.056, cy: 0.015, cz: 0, irx: 1 / 0.068, iry: 1 / 0.062, irz: 1 / 0.06 };
const HEAD = { cx: 0.142, cy: -0.004, cz: 0, irx: 1 / 0.042, iry: 1 / 0.048, irz: 1 / 0.044 };
const EYE_L = { cx: 0.154, cy: 0.004, cz: -0.034, irx: 1 / 0.024, iry: 1 / 0.032, irz: 1 / 0.018 };
const EYE_R = { cx: 0.154, cy: 0.004, cz: 0.034, irx: 1 / 0.024, iry: 1 / 0.032, irz: 1 / 0.018 };
const POLLEN_L = { cx: -0.028, cy: -0.072, cz: -0.048, irx: 1 / 0.026, iry: 1 / 0.028, irz: 1 / 0.022 };
const POLLEN_R = { cx: -0.028, cy: -0.072, cz: 0.048, irx: 1 / 0.026, iry: 1 / 0.028, irz: 1 / 0.022 };

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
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

function intersectEllipsoid(
  rox: number,
  roy: number,
  roz: number,
  rdx: number,
  rdy: number,
  rdz: number,
  cx: number,
  cy: number,
  cz: number,
  irx: number,
  iry: number,
  irz: number,
  part: BeeBodyPart,
  out: BodyHit
): void {
  const ox = (rox - cx) * irx;
  const oy = (roy - cy) * iry;
  const oz = (roz - cz) * irz;

  const dx = rdx * irx;
  const dy = rdy * iry;
  const dz = rdz * irz;

  const a = dx * dx + dy * dy + dz * dz;
  if (a < 1e-8) return;
  const b = ox * dx + oy * dy + oz * dz;
  const c = ox * ox + oy * oy + oz * oz - 1;
  const disc = b * b - a * c;
  if (disc < 0) return;

  const t = (-b - Math.sqrt(disc)) / a;
  if (t <= 0.05 || t >= out.t) return;

  const hx = rox + rdx * t;
  const hy = roy + rdy * t;
  const hz = roz + rdz * t;

  let nx = (hx - cx) * irx * irx;
  let ny = (hy - cy) * iry * iry;
  let nz = (hz - cz) * irz * irz;
  const nLen = Math.hypot(nx, ny, nz) || 1;
  nx /= nLen;
  ny /= nLen;
  nz /= nLen;

  out.t = t;
  out.part = part;
  out.lx = hx;
  out.ly = hy;
  out.lz = hz;
  out.nx = nx;
  out.ny = ny;
  out.nz = nz;
}

function buildWingSpec(
  side: -1 | 1,
  flapRad: number,
  sweepRad: number,
  twistRad: number,
  length: number,
  width: number,
  opacityScale: number,
  hx = 0.052
): WingSpec {
  const cS = Math.cos(sweepRad);
  const sS = Math.sin(sweepRad);
  const cF = Math.cos(flapRad);
  const sF = Math.sin(flapRad);

  const lenX = -sS * cF;
  const lenY = sF;
  const lenZ = side * cS * cF;

  const ch0X = -cS;
  const ch0Y = 0;
  const ch0Z = -side * sS;

  const n0X = lenY * ch0Z - lenZ * ch0Y;
  const n0Y = lenZ * ch0X - lenX * ch0Z;
  const n0Z = lenX * ch0Y - lenY * ch0X;

  const cT = Math.cos(twistRad);
  const sT = Math.sin(twistRad);

  return {
    hx,
    hy: 0.056,
    hz: side * 0.026,
    lenX,
    lenY,
    lenZ,
    chX: ch0X * cT + n0X * sT,
    chY: ch0Y * cT + n0Y * sT,
    chZ: ch0Z * cT + n0Z * sT,
    nX: n0X * cT - ch0X * sT,
    nY: n0Y * cT - ch0Y * sT,
    nZ: n0Z * cT - ch0Z * sT,
    length,
    width,
    opacityScale,
    side,
  };
}

/**
 * Manages the single HD 3D anatomical honeybee visiting the rose on the micro-ASCII layer:
 * - Arrives right after the rose blooms, explores 5 petals with natural 3D flight & folded perch wings
 * - Leaves a delicate short golden pollen trail in flight
 * - Touches 1 & 2: organic buzz, playful lift-off & eager return
 * - Touch 3 (or ~28s contemplative fallback): spirals gracefully up into the aurora to make way for the Morpho butterfly!
 */
export class RoseBeesSimulation {
  readonly bees: Bee[];
  readonly pollen: PollenMote[] = [];
  /** Scene elapsedSec when the bee began its graceful farewell into the aurora (null while still visiting). */
  departTriggeredAt: number | null = null;
  private rng: () => number;
  private trailTimer = 0;

  private readonly scratchHit: BodyHit = {
    t: 1e9,
    part: BeeBodyPart.None,
    lx: 0,
    ly: 0,
    lz: 0,
    nx: 0,
    ny: 1,
    nz: 0,
  };

  constructor(seed = 9042) {
    this.rng = createRng(seed);

    this.bees = [
      {
        id: 0,
        state: 'waiting',
        spawnDelaySec: 6.6,
        stateTime: 0,
        dwellDuration: 3.0,
        touchCount: 0,
        x: -2.2,
        y: 2.02,
        z: 0.95,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: 0.25,
        pitch: 0.16,
        roll: 0,
        wingFold: 0,
        scale: 0.84,
        perchSpots: [
          { x: -0.72, y: 1.38, z: 0.58 },
          { x: 0.68, y: 1.46, z: 0.54 },
          { x: 0.34, y: 0.98, z: 0.86 },
          { x: -0.44, y: 1.56, z: 0.46 },
          { x: 0.78, y: 1.18, z: 0.62 },
        ],
        perchIndex: 0,
        orbitPhase: 0.4,
        orbitSpeed: 2.3,
        wingPhase: 0,
        wingSpeed: 40,
        facingRight: true,
        variant: 0,
        screenX: -999,
        screenY: -999,
        screenZ: -10,
        visible: false,
        lastStartleTime: -10,
      },
    ];
  }

  /** True once the bee has begun departing or has already left for the butterfly phase. */
  hasDeparted(): boolean {
    return this.departTriggeredAt !== null;
  }

  step(dt: number, elapsedSec: number): void {
    const safeDt = Math.min(0.05, Math.max(0.0005, dt));
    this.trailTimer += safeDt;
    const emitTrailTick = this.trailTimer >= 0.036;
    if (emitTrailTick) this.trailTimer = 0;

    for (let i = 0; i < this.bees.length; i++) {
      const bee = this.bees[i];

      if (bee.state === 'gone') continue;

      if (bee.state === 'waiting') {
        if (elapsedSec >= bee.spawnDelaySec) {
          bee.state = 'approaching';
          bee.stateTime = 0;
          bee.visible = true;
          bee.wingFold = 0;
        }
        continue;
      }

      // Contemplative fallback: after ~28s of visiting, gracefully depart so the butterfly always appears
      if (
        this.departTriggeredAt === null &&
        bee.state !== 'departing' &&
        elapsedSec >= BEE_AUTO_DEPART_SEC
      ) {
        this.triggerDeparture(bee, elapsedSec);
      }

      bee.stateTime += safeDt;
      bee.orbitPhase += bee.orbitSpeed * safeDt;

      const targetWingFold = bee.state === 'perched' ? 1 : 0;
      const foldRate =
        bee.state === 'startled' || bee.state === 'departing'
          ? 24
          : bee.state === 'perched'
            ? 5.5
            : 13;
      bee.wingFold += (targetWingFold - bee.wingFold) * (1 - Math.exp(-foldRate * safeDt));

      const wingMult =
        bee.state === 'startled' || bee.state === 'departing'
          ? 1.75
          : bee.state === 'perched'
            ? 0.16
            : bee.state === 'hovering'
              ? 1.15
              : 1.0;
      bee.wingPhase += bee.wingSpeed * wingMult * safeDt;

      if (bee.state === 'departing') {
        // Enchanting ascending spiral departure up into the aurora sky!
        const spiralAngle = bee.stateTime * 3.4;
        const targetVx = Math.cos(spiralAngle) * 0.95 - 0.55;
        const targetVy = 1.18 + bee.stateTime * 0.55;
        const targetVz = Math.sin(spiralAngle) * 0.65 - 0.35;
        const follow = 1 - Math.exp(-4.5 * safeDt);
        bee.vx += (targetVx - bee.vx) * follow;
        bee.vy += (targetVy - bee.vy) * follow;
        bee.vz += (targetVz - bee.vz) * follow;
        bee.x += bee.vx * safeDt;
        bee.y += bee.vy * safeDt;
        bee.z += bee.vz * safeDt;

        this.updateBeeOrientation(bee, safeDt, elapsedSec);

        if (emitTrailTick) {
          this.spawnTrailMote(bee, 0.44);
        }

        if (bee.stateTime >= 2.25 || bee.y > 3.6) {
          bee.state = 'gone';
          bee.visible = false;
        }
        continue;
      }

      const spot = bee.perchSpots[bee.perchIndex];
      let targetX = spot.x;
      let targetY = spot.y;
      let targetZ = spot.z;
      let springK = 7.5;
      let damp = 4.2;

      if (bee.state === 'approaching') {
        const approachSway = Math.sin(bee.stateTime * 2.4) * 0.16;
        targetX = spot.x + approachSway;
        targetY = spot.y + 0.12 + Math.cos(bee.stateTime * 2.0) * 0.08;
        targetZ = spot.z + 0.1;
        springK = 4.8;
        damp = 3.2;

        const dist = Math.hypot(bee.x - spot.x, bee.y - spot.y, bee.z - spot.z);
        if (dist < 0.24 || bee.stateTime > 3.2) {
          bee.state = 'perched';
          bee.stateTime = 0;
          bee.dwellDuration = 2.4 + this.rng() * 1.8;
        }
      } else if (bee.state === 'perched') {
        targetX = spot.x + Math.sin(bee.orbitPhase * 0.45) * 0.022;
        targetY = spot.y + Math.sin(bee.orbitPhase * 0.9) * 0.018;
        targetZ = spot.z + Math.cos(bee.orbitPhase * 0.45) * 0.02;
        springK = 14.0;
        damp = 6.8;

        if (bee.stateTime >= bee.dwellDuration) {
          bee.perchIndex = (bee.perchIndex + 1) % bee.perchSpots.length;
          bee.state = 'hovering';
          bee.stateTime = 0;
          bee.dwellDuration = 1.7 + this.rng() * 1.2;
        }
      } else if (bee.state === 'hovering') {
        const microBuzzX = Math.sin(elapsedSec * 19) * 0.014;
        const microBuzzY = Math.cos(elapsedSec * 23) * 0.012;
        targetX = spot.x + Math.cos(bee.orbitPhase) * 0.18 + microBuzzX;
        targetY = spot.y + 0.12 + Math.sin(bee.orbitPhase * 1.6) * 0.09 + microBuzzY;
        targetZ = spot.z + Math.sin(bee.orbitPhase) * 0.14;
        springK = 6.8;
        damp = 3.6;

        if (bee.stateTime >= bee.dwellDuration) {
          bee.state = 'perched';
          bee.stateTime = 0;
          bee.dwellDuration = 2.5 + this.rng() * 2.0;
        }
      } else if (bee.state === 'startled') {
        const drag = Math.exp(-3.1 * safeDt);
        bee.vx *= drag;
        bee.vy *= drag;
        bee.vz *= drag;
        bee.vy += Math.sin(bee.stateTime * 14) * 0.35 * safeDt;
        bee.x += bee.vx * safeDt;
        bee.y += bee.vy * safeDt;
        bee.z += bee.vz * safeDt;

        this.updateBeeOrientation(bee, safeDt, elapsedSec);

        if (emitTrailTick) {
          this.spawnTrailMote(bee, 0.38);
        }

        if (bee.stateTime >= 0.48) {
          bee.perchIndex = (bee.perchIndex + 1) % bee.perchSpots.length;
          bee.state = 'returning';
          bee.stateTime = 0;
        }
        continue;
      } else if (bee.state === 'returning') {
        const arcLift = Math.sin(Math.min(1, bee.stateTime / 0.9) * Math.PI) * 0.16;
        targetX = spot.x;
        targetY = spot.y + arcLift;
        targetZ = spot.z + 0.06;
        springK = 11.5;
        damp = 4.6;

        const dist = Math.hypot(bee.x - spot.x, bee.y - spot.y, bee.z - spot.z);
        if (dist < 0.12 || bee.stateTime > 1.45) {
          bee.state = 'perched';
          bee.stateTime = 0;
          bee.dwellDuration = 2.5 + this.rng() * 1.8;
        }
      }

      bee.vx += ((targetX - bee.x) * springK - bee.vx * damp) * safeDt;
      bee.vy += ((targetY - bee.y) * springK - bee.vy * damp) * safeDt;
      bee.vz += ((targetZ - bee.z) * springK - bee.vz * damp) * safeDt;

      const speed = Math.hypot(bee.vx, bee.vy, bee.vz);
      const maxSpeed = bee.state === 'returning' ? 2.4 : 1.75;
      if (speed > maxSpeed) {
        const s = maxSpeed / speed;
        bee.vx *= s;
        bee.vy *= s;
        bee.vz *= s;
      }

      bee.x += bee.vx * safeDt;
      bee.y += bee.vy * safeDt;
      bee.z += bee.vz * safeDt;

      this.updateBeeOrientation(bee, safeDt, elapsedSec);

      if (emitTrailTick && bee.state !== 'perched' && speed > 0.14) {
        this.spawnTrailMote(bee, 0.36);
      }
    }

    // Update golden pollen trail motes
    for (let i = this.pollen.length - 1; i >= 0; i--) {
      const m = this.pollen[i];
      m.age += safeDt;
      if (m.age >= m.maxAge) {
        this.pollen.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-4.2 * safeDt);
      m.vx *= damp;
      m.vy = m.vy * damp - 0.035 * safeDt;
      m.vz *= damp;
      m.x += m.vx * safeDt;
      m.y += m.vy * safeDt;
      m.z += m.vz * safeDt;
    }
  }

  private triggerDeparture(bee: Bee, elapsedSec: number): void {
    if (this.departTriggeredAt === null) {
      this.departTriggeredAt = elapsedSec;
    }
    bee.state = 'departing';
    bee.stateTime = 0;
    bee.wingFold = 0;
    bee.vx = -0.35;
    bee.vy = 1.25;
    bee.vz = 0.28;
    this.spawnBurstPollen(bee.x, bee.y, bee.z, 12);
  }

  private updateBeeOrientation(bee: Bee, dt: number, elapsedSec: number): void {
    const speedXZ = Math.hypot(bee.vx, bee.vz);
    let targetYaw = bee.yaw;
    let targetPitch = 0.24;
    let targetRoll = 0;

    if (bee.state === 'perched') {
      const toHeartX = ROSE_NECTAR_HEART.x - bee.x;
      const toHeartZ = ROSE_NECTAR_HEART.z - bee.z;
      if (Math.hypot(toHeartX, toHeartZ) > 0.05) {
        targetYaw = Math.atan2(-toHeartZ, toHeartX);
      }
      targetPitch = -0.14 + Math.sin(elapsedSec * 2.6) * 0.055;
      targetRoll = Math.sin(elapsedSec * 1.4) * 0.05;
    } else if (bee.state === 'hovering') {
      const toHeartX = ROSE_NECTAR_HEART.x - bee.x;
      const toHeartZ = ROSE_NECTAR_HEART.z - bee.z;
      const velYaw = speedXZ > 0.1 ? Math.atan2(-bee.vz, bee.vx) : Math.atan2(-toHeartZ, toHeartX);
      const heartYaw = Math.atan2(-toHeartZ, toHeartX);
      const blendToVel = clamp(speedXZ / 0.75, 0.2, 0.75);
      targetYaw = heartYaw + wrapAngleDiff(velYaw, heartYaw) * blendToVel;
      targetPitch = 0.28 + clamp(bee.vy * 0.22, -0.18, 0.28);
    } else {
      if (speedXZ > 0.06) {
        targetYaw = Math.atan2(-bee.vz, bee.vx);
      }
      const climbPitch = clamp(bee.vy / Math.max(0.45, speedXZ + 0.35), -0.42, 0.62);
      targetPitch = (bee.state === 'startled' || bee.state === 'departing' ? 0.34 : 0.16) + climbPitch * 0.55;
    }

    const yawDiff = wrapAngleDiff(targetYaw, bee.yaw);
    const yawRate = bee.state === 'perched' ? 4.8 : bee.state === 'startled' ? 11.0 : 7.5;
    const yawStep = yawDiff * (1 - Math.exp(-yawRate * dt));
    bee.yaw += yawStep;

    if (bee.state !== 'perched') {
      targetRoll = clamp((yawStep / Math.max(0.004, dt)) * 0.14, -0.45, 0.45);
    }

    const attFollow = 1 - Math.exp(-8.5 * dt);
    bee.pitch += (targetPitch - bee.pitch) * attFollow;
    bee.roll += (targetRoll - bee.roll) * attFollow;
  }

  /**
   * Checks whether a screen touch/click hits the active bee.
   * On the 3rd touch, triggers its graceful spiral departure into the aurora!
   */
  tryStartleAt(xPx: number, yPx: number, elapsedSec: number, hitRadiusPx = 56): Bee | null {
    let bestBee: Bee | null = null;
    let bestDistSq = hitRadiusPx * hitRadiusPx;

    for (let i = 0; i < this.bees.length; i++) {
      const bee = this.bees[i];
      if (!bee.visible || bee.state === 'waiting' || bee.state === 'departing' || bee.state === 'gone') {
        continue;
      }
      const dx = xPx - bee.screenX;
      const dy = yPx - bee.screenY;
      const dSq = dx * dx + dy * dy;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        bestBee = bee;
      }
    }

    if (!bestBee) return null;
    if (elapsedSec - bestBee.lastStartleTime < 0.28) return null;

    this.startleBee(bestBee, elapsedSec);
    return bestBee;
  }

  /**
   * Startles the active bee regardless of screen coordinates (used for phone-shake gestures).
   * Counts toward the exact same 3-touch farewell trigger as tapping directly on the bee!
   */
  tryStartleAny(elapsedSec: number): Bee | null {
    for (let i = 0; i < this.bees.length; i++) {
      const bee = this.bees[i];
      if (!bee.visible || bee.state === 'waiting' || bee.state === 'departing' || bee.state === 'gone') {
        continue;
      }
      if (elapsedSec - bee.lastStartleTime < 0.28) return null;
      this.startleBee(bee, elapsedSec);
      return bee;
    }
    return null;
  }

  startleBee(bee: Bee, elapsedSec: number): void {
    bee.lastStartleTime = elapsedSec;
    bee.touchCount += 1;

    if (bee.touchCount >= BEE_FAREWELL_TOUCHES) {
      this.triggerDeparture(bee, elapsedSec);
      return;
    }

    bee.state = 'startled';
    bee.stateTime = 0;
    bee.wingFold = 0;

    let dx = bee.x;
    let dy = bee.y - 0.95;
    let dz = bee.z + 0.12;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.08) {
      dx = -0.55;
      dy = 0.78;
      dz = 0.35;
    } else {
      dx /= len;
      dy /= len;
      dz /= len;
    }

    const edgeDampX = Math.abs(bee.x) > 0.65 ? 0.42 : 0.78;
    const burstSpeed = 1.85 + this.rng() * 0.35;
    bee.vx = dx * burstSpeed * edgeDampX + (this.rng() - 0.5) * 0.3;
    bee.vy = Math.abs(dy) * burstSpeed * 0.55 + 0.85;
    bee.vz = Math.max(0.28, dz) * burstSpeed * 0.65;

    this.spawnBurstPollen(bee.x, bee.y, bee.z, 7);
  }

  /**
   * Projects and ray-casts the HD 3D anatomical honeybee, its 6 articulated legs,
   * elbowed L-shaped antennae, veined translucent wings, and golden pollen trail
   * into `grid` (either the main GridBuffer or the dedicated 4.2px micro-ASCII overlay!).
   */
  rasterize(
    grid: GridBuffer,
    zBuffer: Float32Array,
    proj: BeeProjectionContext,
    transparentOverlay = false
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
    const ahx = proj.ahx ?? -0.41;
    const ahy = proj.ahy ?? 0.39;
    const ahz = proj.ahz ?? 0.82;

    const ptrLx = proj.ptrLx ?? 0;
    const ptrLy = proj.ptrLy ?? 0;
    const ptrLz = proj.ptrLz ?? 1;
    const phx = proj.phx ?? 0;
    const phy = proj.phy ?? 0;
    const phz = proj.phz ?? 1;
    const ptrStr = proj.pointerLightStrength ?? 0;
    const auroraPhase = proj.auroraPhase ?? 0.5;

    const aurColR = 72 + auroraPhase * 104;
    const aurColG = 214 - auroraPhase * 68;
    const aurColB = 186 + auroraPhase * 54;

    // 1. Short glowing golden pollen trail behind the bee
    for (let i = 0; i < this.pollen.length; i++) {
      const m = this.pollen[i];
      const p = this.projectPoint(m.x, m.y, m.z, proj);
      if (p.z2 > proj.cameraDist - 0.85) continue;

      const col = Math.floor(p.screenX / cellW);
      const row = Math.floor(p.screenY / cellH);
      if (col < 0 || col >= cols || row < 0 || row >= rows) continue;

      const idx = row * cols + col;
      if (p.z2 + 0.12 <= zBuffer[idx]) continue;

      const life = 1 - m.age / m.maxAge;
      if (life < 0.14) continue;

      zBuffer[idx] = p.z2 + 0.12;
      glyphIdx[idx] = life > 0.72 ? GLYPH.STAR : life > 0.42 ? GLYPH.APOS : GLYPH.DOT;

      const o = idx * 4;
      const glow = 0.28 + 0.72 * life;
      if (m.tint === 0) {
        rgba[o] = clamp(Math.round(248 * glow + 10), 0, 252);
        rgba[o + 1] = clamp(Math.round(194 * glow + 8), 0, 224);
        rgba[o + 2] = clamp(Math.round(44 * glow + 6), 0, 96);
      } else if (m.tint === 1) {
        rgba[o] = clamp(Math.round(240 * glow + 10), 0, 248);
        rgba[o + 1] = clamp(Math.round(150 * glow + 8), 0, 195);
        rgba[o + 2] = clamp(Math.round(34 * glow + 6), 0, 82);
      } else {
        rgba[o] = clamp(Math.round(168 * glow + 14), 0, 220);
        rgba[o + 1] = clamp(Math.round(234 * glow + 12), 0, 248);
        rgba[o + 2] = clamp(Math.round(246 * glow + 10), 0, 255);
      }
      rgba[o + 3] = 255;
    }

    // 2. Render active bee
    const activeBees = this.bees.filter((b) => b.visible && b.state !== 'waiting' && b.state !== 'gone');
    for (let i = 0; i < activeBees.length; i++) {
      const bee = activeBees[i];
      const p = this.projectPoint(bee.x, bee.y, bee.z, proj);
      bee.screenX = p.screenX;
      bee.screenY = p.screenY;
      bee.screenZ = p.z2;
    }

    const rampMax = REALISTIC_RAMP.length - 1;

    for (let bIdx = 0; bIdx < activeBees.length; bIdx++) {
      const bee = activeBees[bIdx];
      if (bee.screenZ > proj.cameraDist - 0.9) continue;

      const cy = Math.cos(bee.yaw);
      const sy = Math.sin(bee.yaw);
      const cp = Math.cos(bee.pitch);
      const sp = Math.sin(bee.pitch);
      const cr = Math.cos(bee.roll);
      const sr = Math.sin(bee.roll);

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

      const cView = this.toViewPoint(bee.x, bee.y, bee.z, proj);
      const F = this.toViewDir(fLocX, fLocY, fLocZ, proj);
      const U = this.toViewDir(uLocX, uLocY, uLocZ, proj);
      const R = this.toViewDir(rLocX, rLocY, rLocZ, proj);

      bee.facingRight = F.x >= 0;

      // 4 veined translucent iridescent 3D wings + motion-blur echo in flight
      const fold = bee.wingFold;
      const flyFactor = 1 - fold;
      const sweepFore = 0.34 + fold * 0.94;
      const sweepHind = 0.64 + fold * 0.72;
      const primaryOsc = Math.sin(bee.wingPhase);
      const secondaryOsc = Math.sin(bee.wingPhase + 1.55);
      const flapPrimary = fold * 0.18 + flyFactor * (0.66 + 0.44 * primaryOsc) + fold * 0.025 * primaryOsc;
      const flapEcho = 0.42 + 0.32 * secondaryOsc;
      const twistFore = flyFactor * 0.24 * Math.cos(bee.wingPhase);

      const wings: WingSpec[] = [
        buildWingSpec(-1, flapPrimary, sweepFore, twistFore, 0.285, 0.102, 1.0, 0.054),
        buildWingSpec(1, flapPrimary, sweepFore, -twistFore, 0.285, 0.102, 1.0, 0.054),
        buildWingSpec(-1, Math.max(0.08, flapPrimary * 0.72), sweepHind, twistFore * 0.55, 0.195, 0.078, 0.82, 0.024),
        buildWingSpec(1, Math.max(0.08, flapPrimary * 0.72), sweepHind, -twistFore * 0.55, 0.195, 0.078, 0.82, 0.024),
      ];
      if (flyFactor > 0.32) {
        const echoAlpha = 0.54 * flyFactor;
        wings.push(
          buildWingSpec(-1, flapEcho, sweepFore + 0.1, -twistFore * 0.72, 0.265, 0.095, echoAlpha, 0.05),
          buildWingSpec(1, flapEcho, sweepFore + 0.1, twistFore * 0.72, 0.265, 0.095, echoAlpha, 0.05)
        );
      }

      const invZ = 1 / Math.max(0.9, proj.cameraDist - cView.z);
      const boundRadiusPx = 0.46 * bee.scale * proj.fovScale * invZ;
      const minCol = Math.max(0, Math.floor((bee.screenX - boundRadiusPx) / cellW) - 1);
      const maxCol = Math.min(cols - 1, Math.ceil((bee.screenX + boundRadiusPx) / cellW) + 1);
      const minRow = Math.max(0, Math.floor((bee.screenY - boundRadiusPx) / cellH) - 1);
      const maxRow = Math.min(rows - 1, Math.ceil((bee.screenY + boundRadiusPx) / cellH) + 1);

      const ocX = -cView.x;
      const ocY = -cView.y;
      const ocZ = proj.cameraDist - cView.z;

      const invScale = 1 / bee.scale;
      const roBaseX = (ocX * F.x + ocY * F.y + ocZ * F.z) * invScale;
      const roBaseY = (ocX * U.x + ocY * U.y + ocZ * U.z) * invScale;
      const roBaseZ = (ocX * R.x + ocY * R.y + ocZ * R.z) * invScale;

      const zBias = 0.18 + fold * 0.08;
      const wingTintA = [138, 236, 252];
      const wingTintB = [214, 226, 254];

      for (let row = minRow; row <= maxRow; row++) {
        const rowOff = row * cols;

        for (let col = minCol; col <= maxCol; col++) {
          const idx = rowOff + col;
          const px = (col + 0.5) * cellW;
          const dRawX = (px - proj.centerX) / proj.fovScale;

          let bodyHits = 0;
          let bestBodyZ = -1e9;
          let accR = 0;
          let accG = 0;
          let accB = 0;
          let accLum = 0;
          let dominantPart: BeeBodyPart = BeeBodyPart.None;
          let dominantGold = 0;

          let wingAlphaMax = 0;
          let wingBestZ = -1e9;
          let wingBestR = 0;
          let wingBestG = 0;
          let wingBestB = 0;
          let wingVeinStrength = 0;
          let wingSlopeX = 0;
          let wingSlopeY = 0;

          for (let sub = 0; sub < 2; sub++) {
            const py = (row + (sub === 0 ? 0.28 : 0.72)) * cellH;
            const dRawY = -(py - proj.centerY) / proj.fovScale;
            const dRawZ = -1;
            const dInvLen = 1 / Math.hypot(dRawX, dRawY, dRawZ);
            const dvx = dRawX * dInvLen;
            const dvy = dRawY * dInvLen;
            const dvz = dRawZ * dInvLen;

            const rdx = dvx * F.x + dvy * F.y + dvz * F.z;
            const rdy = dvx * U.x + dvy * U.y + dvz * U.z;
            const rdz = dvx * R.x + dvy * R.y + dvz * R.z;

            const hit = this.scratchHit;
            hit.t = 1e9;
            hit.part = BeeBodyPart.None;

            intersectEllipsoid(roBaseX, roBaseY, roBaseZ, rdx, rdy, rdz, ABD_SEG_1.cx, ABD_SEG_1.cy, ABD_SEG_1.cz, ABD_SEG_1.irx, ABD_SEG_1.iry, ABD_SEG_1.irz, BeeBodyPart.Abdomen, hit);
            intersectEllipsoid(roBaseX, roBaseY, roBaseZ, rdx, rdy, rdz, ABD_SEG_2.cx, ABD_SEG_2.cy, ABD_SEG_2.cz, ABD_SEG_2.irx, ABD_SEG_2.iry, ABD_SEG_2.irz, BeeBodyPart.Abdomen, hit);
            intersectEllipsoid(roBaseX, roBaseY, roBaseZ, rdx, rdy, rdz, ABD_SEG_3.cx, ABD_SEG_3.cy, ABD_SEG_3.cz, ABD_SEG_3.irx, ABD_SEG_3.iry, ABD_SEG_3.irz, BeeBodyPart.Abdomen, hit);
            intersectEllipsoid(roBaseX, roBaseY, roBaseZ, rdx, rdy, rdz, ABD_SEG_4.cx, ABD_SEG_4.cy, ABD_SEG_4.cz, ABD_SEG_4.irx, ABD_SEG_4.iry, ABD_SEG_4.irz, BeeBodyPart.Abdomen, hit);
            intersectEllipsoid(roBaseX, roBaseY, roBaseZ, rdx, rdy, rdz, ABD_TIP.cx, ABD_TIP.cy, ABD_TIP.cz, ABD_TIP.irx, ABD_TIP.iry, ABD_TIP.irz, BeeBodyPart.Abdomen, hit);
            intersectEllipsoid(roBaseX, roBaseY, roBaseZ, rdx, rdy, rdz, THORAX.cx, THORAX.cy, THORAX.cz, THORAX.irx, THORAX.iry, THORAX.irz, BeeBodyPart.Thorax, hit);
            intersectEllipsoid(roBaseX, roBaseY, roBaseZ, rdx, rdy, rdz, HEAD.cx, HEAD.cy, HEAD.cz, HEAD.irx, HEAD.iry, HEAD.irz, BeeBodyPart.Head, hit);
            intersectEllipsoid(roBaseX, roBaseY, roBaseZ, rdx, rdy, rdz, EYE_L.cx, EYE_L.cy, EYE_L.cz, EYE_L.irx, EYE_L.iry, EYE_L.irz, BeeBodyPart.Eye, hit);
            intersectEllipsoid(roBaseX, roBaseY, roBaseZ, rdx, rdy, rdz, EYE_R.cx, EYE_R.cy, EYE_R.cz, EYE_R.irx, EYE_R.iry, EYE_R.irz, BeeBodyPart.Eye, hit);
            intersectEllipsoid(roBaseX, roBaseY, roBaseZ, rdx, rdy, rdz, POLLEN_L.cx, POLLEN_L.cy, POLLEN_L.cz, POLLEN_L.irx, POLLEN_L.iry, POLLEN_L.irz, BeeBodyPart.PollenBasket, hit);
            intersectEllipsoid(roBaseX, roBaseY, roBaseZ, rdx, rdy, rdz, POLLEN_R.cx, POLLEN_R.cy, POLLEN_R.cz, POLLEN_R.irx, POLLEN_R.iry, POLLEN_R.irz, BeeBodyPart.PollenBasket, hit);

            const hitPart = hit.part as BeeBodyPart;
            let subBodyZ = -1e9;
            if (hitPart !== BeeBodyPart.None) {
              const worldT = hit.t * bee.scale;
              const viewZ = proj.cameraDist + dvz * worldT + zBias;
              subBodyZ = viewZ;

              if (viewZ > zBuffer[idx]) {
                const vnx = hit.nx * F.x + hit.ny * U.x + hit.nz * R.x;
                const vny = hit.nx * F.y + hit.ny * U.y + hit.nz * R.y;
                const vnz = hit.nx * F.z + hit.ny * U.z + hit.nz * R.z;

                const ndotlKey = Math.max(0, vnx * keyLx + vny * keyLy + vnz * keyLz);
                const wrapKey = Math.max(0, (vnx * keyLx + vny * keyLy + vnz * keyLz + 0.34) / 1.34);
                const ndothKey = Math.max(0, vnx * hx + vny * hy + vnz * hz);

                const ndotlAur = Math.max(0, vnx * aurLx + vny * aurLy + vnz * aurLz);
                const ndothAur = Math.max(0, vnx * ahx + vny * ahy + vnz * ahz);
                const touchDiff =
                  ptrStr > 0.01 ? Math.max(0, vnx * ptrLx + vny * ptrLy + vnz * ptrLz) * ptrStr : 0;
                const touchSpec =
                  ptrStr > 0.01 ? Math.pow(Math.max(0, vnx * phx + vny * phy + vnz * phz), 16) * ptrStr : 0;

                const fresnel = Math.pow(clamp(1 - Math.abs(vnz), 0, 1), 2.0);
                const aurRim = ndotlAur * 0.48 + fresnel * 0.55;

                let sr = 0;
                let sg = 0;
                let sb = 0;
                let slum = 0.5;

                if (hitPart === BeeBodyPart.Abdomen) {
                  // 4 crisp golden tergite bands + glossy obsidian-espresso chitin stripes + dark pointed stinger tip
                  const uAbd = clamp((-hit.lx - 0.002) / 0.255, 0, 1);
                  const stripeSignal = Math.cos(uAbd * Math.PI * 6.8 - 0.3) + 0.14;
                  const tipDark = 1 - smoothstep(0.82, 0.94, uAbd);
                  const goldMask = smoothstep(-0.1, 0.12, stripeSignal) * tipDark;

                  const lightGold = 0.72 + 0.36 * wrapKey + touchDiff * 0.2;
                  const goldSpec = Math.pow(ndothKey, 14) * 0.28 + touchSpec * 0.18;
                  const gR = 248 * lightGold + goldSpec * 86 + fresnel * 24;
                  const gG = 186 * lightGold + goldSpec * 64 + fresnel * 18;
                  const gB = 18 * lightGold + goldSpec * 18 + aurRim * 12;

                  const chitinLight = 0.4 + 0.56 * wrapKey + touchDiff * 0.24;
                  const chitinSpec = Math.pow(ndothKey, 24) * 0.78 + Math.pow(ndothAur, 14) * 0.34 + touchSpec * 0.42;
                  const dR = 54 * chitinLight + chitinSpec * 134 + aurRim * aurColR * 0.16;
                  const dG = 32 * chitinLight + chitinSpec * 102 + aurRim * aurColG * 0.15;
                  const dB = 18 * chitinLight + chitinSpec * 72 + aurRim * aurColB * 0.18;

                  sr = dR + (gR - dR) * goldMask;
                  sg = dG + (gG - dG) * goldMask;
                  sb = dB + (gB - dB) * goldMask;

                  const goldLum = 0.56 + wrapKey * 0.34 + ndotlKey * 0.12 + goldSpec * 0.14;
                  const darkLum = 0.24 + wrapKey * 0.2 + chitinSpec * 0.38 + fresnel * 0.12;
                  slum = darkLum + (goldLum - darkLum) * goldMask;
                  dominantGold += goldMask;
                } else if (hitPart === BeeBodyPart.Thorax) {
                  const scutum = Math.exp(-Math.pow((hit.lx - 0.056) / 0.032, 2)) * clamp(hit.ly / 0.06, 0, 1) * 0.34;
                  const fuzzFill = 0.74 + 0.34 * wrapKey + fresnel * 0.28 + touchDiff * 0.18;
                  const furSpec = Math.pow(ndothKey, 9) * 0.2;

                  sr = (246 - scutum * 86) * fuzzFill + furSpec * 78 + aurRim * aurColR * 0.06;
                  sg = (186 - scutum * 82) * fuzzFill + furSpec * 62 + aurRim * aurColG * 0.06;
                  sb = (22 - scutum * 6) * fuzzFill + furSpec * 18 + aurRim * aurColB * 0.08;
                  slum = clamp(0.58 + wrapKey * 0.28 + fresnel * 0.18 + furSpec * 0.14, 0.44, 0.94);
                  dominantGold += 1;
                } else if (hitPart === BeeBodyPart.Eye) {
                  const eyeSpec = Math.pow(ndothKey, 30) * 1.25 + touchSpec * 0.5;
                  sr = 36 + eyeSpec * 204 + aurRim * aurColR * 0.16;
                  sg = 28 + eyeSpec * 198 + aurRim * aurColG * 0.2;
                  sb = 26 + eyeSpec * 214 + aurRim * aurColB * 0.24;
                  slum = clamp(0.32 + eyeSpec * 0.65, 0.28, 0.96);
                } else if (hitPart === BeeBodyPart.Head) {
                  const headLight = 0.38 + 0.52 * wrapKey + touchDiff * 0.22;
                  const headSpec = Math.pow(ndothKey, 22) * 0.7 + touchSpec * 0.4;
                  sr = 58 * headLight + headSpec * 145 + aurRim * aurColR * 0.14;
                  sg = 38 * headLight + headSpec * 124 + aurRim * aurColG * 0.16;
                  sb = 24 * headLight + headSpec * 102 + aurRim * aurColB * 0.2;
                  slum = clamp(0.28 + headLight * 0.26 + headSpec * 0.42, 0.24, 0.88);
                } else {
                  const pLight = 0.78 + 0.26 * wrapKey;
                  sr = 252 * pLight;
                  sg = 216 * pLight;
                  sb = 44 * pLight;
                  slum = clamp(0.8 + wrapKey * 0.16, 0.72, 0.95);
                  dominantGold += 1;
                }

                bodyHits++;
                if (viewZ > bestBodyZ) {
                  bestBodyZ = viewZ;
                  dominantPart = hitPart;
                }
                accR += sr;
                accG += sg;
                accB += sb;
                accLum += slum;
              }
            }

            // Intersect veined translucent iridescent 3D wings
            const frontBarrierZ = Math.max(zBuffer[idx], subBodyZ);
            for (let wIdx = 0; wIdx < wings.length; wIdx++) {
              const w = wings[wIdx];
              const denom = rdx * w.nX + rdy * w.nY + rdz * w.nZ;
              if (Math.abs(denom) < 0.04) continue;

              const tW = ((w.hx - roBaseX) * w.nX + (w.hy - roBaseY) * w.nY + (w.hz - roBaseZ) * w.nZ) / denom;
              if (tW <= 0.05) continue;

              const wingViewZ = proj.cameraDist + dvz * (tW * bee.scale) + zBias + 0.02;
              if (wingViewZ <= frontBarrierZ) continue;

              const wx = roBaseX + rdx * tW - w.hx;
              const wy = roBaseY + rdy * tW - w.hy;
              const wz = roBaseZ + rdz * tW - w.hz;

              const wu = (wx * w.lenX + wy * w.lenY + wz * w.lenZ) / w.length;
              if (wu < 0.03 || wu > 1.0) continue;

              const wv = (wx * w.chX + wy * w.chY + wz * w.chZ) / w.width;
              const env = Math.sin(Math.pow(wu, 0.7) * Math.PI);
              const leadEdge = -0.34 * env;
              const trailEdge = 0.86 * env;
              if (wv < leadEdge || wv > trailEdge) continue;

              const normW = (wv - leadEdge) / Math.max(0.08, trailEdge - leadEdge);
              const costa = Math.exp(-Math.pow(normW / 0.16, 2));
              const radialVein =
                Math.exp(-Math.pow(Math.abs(Math.sin((normW * 3.1 - wu * 0.9) * Math.PI)) / 0.14, 2)) *
                0.45 *
                (1 - wu * 0.4);
              const crossVein = Math.exp(-Math.pow(Math.abs(wu - 0.56) / 0.05, 2)) * 0.35;
              const outerRim = smoothstep(0.78, 1.0, wu) * 0.55;
              const veinVal = Math.max(costa, radialVein, crossVein, outerRim);

              let wvnx = w.nX * F.x + w.nY * U.x + w.nZ * R.x;
              let wvny = w.nX * F.y + w.nY * U.y + w.nZ * R.y;
              let wvnz = w.nX * F.z + w.nY * U.z + w.nZ * R.z;
              if (wvnz < 0) {
                wvnx = -wvnx;
                wvny = -wvny;
                wvnz = -wvnz;
              }
              const wSpec = Math.pow(Math.max(0, wvnx * hx + wvny * hy + wvnz * hz), 8);
              const wAur = Math.max(0, wvnx * aurLx + wvny * aurLy + wvnz * aurLz);

              const iridMix = clamp(0.22 + costa * 0.35 + outerRim * 0.4 + auroraPhase * 0.2, 0, 1);
              const wR = wingTintA[0] * (1 - iridMix) + wingTintB[0] * iridMix + veinVal * 48 + wSpec * 40 + wAur * 18;
              const wG = wingTintA[1] * (1 - iridMix) + wingTintB[1] * iridMix + veinVal * 44 + wSpec * 38 + wAur * 24;
              const wB = wingTintA[2] * (1 - iridMix) + wingTintB[2] * iridMix + veinVal * 40 + wSpec * 36 + wAur * 26;

              const baseAlpha = (0.22 + veinVal * 0.52 + wSpec * 0.14) * w.opacityScale;

              if (baseAlpha > wingAlphaMax) {
                wingAlphaMax = baseAlpha;
                wingBestZ = wingViewZ;
                wingBestR = wR;
                wingBestG = wG;
                wingBestB = wB;
                wingVeinStrength = veinVal;
                wingSlopeX = w.lenX * F.x + w.lenY * U.x + w.lenZ * R.x;
                wingSlopeY = w.lenX * F.y + w.lenY * U.y + w.lenZ * R.y;
              }
            }
          }

          if (bodyHits > 0) {
            const invHits = 1 / bodyHits;
            const coverage = bodyHits * 0.5;
            const finalR = clamp(Math.round(accR * invHits), 0, 248);
            const finalG = clamp(Math.round(accG * invHits), 0, 224);
            const finalB = clamp(Math.round(accB * invHits), 0, 200);
            const finalLum = clamp(accLum * invHits * (0.62 + 0.38 * coverage), 0.18, 0.94);

            zBuffer[idx] = bestBodyZ;
            let glyph: number;
            if (dominantPart === BeeBodyPart.Eye) {
              glyph = finalLum > 0.55 ? GLYPH.UPPER_O : GLYPH.LOWER_O;
            } else if (dominantPart === BeeBodyPart.Head) {
              glyph = coverage < 0.75 ? GLYPH.LOWER_C : GLYPH.LOWER_O;
            } else if (dominantPart === BeeBodyPart.PollenBasket) {
              glyph = GLYPH.AT;
            } else if (dominantPart === BeeBodyPart.Thorax) {
              glyph = coverage < 0.75 ? GLYPH.TILDE : finalLum > 0.74 ? GLYPH.PERCENT : GLYPH.STAR;
            } else if (dominantPart === BeeBodyPart.Abdomen) {
              const isGold = dominantGold * invHits > 0.5;
              if (coverage < 0.75) {
                glyph = isGold ? GLYPH.TILDE : GLYPH.DASH;
              } else if (isGold) {
                glyph = finalLum > 0.76 ? GLYPH.PERCENT : finalLum > 0.6 ? GLYPH.EQ : GLYPH.PLUS;
              } else {
                glyph = finalLum > 0.42 ? GLYPH.HASH : GLYPH.EQ;
              }
            } else {
              const gIdx = Math.min(rampMax, Math.max(0, Math.floor(finalLum * (rampMax + 0.25))));
              glyph = REALISTIC_RAMP[gIdx];
            }

            glyphIdx[idx] = glyph;
            const o = idx * 4;
            rgba[o] = finalR;
            rgba[o + 1] = finalG;
            rgba[o + 2] = finalB;
            rgba[o + 3] = 255;
          }

          if (wingAlphaMax > 0.12 && wingBestZ > (bodyHits > 0 ? bestBodyZ : zBuffer[idx])) {
            const alpha = clamp(wingAlphaMax, 0, 0.82);
            const o = idx * 4;
            const bgGlyph = glyphIdx[idx];

            if (transparentOverlay && bgGlyph === GLYPH.SPACE) {
              // Dedicated micro-ASCII overlay layer: real alpha channel lets WebGL2 blend gossamer wings over the 7.5px rose!
              rgba[o] = clamp(Math.round(wingBestR), 0, 245);
              rgba[o + 1] = clamp(Math.round(wingBestG), 0, 250);
              rgba[o + 2] = clamp(Math.round(wingBestB), 0, 255);
              rgba[o + 3] = clamp(Math.round(alpha * 255), 38, 228);

              if (wingVeinStrength > 0.48) {
                const diag = wingSlopeX * wingSlopeY;
                glyphIdx[idx] = Math.abs(wingSlopeY) < 0.22 ? GLYPH.TILDE : diag > 0 ? GLYPH.SLASH : GLYPH.BSLASH;
              } else if (alpha > 0.32) {
                glyphIdx[idx] = GLYPH.COLON;
              } else if (alpha > 0.2) {
                glyphIdx[idx] = GLYPH.APOS;
              } else {
                glyphIdx[idx] = GLYPH.DOT;
              }
            } else if (bgGlyph === GLYPH.SPACE) {
              rgba[o] = clamp(Math.round(rgba[o] + wingBestR * alpha), 0, 245);
              rgba[o + 1] = clamp(Math.round(rgba[o + 1] + wingBestG * alpha), 0, 250);
              rgba[o + 2] = clamp(Math.round(rgba[o + 2] + wingBestB * alpha), 0, 255);
              rgba[o + 3] = 255;

              if (wingVeinStrength > 0.48) {
                const diag = wingSlopeX * wingSlopeY;
                glyphIdx[idx] = Math.abs(wingSlopeY) < 0.22 ? GLYPH.TILDE : diag > 0 ? GLYPH.SLASH : GLYPH.BSLASH;
              } else if (alpha > 0.32) {
                glyphIdx[idx] = GLYPH.COLON;
              } else if (alpha > 0.2) {
                glyphIdx[idx] = GLYPH.APOS;
              } else {
                glyphIdx[idx] = GLYPH.DOT;
              }
            } else {
              const overOwnBody = bodyHits > 0;
              const bgKeep = overOwnBody ? 1 - alpha * 0.16 : 1 - alpha * 0.42;
              const wingAdd = overOwnBody ? alpha * 0.28 : alpha * 0.76;
              rgba[o] = clamp(Math.round(rgba[o] * bgKeep + wingBestR * wingAdd), 0, 246);
              rgba[o + 1] = clamp(Math.round(rgba[o + 1] * bgKeep + wingBestG * wingAdd), 0, 250);
              rgba[o + 2] = clamp(Math.round(rgba[o + 2] * bgKeep + wingBestB * wingAdd), 0, 255);
              rgba[o + 3] = 255;

              if (wingVeinStrength > 0.54 && !overOwnBody) {
                const diag = wingSlopeX * wingSlopeY;
                glyphIdx[idx] = Math.abs(wingSlopeY) < 0.22 ? GLYPH.TILDE : diag > 0 ? GLYPH.SLASH : GLYPH.BSLASH;
              }
            }
          }
        }
      }

      // 3. Two elbowed L-shaped 3D antennae + 6 articulated jointed 3D legs!
      this.rasterizeArticulatedAppendages(bee, cView, F, U, R, zBias, grid, zBuffer, proj);
    }
  }

  private rasterizeArticulatedAppendages(
    bee: Bee,
    cView: Vec3,
    F: Vec3,
    U: Vec3,
    R: Vec3,
    zBias: number,
    grid: GridBuffer,
    zBuffer: Float32Array,
    proj: BeeProjectionContext
  ): void {
    const { cols, rows, cellW, cellH, glyphIdx, rgba } = grid;
    const s = bee.scale;

    const drawSeg = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      r: number,
      g: number,
      b: number,
      biasOff: number
    ) => {
      const dLx = x1 - x0;
      const dLy = y1 - y0;
      const dLz = z1 - z0;
      const svx = dLx * F.x + dLy * U.x + dLz * R.x;
      const svy = dLx * F.y + dLy * U.y + dLz * R.y;
      let strokeGlyph: number = GLYPH.COLON;
      if (Math.abs(svx) > Math.abs(svy) * 1.6) strokeGlyph = GLYPH.DASH;
      else if (Math.abs(svy) > Math.abs(svx) * 1.6) strokeGlyph = GLYPH.PIPE;
      else strokeGlyph = svx * svy > 0 ? GLYPH.SLASH : GLYPH.BSLASH;

      const steps = 4;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const lx = (x0 + dLx * t) * s;
        const ly = (y0 + dLy * t) * s;
        const lz = (z0 + dLz * t) * s;
        const vx = cView.x + lx * F.x + ly * U.x + lz * R.x;
        const vy = cView.y + lx * F.y + ly * U.y + lz * R.y;
        const vz = cView.z + lx * F.z + ly * U.z + lz * R.z;
        if (vz > proj.cameraDist - 0.85) continue;
        const invZ = 1 / Math.max(0.9, proj.cameraDist - vz);
        const col = Math.floor((proj.centerX + vx * proj.fovScale * invZ) / cellW);
        const row = Math.floor((proj.centerY - vy * proj.fovScale * invZ) / cellH);
        if (col < 0 || col >= cols || row < 0 || row >= rows) continue;
        const idx = row * cols + col;
        const ptZ = vz + zBias + biasOff;
        if (ptZ <= zBuffer[idx]) continue;
        zBuffer[idx] = ptZ;
        glyphIdx[idx] = strokeGlyph;
        const o = idx * 4;
        rgba[o] = r;
        rgba[o + 1] = g;
        rgba[o + 2] = b;
        rgba[o + 3] = 255;
      }
    };

    const legSpread = bee.wingFold > 0.5 ? 0.85 : 1.05;
    for (let side = -1; side <= 1; side += 2) {
      // Elbowed L-shaped antennae (scape -> elbow -> flagellum)
      drawSeg(0.175, 0.015, side * 0.018, 0.218, 0.044, side * 0.042, 168, 122, 68, 0);
      drawSeg(0.218, 0.044, side * 0.042, 0.258, 0.022, side * 0.072, 192, 144, 82, 0);

      // Front leg (femur -> tibia/tarsus)
      drawSeg(0.088, -0.026, side * 0.036, 0.115, -0.068 * legSpread, side * 0.064, 132, 92, 48, -0.02);
      drawSeg(0.115, -0.068 * legSpread, side * 0.064, 0.138, -0.102 * legSpread, side * 0.072, 154, 108, 54, -0.02);

      // Middle leg
      drawSeg(0.044, -0.034, side * 0.042, 0.036, -0.082 * legSpread, side * 0.072, 128, 88, 46, -0.02);
      drawSeg(0.036, -0.082 * legSpread, side * 0.072, 0.022, -0.122 * legSpread, side * 0.068, 152, 108, 54, -0.02);

      // Hind leg (draped with golden pollen sheen)
      drawSeg(0.008, -0.034, side * 0.042, -0.028, -0.088 * legSpread, side * 0.062, 196, 152, 46, -0.02);
      drawSeg(-0.028, -0.088 * legSpread, side * 0.062, -0.068, -0.132 * legSpread, side * 0.056, 224, 178, 54, -0.02);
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

  private spawnTrailMote(bee: Bee, baseLifeSec: number): void {
    if (this.pollen.length >= MAX_POLLEN) {
      this.pollen.shift();
    }
    const cy = Math.cos(bee.yaw);
    const sy = Math.sin(bee.yaw);
    const cp = Math.cos(bee.pitch);
    const sp = Math.sin(bee.pitch);
    const tailDist = 0.2 * bee.scale;
    const tx = bee.x - cy * cp * tailDist;
    const ty = bee.y - sp * tailDist;
    const tz = bee.z + sy * cp * tailDist;

    this.pollen.push({
      x: tx + (this.rng() - 0.5) * 0.024,
      y: ty + (this.rng() - 0.5) * 0.022,
      z: tz + (this.rng() - 0.5) * 0.024,
      vx: -bee.vx * 0.06 + (this.rng() - 0.5) * 0.07,
      vy: -bee.vy * 0.06 + (this.rng() - 0.35) * 0.06,
      vz: -bee.vz * 0.06 + (this.rng() - 0.5) * 0.07,
      age: 0,
      maxAge: baseLifeSec + this.rng() * 0.14,
      tint: this.rng() < 0.22 ? 2 : this.rng() < 0.65 ? 0 : 1,
    });
  }

  private spawnBurstPollen(x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.pollen.length >= MAX_POLLEN) {
        this.pollen.shift();
      }
      this.pollen.push({
        x: x + (this.rng() - 0.5) * 0.06,
        y: y + (this.rng() - 0.5) * 0.05,
        z: z + (this.rng() - 0.5) * 0.06,
        vx: (this.rng() - 0.5) * 0.32,
        vy: (this.rng() - 0.25) * 0.26,
        vz: (this.rng() - 0.5) * 0.3,
        age: 0,
        maxAge: 0.28 + this.rng() * 0.18,
        tint: i % 3 === 0 ? 2 : i % 2,
      });
    }
  }
}
