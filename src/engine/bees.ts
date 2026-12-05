import { GLYPH } from './palette';
import type { GridBuffer } from './types';

export const MAX_BEES = 3;

export type BeeState = 'waiting' | 'approaching' | 'hovering' | 'perched' | 'startled' | 'returning';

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

  // 3D position & velocity in rose-local space
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;

  // Perch / hover anchors right on the sculpted rose petals
  readonly perchSpots: readonly Vec3[];
  perchIndex: number;
  orbitPhase: number;
  orbitSpeed: number;
  wingPhase: number;
  wingSpeed: number;
  facingRight: boolean;

  // Subtle individual color personality (0 = honey-aqua, 1 = marigold-lavender, 2 = nectar-mint)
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

interface SpriteCell {
  dx: number;
  dy: number;
  glyph: number;
  r: number;
  g: number;
  b: number;
}

const MAX_POLLEN = 72;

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
 * Manages up to 3 intricately detailed 3D ASCII honeybees that arrive a few seconds
 * after the rose blooms, visit and perch on its petals, gently detach when touched,
 * and immediately return to the rose.
 */
export class RoseBeesSimulation {
  readonly bees: Bee[];
  readonly pollen: PollenMote[] = [];
  private rng: () => number;
  private pollenTimer = 0;

  constructor(seed = 9042) {
    this.rng = createRng(seed);

    // 3 distinct bees arriving staggered after the rose finishes blooming (~5.4s):
    // Positioned cleanly on the outer curled petal rims & sunlit rose crown so every bee is
    // 100% crisp, detailed, and never buried inside the petals!
    this.bees = [
      {
        id: 0,
        state: 'waiting',
        spawnDelaySec: 6.6,
        stateTime: 0,
        dwellDuration: 3.1,
        x: -2.25,
        y: 2.05,
        z: 0.95,
        vx: 0,
        vy: 0,
        vz: 0,
        perchSpots: [
          { x: -0.74, y: 1.36, z: 0.58 },
          { x: -0.52, y: 1.54, z: 0.44 },
          { x: -0.82, y: 1.14, z: 0.66 },
        ],
        perchIndex: 0,
        orbitPhase: 0.4,
        orbitSpeed: 2.3,
        wingPhase: 0,
        wingSpeed: 31,
        facingRight: true,
        variant: 0,
        screenX: -999,
        screenY: -999,
        screenZ: -10,
        visible: false,
        lastStartleTime: -10,
      },
      {
        id: 1,
        state: 'waiting',
        spawnDelaySec: 8.1,
        stateTime: 0,
        dwellDuration: 3.6,
        x: 2.35,
        y: 1.95,
        z: 0.85,
        vx: 0,
        vy: 0,
        vz: 0,
        perchSpots: [
          { x: 0.76, y: 1.4, z: 0.54 },
          { x: 0.34, y: 1.58, z: 0.46 },
          { x: 0.84, y: 1.16, z: 0.62 },
        ],
        perchIndex: 0,
        orbitPhase: 2.2,
        orbitSpeed: 2.1,
        wingPhase: 1.8,
        wingSpeed: 34,
        facingRight: false,
        variant: 1,
        screenX: -999,
        screenY: -999,
        screenZ: -10,
        visible: false,
        lastStartleTime: -10,
      },
      {
        id: 2,
        state: 'waiting',
        spawnDelaySec: 9.7,
        stateTime: 0,
        dwellDuration: 2.8,
        x: -1.95,
        y: 0.35,
        z: 1.35,
        vx: 0,
        vy: 0,
        vz: 0,
        perchSpots: [
          { x: 0.38, y: 0.96, z: 0.88 },
          { x: -0.36, y: 1.0, z: 0.88 },
          { x: 0.04, y: 1.52, z: 0.64 },
        ],
        perchIndex: 0,
        orbitPhase: 4.1,
        orbitSpeed: 2.5,
        wingPhase: 3.4,
        wingSpeed: 29,
        facingRight: true,
        variant: 2,
        screenX: -999,
        screenY: -999,
        screenZ: -10,
        visible: false,
        lastStartleTime: -10,
      },
    ];
  }

