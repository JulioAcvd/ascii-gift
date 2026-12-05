import { BACKGROUND_RGB, GLYPH, REALISTIC_RAMP } from './palette';
import type { GridBuffer } from './types';

export interface RoseRotationLimits {
  maxYaw: number;
  maxPitchUp: number;
  maxPitchDown: number;
}

/**
 * Constrained rotation bounds (radians):
 * generous enough to admire the 3D cupped petals, spiral heart, long stem & leaf branches,
 * while keeping the rose gracefully framed on portrait phone screens.
 */
export const DEFAULT_ROSE_LIMITS: RoseRotationLimits = {
  maxYaw: (58 * Math.PI) / 180,
  maxPitchUp: (30 * Math.PI) / 180,
  maxPitchDown: (20 * Math.PI) / 180,
};

export interface AuroraRoseFrameParams {
  /** Elapsed scene time in seconds. */
  time: number;
  /** User-controlled horizontal rotation in radians (clamped around 0). */
  yaw: number;
  /** User-controlled vertical tilt in radians (positive = look slightly from above). */
  pitch: number;
  /** Rose materialization progress [0..1]: 0 = pure aurora, 1 = fully revealed 3D rose. */
  reveal: number;
}

const enum MaterialKind {
  Petal = 0,
  Sepal = 1,
  Stem = 2,
  Leaf = 3,
}

export interface RoseMesh {
  /** Flat xyz positions [x0,y0,z0, ...] */
  positions: Float32Array;
  /** Smooth unit vertex normals [nx0,ny0,nz0, ...] */
  normals: Float32Array;
  /** Per-vertex shading parameter u [0..1] (base->tip) */
  uCoord: Float32Array;
  /** Per-vertex radial/layer factor [0..1] (inner bud->outer petal) */
  layer: Float32Array;
  /** Per-vertex material kind */
  materials: Uint8Array;
  /** Triangle vertex indices [i0,i1,i2, ...] */
  indices: Uint16Array;
  vertexCount: number;
  triangleCount: number;
}

interface SkyStar {
  nx: number;
  ny: number;
  depth: number;
  phase: number;
  speed: number;
  glyph: number;
}

interface OrbitSparkle {
  radius: number;
  heightBase: number;
  heightAmp: number;
  angleOffset: number;
  angularSpeed: number;
  bobSpeed: number;
  tint: number; // 0 = aurora mint, 1 = rose gold, 2 = lavender
}

const AURORA_RAMP = [
  GLYPH.DOT,
  GLYPH.APOS,
  GLYPH.COLON,
  GLYPH.SEMI,
  GLYPH.TILDE,
  GLYPH.DASH,
  GLYPH.PIPE,
  GLYPH.PLUS,
  GLYPH.STAR,
  GLYPH.PERCENT,
  GLYPH.HASH,
] as const;

const GOLDEN_ANGLE = 2.399963229728653;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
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
 * Computes the soft rubber-band rotation clamp so dragging slightly past
 * the limit feels gently resisted and springs smoothly back into bounds.
 */
export function applySoftRotationLimit(
  value: number,
  min: number,
  max: number,
  elasticMargin = 0.22
): { value: number; hitLimit: boolean } {
  if (value > max) {
    const excess = value - max;
    const damped = max + elasticMargin * Math.tanh(excess / elasticMargin);
    return { value: damped, hitLimit: true };
  }
  if (value < min) {
    const excess = min - value;
    const damped = min - elasticMargin * Math.tanh(excess / elasticMargin);
    return { value: damped, hitLimit: true };
  }
  return { value, hitLimit: false };
}

/**
 * Generates a classic long-stemmed red Hybrid Tea Rose 3D mesh:
 * - Sculpted tulip-goblet crimson blossom (inner tight spiral bud + tall cupped petals + pointed reflexed outer lips)
 * - Rounded green calyx receptacle + 5 slender pointed green sepals curving UPWARD along the red cup
 * - Long, proud, vividly green 3D stem with subtle natural curve & thorns
 * - Slender branching petioles holding realistic asymmetrical compound rose leaf clusters
 */
export function createRoseMesh(): RoseMesh {
  const posList: number[] = [];
  const uList: number[] = [];
  const layerList: number[] = [];
  const matList: number[] = [];
  const idxList: number[] = [];

  const addVertex = (
    x: number,
    y: number,
    z: number,
    u: number,
    layer: number,
    mat: MaterialKind
  ): number => {
    const id = posList.length / 3;
    posList.push(x, y, z);
    uList.push(u);
    layerList.push(layer);
    matList.push(mat);
    return id;
  };

  const addGridMesh = (
    uSteps: number,
    vSteps: number,
    mat: MaterialKind,
    layerVal: number,
    evalPoint: (u: number, v: number) => [number, number, number]
  ) => {
    const baseVertex = posList.length / 3;
    const rowStride = vSteps + 1;
    for (let iu = 0; iu <= uSteps; iu++) {
      const u = iu / uSteps;
      for (let iv = 0; iv <= vSteps; iv++) {
        const v = (iv / vSteps) * 2 - 1;
        const [x, y, z] = evalPoint(u, v);
        addVertex(x, y, z, u, layerVal, mat);
      }
    }
    for (let iu = 0; iu < uSteps; iu++) {
      for (let iv = 0; iv < vSteps; iv++) {
        const a = baseVertex + iu * rowStride + iv;
        const b = a + 1;
        const c = a + rowStride;
        const d = c + 1;
        idxList.push(a, c, b);
        idxList.push(b, c, d);
      }
    }
  };

  /** Helper to build a smooth cylindrical 3D tube along any curve (stem & leaf petioles). */
  const addTube = (
    segs: number,
    sides: number,
    mat: MaterialKind,
    layerVal: number,
    evalCenter: (t: number) => [number, number, number],
    evalRadius: (t: number) => number
  ) => {
    const base = posList.length / 3;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const [cx, cy, cz] = evalCenter(t);
      const tPrev = Math.max(0, t - 0.02);
      const tNext = Math.min(1, t + 0.02);
      const [px, py, pz] = evalCenter(tPrev);
      const [nx, ny, nz] = evalCenter(tNext);

      // Tangent vector
      let tx = nx - px;
      let ty = ny - py;
      let tz = nz - pz;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;

      // Pick stable reference axis not parallel to tangent
      const refX = Math.abs(ty) < 0.9 ? 0 : 1;
      const refY = Math.abs(ty) < 0.9 ? 1 : 0;
      const refZ = 0;

      // Normal = cross(T, ref)
      let ux = ty * refZ - tz * refY;
      let uy = tz * refX - tx * refZ;
      let uz = tx * refY - ty * refX;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;

      // Binormal = cross(T, U)
      const vx = ty * uz - tz * uy;
      const vy = tz * ux - tx * uz;
      const vz = tx * uy - ty * ux;

      const r = evalRadius(t);
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        const ca = Math.cos(a) * r;
        const sa = Math.sin(a) * r;
        addVertex(
          cx + ux * ca + vx * sa,
          cy + uy * ca + vy * sa,
          cz + uz * ca + vz * sa,
          1 - t,
          layerVal,
          mat
        );
      }
    }

    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < sides; j++) {
        const nextJ = (j + 1) % sides;
        const a = base + i * sides + j;
        const b = base + i * sides + nextJ;
        const c = base + (i + 1) * sides + j;
        const d = base + (i + 1) * sides + nextJ;
        idxList.push(a, c, b);
        idxList.push(b, c, d);
      }
    }
  };

  /** Helper to build a pointed botanical 3D rose leaflet oriented cleanly in space. */
  const addLeaflet = (
    origin: [number, number, number],
    dir: [number, number, number],
    length: number,
    width: number,
    archLift: number,
    droop: number,
    rollRad: number
  ) => {
    const [ox, oy, oz] = origin;
    const dLen = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const fx = dir[0] / dLen;
    const fy = dir[1] / dLen;
    const fz = dir[2] / dLen;

    // Horizontal right axis perpendicular to forward dir
    let rx = -fz;
    let ry = 0;
    let rz = fx;
    const rLen = Math.hypot(rx, ry, rz);
    if (rLen < 1e-4) {
      rx = 1;
      ry = 0;
      rz = 0;
    } else {
      rx /= rLen;
      rz /= rLen;
    }

    // Local up axis = cross(right, forward)
    let ux = ry * fz - rz * fy;
    let uy = rz * fx - rx * fz;
    let uz = rx * fy - ry * fx;
    if (uy < 0) {
      ux = -ux;
      uy = -uy;
      uz = -uz;
    }

    // Apply gentle roll around forward axis for natural 3D leaf tilt
    const cr = Math.cos(rollRad);
    const sr = Math.sin(rollRad);
    const rrx = rx * cr + ux * sr;
    const rry = ry * cr + uy * sr;
    const rrz = rz * cr + uz * sr;
    const uux = -rx * sr + ux * cr;
    const uuy = -ry * sr + uy * cr;
    const uuz = -rz * sr + uz * cr;

    addGridMesh(6, 4, MaterialKind.Leaf, 0.72, (u, v) => {
      // Broad oval base tapering to a crisp pointed rose-leaf tip
      const halfW = Math.max(0.005, width * Math.sin(Math.pow(u, 0.66) * Math.PI));
      const along = u * length;
      const across = v * halfW;
      // Arched blade with subtle central V-fold along the midrib
      const lift = Math.sin(u * Math.PI * 0.76) * archLift - u * u * droop;
      const vCrease = Math.abs(v) * 0.052 * Math.sin(u * Math.PI);
      const upOff = lift + vCrease;

      return [
        ox + fx * along + rrx * across + uux * upOff,
        oy + fy * along + rry * across + uuy * upOff,
        oz + fz * along + rrz * across + uuz * upOff,
      ];
    });
  };

  // =========================================================================
  // Rose coordinate layout:
  // Classic tall Hybrid Tea Rose blossom: cup base at y = +0.52, domed crown up to y = +1.64
  // Long proud green stem from y = +0.48 down to y = -1.78 (clearly visible above & below leaves!)
  // =========================================================================
  const CUP_BASE_Y = 0.52;

  // -------------------------------------------------------------------------
  // 1. Classic Tall Goblet-Cup Red Rose Blossom (24 sculpted petals in 4 tiers)
  // -------------------------------------------------------------------------
  const PETAL_COUNT = 24;
  for (let k = 0; k < PETAL_COUNT; k++) {
    const p = k / (PETAL_COUNT - 1); // 0 = innermost swirl, 1 = outermost guard petal
    const theta = k * GOLDEN_ANGLE + 0.55;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // Slight organic height asymmetry: back petals stand subtly taller to form a natural domed crown
    const backCrownBoost = Math.max(0, -sinT) * 0.09 * smoothstep(0.25, 0.85, p);

    const innerT = clamp(p / 0.28, 0, 1);
    const outerFactor = smoothstep(0.26, 1.0, p);
    const guardFactor = smoothstep(0.58, 1.0, p);

    // Tall lush rose head (height ~0.78..1.08 units -> generous, unmistakable goblet silhouette)
    const petalHeight =
      (p < 0.28 ? 0.72 + innerT * 0.18 : 0.94 + outerFactor * 0.14 - guardFactor * 0.1) +
      backCrownBoost;
    const yStart = CUP_BASE_Y + (1 - p) * 0.14;

    // Rounded tulip-goblet cup radii
    const baseR = 0.045 + 0.175 * Math.pow(p, 1.0);
    const cupBellyR = 0.055 + 0.315 * Math.pow(p, 0.82);

    // Generous wrap arcs so inner petals coil tightly and outer petals form lush solid cup walls
    const wrapArc = p < 0.28 ? 1.55 - innerT * 0.25 : 1.24 - outerFactor * 0.34;

    // Smooth curved outward roll on the upper ~36% of mid/outer petals (lush attached rose lips!)
    const lipRadius = 0.025 + 0.135 * Math.pow(outerFactor, 1.15) + 0.065 * guardFactor;
    const lipArchHeight = 0.04 + 0.11 * outerFactor;

    addGridMesh(8, 6, MaterialKind.Petal, p, (u, v) => {
      // Smooth bulbous goblet belly along the lower two-thirds (u in 0..0.68)
      const cupU = Math.min(1, u / 0.72);
      const belly = Math.sin(Math.pow(cupU, 0.7) * Math.PI * 0.74);
      const baseCupR = baseR + cupBellyR * belly;

      // Smooth semicircular outward & slightly downward roll along the upper lip (u in 0.56..1.0)
      const rimT = smoothstep(0.56, 1.0, u);
      const centerPoint = Math.exp(-v * v * 2.0);
      const rollAngle = rimT * (0.28 + 1.18 * outerFactor) * (0.76 + 0.3 * centerPoint);
      const radialRoll = (1 - Math.cos(rollAngle)) * lipRadius;
      const yRollLift =
        Math.sin(rollAngle) * lipArchHeight -
        Math.max(0, rimT - 0.6) * 0.14 * guardFactor * centerPoint;

      // Vertical rise along the goblet wall + smooth domed top arch
      const bodyY = Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5) * petalHeight;

      // Broad rounded petal envelope across v
      const widthEnv = Math.sin(Math.pow(u, 0.55) * Math.PI * 0.86 + 0.16);
      const phi = v * wrapArc * widthEnv;

      // Subtle inward cupping along the belly, flattening into the curled lip
      const cupContour = (1 - v * v) * 0.032 * (1 - rimT);
      const radial = baseCupR + radialRoll + cupContour;
      const yLocal = yStart + bodyY + yRollLift;

      const rx = radial * Math.cos(phi);
      const rz = radial * Math.sin(phi);

      const wx = rx * cosT - rz * sinT;
      const wz = rx * sinT + rz * cosT;
      return [wx, yLocal, wz];
    });
  }

  // -------------------------------------------------------------------------
  // 2. Lush Green Calyx Cup + 5 Slender Upward-Curving Pointed Sepals
  // -------------------------------------------------------------------------
  addTube(
    6,
    10,
    MaterialKind.Sepal,
    0.45,
    (t) => [0, CUP_BASE_Y - 0.1 + t * 0.16, 0],
    (t) => 0.082 + Math.sin(t * Math.PI * 0.74) * 0.17
  );

  // Place 5 sepals cleanly so slender upward-pointing green tips frame both left & right of the red cup
  const SEPAL_COUNT = 5;
  for (let sIdx = 0; sIdx < SEPAL_COUNT; sIdx++) {
    const theta = (sIdx / SEPAL_COUNT) * Math.PI * 2 + 0.04;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    addGridMesh(7, 3, MaterialKind.Sepal, 0.88, (u, v) => {
      // Broad leafy green base tapering to a slender pointed upward-curving flame tip
      const halfW = Math.max(
        0.005,
        0.135 * Math.pow(1 - u, 1.05) * (0.48 + 0.52 * Math.sin(Math.min(1, u * 1.9) * Math.PI * 0.5))
      );
      // Sweeps clearly OUTSIDE the rounded crimson goblet belly and curves gracefully upward
      const radial = 0.22 + Math.sin(u * Math.PI * 0.62) * 0.35 + u * u * 0.19;
      const y = CUP_BASE_Y - 0.05 + Math.pow(u, 1.12) * 0.68 - Math.sin(u * Math.PI) * 0.04;
      const lateral = v * halfW;

      const wx = radial * cosT - lateral * sinT;
      const wz = radial * sinT + lateral * cosT;
      return [wx, y, wz];
    });
  }

  // -------------------------------------------------------------------------
  // 3. Long, Proud, Vividly Visible Green 3D Stem + Thorns
  // -------------------------------------------------------------------------
  const stemPoint = (t: number): [number, number, number] => {
    // Spans y = +0.46 down to y = -1.84 (length = 2.30 units — prominent long green stem!)
    const y = CUP_BASE_Y - 0.06 - t * 2.3;
    const x = -Math.sin(t * Math.PI * 0.92) * 0.05 + t * 0.032;
    const z = Math.sin(t * Math.PI * 0.85) * 0.035;
    return [x, y, z];
  };

  addTube(
    20,
    8,
    MaterialKind.Stem,
    0.78,
    stemPoint,
    // Sturdy vivid green stem radius so it reads cleanly across 2-3 bright columns on any phone
    (t) => (t < 0.07 ? 0.1 - t * 0.34 : 0.078 - t * 0.015)
  );

  // Crisp botanical thorns along the long green stem
  const thorns = [
    { t: 0.16, angle: Math.PI - 0.22 },
    { t: 0.3, angle: 0.16 },
    { t: 0.48, angle: Math.PI + 0.28 },
    { t: 0.74, angle: -0.22 },
  ];
  for (const th of thorns) {
    const [sx, sy, sz] = stemPoint(th.t);
    const ca = Math.cos(th.angle);
    const sa = Math.sin(th.angle);
    const v0 = addVertex(sx + ca * 0.058, sy + 0.05, sz + sa * 0.058, 0.35, 0.5, MaterialKind.Stem);
    const v1 = addVertex(sx + ca * 0.058, sy - 0.04, sz + sa * 0.058, 0.35, 0.5, MaterialKind.Stem);
    const v2 = addVertex(sx + ca * 0.165, sy + 0.014, sz + sa * 0.165, 0.95, 0.9, MaterialKind.Stem);
    idxList.push(v0, v1, v2);
  }

  // -------------------------------------------------------------------------
  // 4. Branching Green Petioles + Asymmetrical Compound Rose Leaf Clusters
  //    Placed around mid-lower stem so plenty of long green stem shines above & below!
  // -------------------------------------------------------------------------
  const [lStemX, lStemY, lStemZ] = stemPoint(0.64);
  const leftBranchTip: [number, number, number] = [lStemX - 0.32, lStemY + 0.52, lStemZ + 0.05];
  addTube(
    8,
    5,
    MaterialKind.Stem,
    0.65,
    (t) => [
      lStemX + (leftBranchTip[0] - lStemX) * t - Math.sin(t * Math.PI) * 0.05,
      lStemY + (leftBranchTip[1] - lStemY) * t - Math.sin(t * Math.PI) * 0.04,
      lStemZ + (leftBranchTip[2] - lStemZ) * t,
    ],
    (t) => 0.038 - t * 0.012
  );

  // Broad sweeping left leaflet + subtle companion leaflet
  addLeaflet(leftBranchTip, [-0.94, 0.1, 0.18], 0.9, 0.29, 0.18, 0.14, 0.22);
  addLeaflet(
    [leftBranchTip[0] + 0.08, leftBranchTip[1] - 0.06, leftBranchTip[2] - 0.04],
    [-0.48, -0.26, -0.45],
    0.52,
    0.2,
    0.08,
    0.1,
    -0.28
  );

  // Right leaf branch petiole
  const [rStemX, rStemY, rStemZ] = stemPoint(0.58);
  const rightBranchTip: [number, number, number] = [rStemX + 0.3, rStemY + 0.48, rStemZ + 0.04];
  addTube(
    8,
    5,
    MaterialKind.Stem,
    0.65,
    (t) => [
      rStemX + (rightBranchTip[0] - rStemX) * t + Math.sin(t * Math.PI) * 0.04,
      rStemY + (rightBranchTip[1] - rStemY) * t - Math.sin(t * Math.PI) * 0.03,
      rStemZ + (rightBranchTip[2] - rStemZ) * t,
    ],
    (t) => 0.038 - t * 0.012
  );

  // Classic 3-leaflet right cluster (matching reference photo!)
  addLeaflet(rightBranchTip, [0.58, 0.4, -0.22], 0.64, 0.23, 0.12, 0.12, -0.18);
  addLeaflet(
    [rightBranchTip[0] - 0.04, rightBranchTip[1] - 0.02, rightBranchTip[2] + 0.05],
    [0.36, -0.68, 0.42],
    0.64,
    0.23,
    0.1,
    0.08,
    0.26
  );
  addLeaflet(
    [rightBranchTip[0] + 0.14, rightBranchTip[1] - 0.04, rightBranchTip[2] + 0.02],
    [0.78, -0.46, 0.16],
    0.8,
    0.25,
    0.14,
    0.12,
    -0.22
  );

  // -------------------------------------------------------------------------
  // Compute smooth area-weighted vertex normals
  // -------------------------------------------------------------------------
  const vertexCount = posList.length / 3;
  const positions = new Float32Array(posList);
  const normals = new Float32Array(posList.length);
  const uCoord = new Float32Array(uList);
  const layer = new Float32Array(layerList);
  const materials = new Uint8Array(matList);
  const indices = new Uint16Array(idxList);
  const triangleCount = indices.length / 3;

  for (let t = 0; t < triangleCount; t++) {
    const i0 = indices[t * 3] * 3;
    const i1 = indices[t * 3 + 1] * 3;
    const i2 = indices[t * 3 + 2] * 3;

    const ax = positions[i1] - positions[i0];
    const ay = positions[i1 + 1] - positions[i0 + 1];
    const az = positions[i1 + 2] - positions[i0 + 2];

    const bx = positions[i2] - positions[i0];
    const by = positions[i2 + 1] - positions[i0 + 1];
    const bz = positions[i2 + 2] - positions[i0 + 2];

    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;

    normals[i0] += nx;
    normals[i0 + 1] += ny;
    normals[i0 + 2] += nz;

    normals[i1] += nx;
    normals[i1 + 1] += ny;
    normals[i1 + 2] += nz;

    normals[i2] += nx;
    normals[i2 + 1] += ny;
    normals[i2 + 2] += nz;
  }

  for (let v = 0; v < vertexCount; v++) {
    const o = v * 3;
    const len = Math.hypot(normals[o], normals[o + 1], normals[o + 2]);
    if (len > 1e-6) {
      normals[o] /= len;
      normals[o + 1] /= len;
      normals[o + 2] /= len;
    } else {
      normals[o] = 0;
      normals[o + 1] = 1;
      normals[o + 2] = 0;
    }
  }

  return {
    positions,
    normals,
    uCoord,
    layer,
    materials,
    indices,
    vertexCount,
    triangleCount,
  };
}