  /**
   * Advances bee flight, gentle petal perching, startled detachment & immediate return,
   * and glowing golden pollen trails.
   */
  step(dt: number, elapsedSec: number): void {
    const safeDt = Math.min(0.05, Math.max(0.0005, dt));
    this.pollenTimer += safeDt;
    const emitTrailTick = this.pollenTimer >= 0.085;
    if (emitTrailTick) this.pollenTimer = 0;

    for (let i = 0; i < this.bees.length; i++) {
      const bee = this.bees[i];

      if (bee.state === 'waiting') {
        if (elapsedSec >= bee.spawnDelaySec) {
          bee.state = 'approaching';
          bee.stateTime = 0;
          bee.visible = true;
        }
        continue;
      }

      bee.stateTime += safeDt;
      bee.orbitPhase += bee.orbitSpeed * safeDt;
      const wingMult = bee.state === 'startled' ? 1.55 : bee.state === 'perched' ? 0.55 : 1.0;
      bee.wingPhase += bee.wingSpeed * wingMult * safeDt;

      const spot = bee.perchSpots[bee.perchIndex];
      let targetX = spot.x;
      let targetY = spot.y;
      let targetZ = spot.z;
      let springK = 7.5;
      let damp = 4.2;

      if (bee.state === 'approaching') {
        // Gentle sweeping curve toward first petal spot
        const approachSway = Math.sin(bee.stateTime * 2.4 + bee.id) * 0.16;
        targetX = spot.x + approachSway;
        targetY = spot.y + 0.12 + Math.cos(bee.stateTime * 2.0) * 0.08;
        targetZ = spot.z + 0.1;
        springK = 4.8;
        damp = 3.2;

        const dist = Math.hypot(bee.x - spot.x, bee.y - spot.y, bee.z - spot.z);
        if (dist < 0.24 || bee.stateTime > 3.2) {
          bee.state = 'perched';
          bee.stateTime = 0;
          bee.dwellDuration = 2.4 + this.rng() * 2.0;
        }
      } else if (bee.state === 'perched') {
        // Resting softly on a rose petal with tiny delicate breathing bob
        targetX = spot.x + Math.sin(bee.orbitPhase * 0.45) * 0.028;
        targetY = spot.y + Math.sin(bee.orbitPhase * 0.9) * 0.022;
        targetZ = spot.z + Math.cos(bee.orbitPhase * 0.45) * 0.024;
        springK = 14.0;
        damp = 6.8;

        if (bee.stateTime >= bee.dwellDuration) {
          bee.perchIndex = (bee.perchIndex + 1) % bee.perchSpots.length;
          bee.state = 'hovering';
          bee.stateTime = 0;
          bee.dwellDuration = 1.6 + this.rng() * 1.3;
        }
      } else if (bee.state === 'hovering') {
        // Flitting gracefully in a tiny figure-8 / arc toward the next petal
        targetX = spot.x + Math.cos(bee.orbitPhase) * 0.16;
        targetY = spot.y + 0.11 + Math.sin(bee.orbitPhase * 1.6) * 0.08;
        targetZ = spot.z + Math.sin(bee.orbitPhase) * 0.14;
        springK = 6.8;
        damp = 3.6;

        if (bee.stateTime >= bee.dwellDuration) {
          bee.state = 'perched';
          bee.stateTime = 0;
          bee.dwellDuration = 2.6 + this.rng() * 2.2;
        }
      } else if (bee.state === 'startled') {
        // Detached briefly off the rose — coast smoothly with soft air drag,
        // then IMMEDIATELY curve right back to the rose!
        const drag = Math.exp(-3.1 * safeDt);
        bee.vx *= drag;
        bee.vy *= drag;
        bee.vz *= drag;
        // Tiny playful upward flutter arc
        bee.vy += Math.sin(bee.stateTime * 14) * 0.35 * safeDt;
        bee.x += bee.vx * safeDt;
        bee.y += bee.vy * safeDt;
        bee.z += bee.vz * safeDt;

        if (emitTrailTick) {
          this.spawnPollen(bee.x, bee.y, bee.z, 1);
        }

        // Brief detachment (~0.48s), then immediately heads back to the rose!
        if (bee.stateTime >= 0.48) {
          bee.perchIndex = (bee.perchIndex + 1) % bee.perchSpots.length;
          bee.state = 'returning';
          bee.stateTime = 0;
        }
        continue;
      } else if (bee.state === 'returning') {
        // Eager, smooth curved return straight back onto the rose petals
        const arcLift = Math.sin(Math.min(1, bee.stateTime / 0.9) * Math.PI) * 0.16;
        targetX = spot.x;
        targetY = spot.y + arcLift;
        targetZ = spot.z + 0.06;
        springK = 11.5;
        damp = 4.6;

        if (emitTrailTick) {
          this.spawnPollen(bee.x, bee.y, bee.z, 1);
        }

        const dist = Math.hypot(bee.x - spot.x, bee.y - spot.y, bee.z - spot.z);
        if (dist < 0.12 || bee.stateTime > 1.45) {
          bee.state = 'perched';
          bee.stateTime = 0;
          bee.dwellDuration = 2.5 + this.rng() * 1.8;
        }
      }

      // Smooth spring-damper flight integration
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

      // Subtle golden pollen drop while flying between petals
      if (emitTrailTick && (bee.state === 'approaching' || bee.state === 'hovering') && this.rng() < 0.45) {
        this.spawnPollen(bee.x, bee.y - 0.03, bee.z, 1);
      }
    }

    // Update golden pollen sparkles
    for (let i = this.pollen.length - 1; i >= 0; i--) {
      const m = this.pollen[i];
      m.age += safeDt;
      if (m.age >= m.maxAge) {
        this.pollen.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-2.8 * safeDt);
      m.vx *= damp;
      m.vy = m.vy * damp - 0.08 * safeDt;
      m.vz *= damp;
      m.x += m.vx * safeDt;
      m.y += m.vy * safeDt;
      m.z += m.vz * safeDt;
    }
  }