/**
 * Self-contained renderer state for Scene 2 (Aurora Borealis + 3D Interactive ASCII Rose).
 * Allocates all scratch buffers once for zero-GC 60-120fps mobile performance.
 */
export class AuroraRoseEngine {
  readonly mesh: RoseMesh;
  private readonly stars: SkyStar[];
  private readonly sparkles: OrbitSparkle[];

  private projX: Float32Array;
  private projY: Float32Array;
  private projZ: Float32Array;
  private worldY: Float32Array;
  private rotNx: Float32Array;
  private rotNy: Float32Array;
  private rotNz: Float32Array;

  private zBuffer: Float32Array = new Float32Array(0);

  constructor(seed = 2026) {
    this.mesh = createRoseMesh();
    const n = this.mesh.vertexCount;
    this.projX = new Float32Array(n);
    this.projY = new Float32Array(n);
    this.projZ = new Float32Array(n);
    this.worldY = new Float32Array(n);
    this.rotNx = new Float32Array(n);
    this.rotNy = new Float32Array(n);
    this.rotNz = new Float32Array(n);

    const rng = createRng(seed);
    const starGlyphs = [GLYPH.DOT, GLYPH.DOT, GLYPH.APOS, GLYPH.COMMA, GLYPH.COLON, GLYPH.STAR];
    this.stars = [];
    for (let i = 0; i < 105; i++) {
      this.stars.push({
        nx: rng(),
        ny: rng() * 0.94,
        depth: 0.25 + rng() * 0.75,
        phase: rng() * Math.PI * 2,
        speed: 0.6 + rng() * 1.4,
        glyph: starGlyphs[Math.floor(rng() * starGlyphs.length)],
      });
    }

    this.sparkles = [];
    for (let i = 0; i < 28; i++) {
      this.sparkles.push({
        radius: 0.75 + rng() * 0.78,
        heightBase: -1.1 + rng() * 2.55,
        heightAmp: 0.08 + rng() * 0.14,
        angleOffset: rng() * Math.PI * 2,
        angularSpeed: (rng() < 0.5 ? 1 : -1) * (0.2 + rng() * 0.32),
        bobSpeed: 0.7 + rng() * 1.1,
        tint: i % 3,
      });
    }
  }

  /**
   * Rasterizes both the living ASCII Aurora Borealis sky and the 3D sculptural Rose
   * directly into the shared GridBuffer for WebGL2 + CRT rendering.
   */
  rasterize(grid: GridBuffer, params: AuroraRoseFrameParams): void {
    const { cols, rows, glyphIdx, rgba } = grid;
    const totalCells = cols * rows;
    if (this.zBuffer.length !== totalCells) {
      this.zBuffer = new Float32Array(totalCells);
    }
    this.zBuffer.fill(-1e9);

    const { time, yaw, pitch, reveal } = params;

    // 1. Deep night sky base + Aurora Borealis curtains + twinkling stars
    this.renderAuroraSky(grid, time, yaw, pitch, reveal);

    // 2. 3D Rose + orbiting magical sparkles (Z-buffered cleanly over the aurora)
    if (reveal > 0.005) {
      this.renderRose3D(grid, time, yaw, pitch, reveal);
    }

    // Ensure untouched space cells remain clean dark sky
    for (let idx = 0; idx < totalCells; idx++) {
      if (glyphIdx[idx] === GLYPH.SPACE) {
        const o = idx * 4;
        rgba[o] = BACKGROUND_RGB[0];
        rgba[o + 1] = BACKGROUND_RGB[1];
        rgba[o + 2] = BACKGROUND_RGB[2];
        rgba[o + 3] = 255;
      }
    }
  }