  /**
   * Checks whether a screen touch/click (in container CSS pixels) hits one of the bees.
   * If hit, gently startles that bee so it detaches from the rose with a burst of golden
   * pollen and immediately curves back!
   */
  tryStartleAt(xPx: number, yPx: number, elapsedSec: number, hitRadiusPx = 46): Bee | null {
    let bestBee: Bee | null = null;
    let bestDistSq = hitRadiusPx * hitRadiusPx;

    for (let i = 0; i < this.bees.length; i++) {
      const bee = this.bees[i];
      if (!bee.visible || bee.state === 'waiting') continue;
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
   * Gently detaches a specific bee away from the rose blossom; it will immediately
   * curve back to the rose after ~0.48s.
   */
  startleBee(bee: Bee, elapsedSec: number): void {
    bee.lastStartleTime = elapsedSec;
    bee.state = 'startled';
    bee.stateTime = 0;

    // Push gently outward & upward off the rose while steering slightly away from portrait screen edges
    let dx = bee.x;
    let dy = bee.y - 0.95;
    let dz = bee.z + 0.12;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.08) {
      dx = bee.id % 2 === 0 ? -0.55 : 0.55;
      dy = 0.78;
      dz = 0.35;
    } else {
      dx /= len;
      dy /= len;
      dz /= len;
    }

    // Keep startled arc nicely framed inside narrow vertical phone screens
    const edgeDampX = Math.abs(bee.x) > 0.65 ? 0.42 : 0.78;
    const burstSpeed = 1.85 + this.rng() * 0.35;
    bee.vx = dx * burstSpeed * edgeDampX + (this.rng() - 0.5) * 0.3;
    bee.vy = Math.abs(dy) * burstSpeed * 0.55 + 0.85;
    bee.vz = Math.max(0.28, dz) * burstSpeed * 0.65;

    // Emit a delicate burst of golden pollen sparkles on takeoff
    this.spawnPollen(bee.x, bee.y, bee.z, 9);
  }

  /**
   * Projects and rasterizes all active bees & their golden pollen trails directly into
   * the shared GridBuffer using the rose's 3D projection & Z-buffer!
   */
  rasterize(grid: GridBuffer, zBuffer: Float32Array, proj: BeeProjectionContext): void {
    const { cols, rows, cellW, cellH, glyphIdx, rgba } = grid;

    // 1. Render glowing golden pollen trail motes first (depth-tested against rose)
    for (let i = 0; i < this.pollen.length; i++) {
      const m = this.pollen[i];
      const p = this.projectPoint(m.x, m.y, m.z, proj);
      if (p.z2 > proj.cameraDist - 0.85) continue;

      const col = Math.floor(p.screenX / cellW);
      const row = Math.floor(p.screenY / cellH);
      if (col < 0 || col >= cols || row < 0 || row >= rows) continue;

      const idx = row * cols + col;
      // Tiny Z bias (+0.04) keeps pollen crisp near petal surface
      if (p.z2 + 0.04 <= zBuffer[idx]) continue;

      const life = 1 - m.age / m.maxAge;
      if (life < 0.12) continue;

      zBuffer[idx] = p.z2 + 0.04;
      glyphIdx[idx] = life > 0.68 ? GLYPH.STAR : life > 0.38 ? GLYPH.APOS : GLYPH.DOT;

      const o = idx * 4;
      if (m.tint === 0) {
        // Warm luminous honey-gold pollen
        rgba[o] = Math.round(248 * life + 12);
        rgba[o + 1] = Math.round(196 * life + 8);
        rgba[o + 2] = Math.round(48 * life + 8);
      } else if (m.tint === 1) {
        // Rich marigold amber
        rgba[o] = Math.round(242 * life + 10);
        rgba[o + 1] = Math.round(145 * life + 8);
        rgba[o + 2] = Math.round(32 * life + 6);
      } else {
        // Iridescent wing sparkle
        rgba[o] = Math.round(175 * life + 15);
        rgba[o + 1] = Math.round(235 * life + 12);
        rgba[o + 2] = Math.round(245 * life + 10);
      }
      rgba[o + 3] = 255;
    }

    // 2. Render each active detailed honeybee (sorted back-to-front by view Z)
    const activeBees = this.bees.filter((b) => b.visible && b.state !== 'waiting');
    for (let i = 0; i < activeBees.length; i++) {
      const bee = activeBees[i];
      const p = this.projectPoint(bee.x, bee.y, bee.z, proj);
      bee.screenX = p.screenX;
      bee.screenY = p.screenY;
      bee.screenZ = p.z2;

      // Project horizontal velocity into screen space so the bee naturally faces its flight path
      const vxScreen = bee.vx * proj.cosY + bee.vz * proj.sinY;
      if (Math.abs(vxScreen) > 0.06) {
        bee.facingRight = vxScreen > 0;
      }
    }

    activeBees.sort((a, b) => a.screenZ - b.screenZ);

    for (let i = 0; i < activeBees.length; i++) {
      const bee = activeBees[i];
      if (bee.screenZ > proj.cameraDist - 0.9) continue;

      const baseCol = Math.round(bee.screenX / cellW);
      const baseRow = Math.round(bee.screenY / cellH);
      const dir = bee.facingRight ? 1 : -1;
      const wingsUp = Math.sin(bee.wingPhase) >= 0;
      const sprite = buildBeeSprite(bee.variant, wingsUp, bee.facingRight);

      // Gentle forward Z bias (+0.26) keeps perched bees crisp on top of curved petal lips
      // while still letting bees that swing behind the rose pass naturally behind it
      const beeZ = bee.screenZ + 0.26;

      for (let k = 0; k < sprite.length; k++) {
        const sc = sprite[k];
        const col = baseCol + sc.dx * dir;
        const row = baseRow + sc.dy;
        if (col < 0 || col >= cols || row < 0 || row >= rows) continue;

        const idx = row * cols + col;
        if (beeZ <= zBuffer[idx]) continue;

        zBuffer[idx] = beeZ;
        glyphIdx[idx] = sc.glyph;
        const o = idx * 4;
        rgba[o] = sc.r;
        rgba[o + 1] = sc.g;
        rgba[o + 2] = sc.b;
        rgba[o + 3] = 255;
      }
    }
  }

  private projectPoint(
    x: number,
    y: number,
    z: number,
    proj: BeeProjectionContext
  ): { screenX: number; screenY: number; z2: number } {
    const vy = y + proj.floatY;
    const x1 = x * proj.cosY + z * proj.sinY;
    const z1 = -x * proj.sinY + z * proj.cosY;
    const y2 = vy * proj.cosP - z1 * proj.sinP;
    const z2 = vy * proj.sinP + z1 * proj.cosP;
    const invZ = 1 / Math.max(0.9, proj.cameraDist - z2);
    return {
      screenX: proj.centerX + x1 * proj.fovScale * invZ,
      screenY: proj.centerY - y2 * proj.fovScale * invZ,
      z2,
    };
  }

  private spawnPollen(x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.pollen.length >= MAX_POLLEN) {
        this.pollen.shift();
      }
      this.pollen.push({
        x: x + (this.rng() - 0.5) * 0.08,
        y: y + (this.rng() - 0.5) * 0.06,
        z: z + (this.rng() - 0.5) * 0.08,
        vx: (this.rng() - 0.5) * 0.45,
        vy: (this.rng() - 0.25) * 0.38,
        vz: (this.rng() - 0.5) * 0.42,
        age: 0,
        maxAge: 0.38 + this.rng() * 0.34,
        tint: i % 3 === 0 ? 2 : i % 2,
      });
    }
  }
}