  private renderAuroraSky(
    grid: GridBuffer,
    time: number,
    yaw: number,
    pitch: number,
    reveal: number
  ): void {
    const { cols, rows, glyphIdx, rgba } = grid;
    const auroraAwaken = smoothstep(0, 1.8, time);
    // As the rose materializes, the aurora gracefully rises to crown the upper sky
    // so the long vivid green stem & leaves stand out with crisp contrast against deep starry night!
    const crownLift = reveal * 0.19;
    const parallaxX = yaw * 0.075;
    const parallaxY = pitch * 0.04;

    const invCols = 1 / Math.max(1, cols - 1);
    const invRows = 1 / Math.max(1, rows - 1);
    const rampMax = AURORA_RAMP.length - 1;

    for (let r = 0; r < rows; r++) {
      const ny = r * invRows;
      const rowOff = r * cols;

      // Smooth lower-sky fade once the rose is revealed so the green stem has clean contrast
      const lowerClearance = 1 - reveal * 0.72 * smoothstep(0.46, 0.76, ny);

      for (let c = 0; c < cols; c++) {
        const nx = c * invCols;
        const sx = nx + parallaxX;
        const sy = ny + parallaxY;

        // Curtain 1: sweeping emerald-to-violet main ribbon
        const rib1 =
          0.55 -
          crownLift +
          0.08 * Math.sin(sx * 4.4 + time * 0.36) +
          0.042 * Math.cos(sx * 8.1 - time * 0.28) +
          0.022 * Math.sin(sx * 13.0 + time * 0.52);
        const dy1 = rib1 - sy;
        let band1 = 0;
        let h1 = 0;
        if (dy1 > -0.1 && dy1 < 0.46) {
          const env = dy1 < 0 ? Math.exp(-(dy1 * dy1) / 0.0014) : Math.exp(-dy1 / 0.175);
          const rays =
            0.52 +
            0.48 *
              Math.sin(
                sx * 24.0 + Math.sin(sx * 6.5 + time * 0.45) * 2.4 - time * 0.92 + dy1 * 3.5
              );
          band1 = env * rays;
          h1 = clamp(dy1 / 0.32, 0, 1);
        }

        // Curtain 2: higher cyan-violet ethereal veil
        const rib2 =
          0.41 -
          crownLift * 0.85 +
          0.068 * Math.cos(sx * 5.2 - time * 0.27 + 1.4) +
          0.036 * Math.sin(sx * 9.8 + time * 0.41);
        const dy2 = rib2 - sy;
        let band2 = 0;
        let h2 = 0;
        if (dy2 > -0.09 && dy2 < 0.4) {
          const env = dy2 < 0 ? Math.exp(-(dy2 * dy2) / 0.0016) : Math.exp(-dy2 / 0.16);
          const rays =
            0.5 +
            0.5 *
              Math.cos(
                sx * 19.5 - Math.sin(sx * 5.0 - time * 0.35) * 2.0 + time * 0.78 - dy2 * 2.8
              );
          band2 = env * rays * 0.78;
          h2 = clamp(0.2 + dy2 / 0.28, 0, 1);
        }

        // Curtain 3: lower aurora shimmer sweeping the whole sky before rose arrives, then fading gently
        const rib3 =
          0.69 -
          crownLift * 1.1 +
          0.06 * Math.sin(sx * 3.6 - time * 0.22 + 2.8) +
          0.03 * Math.cos(sx * 7.4 + time * 0.33);
        const dy3 = rib3 - sy;
        let band3 = 0;
        let h3 = 0;
        if (dy3 > -0.08 && dy3 < 0.34) {
          const env = dy3 < 0 ? Math.exp(-(dy3 * dy3) / 0.0015) : Math.exp(-dy3 / 0.14);
          const rays = 0.55 + 0.45 * Math.sin(sx * 16.0 + time * 0.65);
          band3 = env * rays * (0.72 - reveal * 0.55);
          h3 = clamp(dy3 / 0.28, 0, 1);
        }

        const totalIntensity = clamp(
          (band1 + band2 + band3) * auroraAwaken * lowerClearance,
          0,
          1.35
        );
        const idx = rowOff + c;

        if (totalIntensity > 0.085) {
          const normI = clamp((totalIntensity - 0.085) / 1.12, 0, 1);

          const weightSum = band1 + band2 + band3 + 1e-4;
          const h = (h1 * band1 + h2 * band2 + h3 * band3) / weightSum;

          // Authentic Aurora Borealis palette: emerald-mint -> aqua-cyan -> violet-magenta
          let ar: number;
          let ag: number;
          let ab: number;
          if (h < 0.36) {
            const t = h / 0.36;
            ar = 36 + t * 14;
            ag = 248 - t * 32;
            ab = 152 + t * 88;
          } else if (h < 0.72) {
            const t = (h - 0.36) / 0.36;
            ar = 50 + t * 112;
            ag = 216 - t * 118;
            ab = 240 + t * 14;
          } else {
            const t = (h - 0.72) / 0.28;
            ar = 162 + t * 72;
            ag = 98 - t * 16;
            ab = 254 - t * 52;
          }

          const boost = 0.24 + normI * 0.88;
          const outR = Math.min(255, Math.round(BACKGROUND_RGB[0] + ar * boost));
          const outG = Math.min(255, Math.round(BACKGROUND_RGB[1] + ag * boost));
          const outB = Math.min(255, Math.round(BACKGROUND_RGB[2] + ab * boost));

          let gIdx = Math.min(rampMax, Math.floor(normI * (rampMax + 0.3)));
          if (normI > 0.28 && normI < 0.65 && ((c + r) & 3) === 0) {
            gIdx = 6; // GLYPH.PIPE vertical ray shimmer
          }

          glyphIdx[idx] = AURORA_RAMP[gIdx];
          const o = idx * 4;
          rgba[o] = outR;
          rgba[o + 1] = outG;
          rgba[o + 2] = outB;
          rgba[o + 3] = 255;
        } else {
          glyphIdx[idx] = GLYPH.SPACE;
        }
      }
    }

    // Twinkling arctic stars across darker sky cells
    for (let i = 0; i < this.stars.length; i++) {
      const st = this.stars[i];
      const sx = ((st.nx - yaw * 0.04 * st.depth) % 1 + 1) % 1;
      const sy = ((st.ny - pitch * 0.025 * st.depth) % 1 + 1) % 1;
      const col = Math.floor(sx * (cols - 1));
      const row = Math.floor(sy * (rows - 1));
      if (col < 0 || col >= cols || row < 0 || row >= rows) continue;

      const idx = row * cols + col;
      if (glyphIdx[idx] !== GLYPH.SPACE) continue;

      const twinkle = 0.45 + 0.55 * Math.sin(time * st.speed + st.phase);
      const bright = (0.35 + 0.65 * st.depth) * twinkle * auroraAwaken;
      if (bright < 0.16) continue;

      glyphIdx[idx] = st.glyph;
      const o = idx * 4;
      rgba[o] = Math.round(135 + 95 * bright);
      rgba[o + 1] = Math.round(165 + 75 * bright);
      rgba[o + 2] = Math.round(215 + 40 * bright);
      rgba[o + 3] = 255;
    }
  }

  private renderRose3D(
    grid: GridBuffer,
    time: number,
    yaw: number,
    pitch: number,
    reveal: number
  ): void {
    const { cols, rows, cellW, cellH, glyphIdx, rgba } = grid;
    const widthPx = cols * cellW;
    const heightPx = rows * cellH;
    const minDimPx = Math.min(widthPx, heightPx);

    const revealEase = smoothstep(0, 1, reveal);
    const scaleAnim = 0.8 + 0.2 * revealEase;
    const entranceYaw = (1 - revealEase) * 0.52;
    const idleYaw = Math.sin(time * 0.52) * 0.05;
    const idlePitch = Math.sin(time * 0.4 + 1.1) * 0.024;
    const floatY = Math.sin(time * 1.1) * 0.028;

    const totalYaw = yaw + entranceYaw + idleYaw;
    // Slight elevated resting angle (~11 deg) so both the sculpted goblet profile AND inner spiral show!
    const totalPitch = pitch + 0.19 + idlePitch;

    const cosY = Math.cos(totalYaw);
    const sinY = Math.sin(totalYaw);
    const cosP = Math.cos(totalPitch);
    const sinP = Math.sin(totalPitch);

    // Frame the full long-stemmed rose heroically on both vertical phones and wide screens
    const isPortrait = heightPx > widthPx * 1.15;
    const cameraDist = 5.2;
    const verticalBudget = heightPx * (isPortrait ? 0.74 : 0.76);
    const horizontalBudget = widthPx * (isPortrait ? 0.86 : 0.68);
    const roseWorldHeight = 3.5;
    const roseWorldWidth = 2.4;
    const fovScale =
      Math.min(
        (verticalBudget * cameraDist) / roseWorldHeight,
        (horizontalBudget * cameraDist) / roseWorldWidth,
        minDimPx * (isPortrait ? 1.92 : 1.52)
      ) * scaleAnim;

    const centerX = widthPx * 0.5;
    // Slight upward offset so the long stem finishes comfortably above the "para ti" caption
    const centerY = heightPx * (isPortrait ? 0.48 : 0.49);

    const { positions, normals, uCoord, layer, materials, indices, vertexCount, triangleCount } =
      this.mesh;

    // 1. Transform all vertices & normals into view/grid space
    for (let v = 0; v < vertexCount; v++) {
      const o = v * 3;
      const vx = positions[o];
      const vy = positions[o + 1] + floatY;
      const vz = positions[o + 2];

      const x1 = vx * cosY + vz * sinY;
      const z1 = -vx * sinY + vz * cosY;

      const y2 = vy * cosP - z1 * sinP;
      const z2 = vy * sinP + z1 * cosP;

      const invZ = 1 / Math.max(0.9, cameraDist - z2);
      const screenX = centerX + x1 * fovScale * invZ;
      const screenY = centerY - y2 * fovScale * invZ;

      this.projX[v] = screenX / cellW;
      this.projY[v] = screenY / cellH;
      this.projZ[v] = z2;
      this.worldY[v] = positions[o + 1];

      const nx = normals[o];
      const ny = normals[o + 1];
      const nz = normals[o + 2];

      const nx1 = nx * cosY + nz * sinY;
      const nz1 = -nx * sinY + nz * cosY;
      this.rotNx[v] = nx1;
      this.rotNy[v] = ny * cosP - nz1 * sinP;
      this.rotNz[v] = ny * sinP + nz1 * cosP;
    }

    // Key light from upper-left-front (gives classic sculptural rose modeling like the reference photo!)
    const keyLx = -0.34;
    const keyLy = 0.68;
    const keyLz = 0.65;
    const hLen = Math.hypot(keyLx, keyLy, keyLz + 1);
    const hx = keyLx / hLen;
    const hy = keyLy / hLen;
    const hz = (keyLz + 1) / hLen;

    // Subtle aurora rim reflection tint
    const auroraPhase = 0.5 + 0.5 * Math.sin(time * 0.55);
    const rimR = 78 + auroraPhase * 95;
    const rimG = 232 - auroraPhase * 85;
    const rimB = 195 + auroraPhase * 55;

    // Bottom-to-top materialization frontier (grows up the long green stem into the crimson bloom!)
    const revealFrontierY = -1.88 + revealEase * 3.85;
    const rampMax = REALISTIC_RAMP.length - 1;

    // 2. Rasterize triangles into GridBuffer with barycentric Z-buffer
    for (let t = 0; t < triangleCount; t++) {
      const i0 = indices[t * 3];
      const i1 = indices[t * 3 + 1];
      const i2 = indices[t * 3 + 2];

      const x0 = this.projX[i0];
      const y0 = this.projY[i0];
      const x1 = this.projX[i1];
      const y1 = this.projY[i1];
      const x2 = this.projX[i2];
      const y2 = this.projY[i2];

      const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
      if (Math.abs(area) < 1e-4) continue;
      const invArea = 1 / area;

      const minC = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
      const maxC = Math.min(cols - 1, Math.ceil(Math.max(x0, x1, x2)));
      const minR = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
      const maxR = Math.min(rows - 1, Math.ceil(Math.max(y0, y1, y2)));

      const z0 = this.projZ[i0];
      const z1 = this.projZ[i1];
      const z2 = this.projZ[i2];

      const wy0 = this.worldY[i0];
      const wy1 = this.worldY[i1];
      const wy2 = this.worldY[i2];

      const nx0 = this.rotNx[i0];
      const ny0 = this.rotNy[i0];
      const nz0 = this.rotNz[i0];
      const nx1 = this.rotNx[i1];
      const ny1 = this.rotNy[i1];
      const nz1 = this.rotNz[i1];
      const nx2 = this.rotNx[i2];
      const ny2 = this.rotNy[i2];
      const nz2 = this.rotNz[i2];

      const u0 = uCoord[i0];
      const u1 = uCoord[i1];
      const u2 = uCoord[i2];
      const l0 = layer[i0];
      const l1 = layer[i1];
      const l2 = layer[i2];
      const mat = materials[i0] as MaterialKind;

      for (let r = minR; r <= maxR; r++) {
        const py = r + 0.5;
        const rowOff = r * cols;

        for (let c = minC; c <= maxC; c++) {
          const px = c + 0.5;

          const w0 = ((x1 - px) * (y2 - py) - (y1 - py) * (x2 - px)) * invArea;
          if (w0 < -0.025) continue;
          const w1 = ((x2 - px) * (y0 - py) - (y2 - py) * (x0 - px)) * invArea;
          if (w1 < -0.025) continue;
          const w2 = 1 - w0 - w1;
          if (w2 < -0.025) continue;

          const z = w0 * z0 + w1 * z1 + w2 * z2;
          const cellIdx = rowOff + c;
          if (z <= this.zBuffer[cellIdx]) continue;

          const wy = w0 * wy0 + w1 * wy1 + w2 * wy2;
          const waveDist = revealFrontierY - wy;
          if (reveal < 0.995) {
            if (waveDist < -0.15) continue;
            if (waveDist < 0.18) {
              const hash =
                Math.sin(c * 12.9898 + r * 78.233 + Math.floor(time * 18) * 0.37) * 43758.5453;
              const frac = hash - Math.floor(hash);
              const prob = (waveDist + 0.15) / 0.33;
              if (frac > prob) continue;
            }
          }

          this.zBuffer[cellIdx] = z;

          let nx = w0 * nx0 + w1 * nx1 + w2 * nx2;
          let ny = w0 * ny0 + w1 * ny1 + w2 * ny2;
          let nz = w0 * nz0 + w1 * nz1 + w2 * nz2;
          const nLen = Math.hypot(nx, ny, nz) || 1;
          nx /= nLen;
          ny /= nLen;
          nz /= nLen;

          if (mat !== MaterialKind.Stem && nz < 0) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }

          const u = clamp(w0 * u0 + w1 * u1 + w2 * u2, 0, 1);
          const lay = clamp(w0 * l0 + w1 * l1 + w2 * l2, 0, 1);

          const ndotl = Math.max(0, nx * keyLx + ny * keyLy + nz * keyLz);
          const wrapDiff = Math.max(0, (nx * keyLx + ny * keyLy + nz * keyLz + 0.4) / 1.4);
          const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
          const fresnel = Math.pow(clamp(1 - Math.abs(nz), 0, 1), 2.2);
          const auroraBounce = Math.max(0, ny * 0.7 + 0.3) * fresnel;

          let outR: number;
          let outG: number;
          let outB: number;
          let lum: number;

          if (mat === MaterialKind.Petal) {
            // Classic red rose shading with crisp petal-by-petal ASCII separation:
            // dark velvety ruby in inner folds, rich medium crimson on the goblet belly,
            // and bright glowing scarlet specifically along each petal's curled top lip!
            const creviceAo = 0.36 + 0.64 * (0.28 * lay + 0.72 * Math.pow(u, 0.85));
            const frontFill = Math.max(0, nz * 0.75 + 0.25) * 0.24;
            const rimEdgeBand = smoothstep(0.8, 0.99, u);
            const spec = Math.pow(ndoth, 18) * (0.22 + 0.78 * u);
            const light = (0.26 + 0.58 * wrapDiff + frontFill) * creviceAo + rimEdgeBand * 0.38;

            // Vivid classic scarlet/crimson red (true rose red matching reference photo)
            const baseR = 186 + u * 70 + rimEdgeBand * 25;
            const baseG = 12 + Math.pow(u, 2.4) * 32 + rimEdgeBand * 24;
            const baseB = 14 + Math.pow(u, 2.6) * 20 + rimEdgeBand * 18;

            outR = baseR * light + spec * 245 + auroraBounce * rimR * 0.12;
            outG = baseG * light + spec * 145 + auroraBounce * rimG * 0.11;
            outB = baseB * light + spec * 138 + auroraBounce * rimB * 0.11;

            // Keep mid-cup in rich mid-ramp glyphs (+ * % #) so curled petal rims (@) & creases (: -) pop clearly!
            lum = clamp(
              0.16 + light * 0.54 + ndotl * 0.14 + spec * 0.42 + rimEdgeBand * 0.28,
              0.16,
              0.99
            );
          } else if (mat === MaterialKind.Stem) {
            // Bright vivid botanical lime-emerald stem so it is super clear and unmistakable!
            const spec = Math.pow(ndoth, 10) * 0.35;
            const light = 0.42 + 0.68 * wrapDiff;
            outR = 92 * light + spec * 168;
            outG = 212 * light + spec * 255 + auroraBounce * 28;
            outB = 54 * light + spec * 110;
            lum = clamp(0.32 + light * 0.56 + spec * 0.35, 0.32, 0.96);
          } else if (mat === MaterialKind.Sepal) {
            // Fresh vibrant green calyx & upward-curving pointed sepals
            const spec = Math.pow(ndoth, 12) * 0.28;
            const light = 0.38 + 0.68 * wrapDiff;
            const tipBoost = u * 28;
            outR = (76 + tipBoost * 0.6) * light + spec * 155;
            outG = (196 + tipBoost) * light + spec * 245;
            outB = (48 + tipBoost * 0.3) * light + spec * 105;
            lum = clamp(0.28 + light * 0.58 + spec * 0.32, 0.25, 0.95);
          } else {
            // Rich garden rose leaves (slightly deeper emerald-forest than the bright stem for clear separation)
            const spec = Math.pow(ndoth, 14) * 0.32;
            const light = 0.3 + 0.74 * wrapDiff;
            const tipLift = u * 20;
            outR = (42 + tipLift * 0.45) * light + spec * 155 + auroraBounce * rimR * 0.14;
            outG = (158 + tipLift) * light + spec * 238 + auroraBounce * rimG * 0.18;
            outB = (62 + tipLift * 0.35) * light + spec * 135 + auroraBounce * rimB * 0.14;
            lum = clamp(0.22 + light * 0.62 + spec * 0.38, 0.18, 0.92);
          }

          // Luminous aurora crystallization flash along the bottom-to-top reveal frontier
          if (reveal < 0.995 && waveDist < 0.28) {
            const edgeGlow = 1 - clamp((waveDist + 0.15) / 0.43, 0, 1);
            const g2 = edgeGlow * edgeGlow;
            outR += g2 * 140;
            outG += g2 * 245;
            outB += g2 * 215;
            lum = Math.min(1, lum + g2 * 0.45);
          }

          const gIdx = Math.min(rampMax, Math.max(0, Math.floor(lum * (rampMax + 0.35))));
          glyphIdx[cellIdx] = REALISTIC_RAMP[gIdx];
          const o = cellIdx * 4;
          rgba[o] = Math.min(255, Math.max(0, Math.round(outR)));
          rgba[o + 1] = Math.min(255, Math.max(0, Math.round(outG)));
          rgba[o + 2] = Math.min(255, Math.max(0, Math.round(outB)));
          rgba[o + 3] = 255;
        }
      }
    }