/**
 * Builds a high-detail, vibrant 7x4 anatomical ASCII honeybee sprite:
 * - Rapidly fluttering translucent iridescent wings (cyan/lavender/aqua glass shimmer)
 * - Fuzzy luminous honey-gold & deep velvety dark-espresso striped body
 * - Golden head with delicate antennae, rear stinger tip & hind-leg golden pollen basket!
 */
function buildBeeSprite(variant: 0 | 1 | 2, wingsUp: boolean, facingRight: boolean): SpriteCell[] {
  // Subtle distinct jewel-like gold & wing tints across the 3 bees (pre-balanced for fluorescent CRT!)
  const goldBright: [number, number, number] =
    variant === 0 ? [248, 198, 26] : variant === 1 ? [252, 174, 24] : [250, 212, 42];
  const goldWarm: [number, number, number] =
    variant === 0 ? [232, 148, 18] : variant === 1 ? [236, 124, 18] : [238, 168, 26];
  const stripeDark: [number, number, number] = [54, 30, 14];
  const stingerAmber: [number, number, number] = [188, 122, 44];
  const pollenGold: [number, number, number] = [252, 220, 68];

  const wingPrimary: [number, number, number] =
    variant === 0 ? [136, 232, 248] : variant === 1 ? [196, 178, 250] : [132, 242, 218];
  const wingSecondary: [number, number, number] =
    variant === 0 ? [188, 212, 252] : variant === 1 ? [146, 228, 252] : [178, 236, 248];

  const leftWingSlash = facingRight ? GLYPH.BSLASH : GLYPH.SLASH;
  const rightWingSlash = facingRight ? GLYPH.SLASH : GLYPH.BSLASH;

  const cells: SpriteCell[] = [];

  // 1. Animated translucent iridescent glass wings (row -2 & wing-root accent)
  if (wingsUp) {
    cells.push(
      { dx: -2, dy: -2, glyph: GLYPH.CARET, r: wingSecondary[0], g: wingSecondary[1], b: wingSecondary[2] },
      { dx: -1, dy: -2, glyph: leftWingSlash, r: wingPrimary[0], g: wingPrimary[1], b: wingPrimary[2] },
      { dx: 0, dy: -2, glyph: rightWingSlash, r: wingSecondary[0], g: wingSecondary[1], b: wingSecondary[2] },
      { dx: 1, dy: -2, glyph: GLYPH.CARET, r: wingPrimary[0], g: wingPrimary[1], b: wingPrimary[2] }
    );
  } else {
    cells.push(
      { dx: -2, dy: -2, glyph: GLYPH.TILDE, r: wingSecondary[0], g: wingSecondary[1], b: wingSecondary[2] },
      { dx: -1, dy: -2, glyph: GLYPH.EQ, r: wingPrimary[0], g: wingPrimary[1], b: wingPrimary[2] },
      { dx: 0, dy: -2, glyph: GLYPH.TILDE, r: wingSecondary[0], g: wingSecondary[1], b: wingSecondary[2] },
      { dx: 1, dy: -2, glyph: GLYPH.APOS, r: wingPrimary[0], g: wingPrimary[1], b: wingPrimary[2] }
    );
  }

  // 2. Upper fuzzy golden thorax, dark dorsal band & delicate upper antenna (row -1)
  cells.push(
    { dx: -2, dy: -1, glyph: GLYPH.EQ, r: goldWarm[0], g: goldWarm[1], b: goldWarm[2] },
    { dx: -1, dy: -1, glyph: GLYPH.HASH, r: stripeDark[0], g: stripeDark[1], b: stripeDark[2] },
    { dx: 0, dy: -1, glyph: GLYPH.AT, r: goldBright[0], g: goldBright[1], b: goldBright[2] },
    { dx: 1, dy: -1, glyph: GLYPH.TILDE, r: wingPrimary[0], g: wingPrimary[1], b: wingPrimary[2] },
    { dx: 2, dy: -1, glyph: GLYPH.APOS, r: pollenGold[0], g: pollenGold[1], b: pollenGold[2] }
  );

  // 3. Main striped honeybee body: stinger -> gold -> dark -> gold -> dark -> golden head -> antenna (row 0)
  cells.push(
    { dx: -3, dy: 0, glyph: GLYPH.DASH, r: stingerAmber[0], g: stingerAmber[1], b: stingerAmber[2] },
    { dx: -2, dy: 0, glyph: GLYPH.AT, r: goldWarm[0], g: goldWarm[1], b: goldWarm[2] },
    { dx: -1, dy: 0, glyph: GLYPH.HASH, r: stripeDark[0], g: stripeDark[1], b: stripeDark[2] },
    { dx: 0, dy: 0, glyph: GLYPH.PERCENT, r: goldBright[0], g: goldBright[1], b: goldBright[2] },
    { dx: 1, dy: 0, glyph: GLYPH.HASH, r: stripeDark[0], g: stripeDark[1], b: stripeDark[2] },
    { dx: 2, dy: 0, glyph: GLYPH.LOWER_O, r: goldBright[0], g: goldBright[1], b: goldBright[2] },
    { dx: 3, dy: 0, glyph: GLYPH.COMMA, r: stingerAmber[0], g: stingerAmber[1], b: stingerAmber[2] }
  );

  // 4. Underside detail & glowing golden hind-leg pollen basket (row +1)
  cells.push(
    { dx: -2, dy: 1, glyph: GLYPH.APOS, r: goldWarm[0], g: goldWarm[1], b: goldWarm[2] },
    { dx: -1, dy: 1, glyph: GLYPH.COLON, r: pollenGold[0], g: pollenGold[1], b: pollenGold[2] },
    { dx: 0, dy: 1, glyph: GLYPH.APOS, r: stingerAmber[0], g: stingerAmber[1], b: stingerAmber[2] }
  );

  return cells;
}