    // 3. Orbiting 3D magical fairy-dust motes around the rose (depth-tested against Z-buffer!)
    const sparkleAlpha = smoothstep(0.25, 0.95, reveal);
    if (sparkleAlpha > 0.02) {
      for (let i = 0; i < this.sparkles.length; i++) {
        const sp = this.sparkles[i];
        const ang = sp.angleOffset + time * sp.angularSpeed;
        const sx = Math.cos(ang) * sp.radius;
        const sz = Math.sin(ang) * sp.radius;
        const sy =
          sp.heightBase + Math.sin(time * sp.bobSpeed + sp.angleOffset) * sp.heightAmp + floatY;

        const x1 = sx * cosY + sz * sinY;
        const z1 = -sx * sinY + sz * cosY;
        const y2 = sy * cosP - z1 * sinP;
        const z2 = sy * sinP + z1 * cosP;

        const invZ = 1 / Math.max(0.9, cameraDist - z2);
        const col = Math.floor((centerX + x1 * fovScale * invZ) / cellW);
        const row = Math.floor((centerY - y2 * fovScale * invZ) / cellH);

        if (col < 0 || col >= cols || row < 0 || row >= rows) continue;
        const cellIdx = row * cols + col;
        if (z2 <= this.zBuffer[cellIdx]) continue;

        const pulse = 0.45 + 0.55 * Math.sin(time * 2.6 + sp.angleOffset * 3.1);
        const b = pulse * sparkleAlpha;
        if (b < 0.22) continue;

        this.zBuffer[cellIdx] = z2;
        glyphIdx[cellIdx] = b > 0.72 ? GLYPH.STAR : b > 0.48 ? GLYPH.PLUS : GLYPH.DOT;

        const o = cellIdx * 4;
        if (sp.tint === 0) {
          rgba[o] = Math.round(125 * b + 35);
          rgba[o + 1] = Math.round(248 * b);
          rgba[o + 2] = Math.round(215 * b);
        } else if (sp.tint === 1) {
          rgba[o] = Math.round(255 * b);
          rgba[o + 1] = Math.round(192 * b);
          rgba[o + 2] = Math.round(208 * b);
        } else {
          rgba[o] = Math.round(205 * b);
          rgba[o + 1] = Math.round(158 * b);
          rgba[o + 2] = Math.round(255 * b);
        }
        rgba[o + 3] = 255;
      }
    }
  }
}
