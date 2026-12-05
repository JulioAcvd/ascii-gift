import { RoseBeesSimulation, type Bee, type BeeProjectionContext } from './bees';
import { RoseButterflySimulation } from './butterfly';
import { BACKGROUND_RGB, GLYPH, REALISTIC_RAMP } from './palette';
import type { GridBuffer } from './types';

export interface CritterTouchResult {
  kind: 'bee' | 'butterfly';
  /** True on the 3rd bee touch when the bee launches its graceful farewell spiral into the aurora. */
  departed?: boolean;
}

export interface RoseRotationLimits {
  maxYaw: number;
  maxPitchUp: number;
  maxPitchDown: number;
}

/**
 * Constrained rotation bounds (radians):
 * generous enough to admire the open 3D petals, spiral heart, crooked stem, thorns & compound leaves,
 * while keeping the rose gracefully framed on portrait phone screens.
 */
export const DEFAULT_ROSE_LIMITS: RoseRotationLimits = {
  maxYaw: (68 * Math.PI) / 180,
  maxPitchUp: (22 * Math.PI) / 180,
  maxPitchDown: (34 * Math.PI) / 180,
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
  /** Optional normalized gyroscope tilt [-1..1] driving live lighting & subtle parallax. */
  gyroX?: number;
  gyroY?: number;
  /** Optional normalized touch/pointer light direction [-1..1] while dragging. */
  pointerLightX?: number;
  pointerLightY?: number;
  /** Smoothly faded touch light strength [0..1]. */
  pointerLightStrength?: number;
}

const enum MaterialKind {
  Petal = 0,
  Sepal = 1,
  Stem = 2,
  Leaf = 3,
  Thorn = 4,
}

export interface RoseMesh {
  /** Flat xyz positions [x0,y0,z0, ...] */
  positions: Float32Array;
  /** Smooth unit vertex normals [nx0,ny0,nz0, ...] */
  normals: Float32Array;
  /** Per-vertex shading parameter u [0..1] (base->tip) */
  uCoord: Float32Array;
  /** Per-vertex lateral coordinate v [-1..1] (center midrib=0, edges=±1) */
  vCoord: Float32Array;
  /** Per-vertex radial/layer factor [0..1] (inner bud->outer petal, or stem height) */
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
 * Generates an intricate, realistic, open-blooming 3D Garden Rose mesh:
 * - 28 airy, sculpted Fibonacci-spiral petals with distinct dark velvety crevices & curled rims
 * - Lush sculpted green calyx receptacle + 5 slender sepals with delicate upturned tips
 * - Long, slender, organically crooked botanical stem with natural node bends & 5 woody-olive thorns
 * - 3 staggered compound rose leaf branches (petioles + multi-leaflet sprays with central midrib veins)
 */
export function createRoseMesh(): RoseMesh {
  const posList: number[] = [];
  const uList: number[] = [];
  const vList: number[] = [];
  const layerList: number[] = [];
  const matList: number[] = [];
  const idxList: number[] = [];
  const rng = createRng(7717);

  const addVertex = (
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    layer: number,
    mat: MaterialKind
  ): number => {
    const id = posList.length / 3;
    posList.push(x, y, z);
    uList.push(u);
    vList.push(v);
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
        addVertex(x, y, z, u, v, layerVal, mat);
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
      const tPrev = Math.max(0, t - 0.018);
      const tNext = Math.min(1, t + 0.018);
      const [px, py, pz] = evalCenter(tPrev);
      const [nx, ny, nz] = evalCenter(tNext);

      let tx = nx - px;
      let ty = ny - py;
      let tz = nz - pz;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;

      const refX = Math.abs(ty) < 0.9 ? 0 : 1;
      const refY = Math.abs(ty) < 0.9 ? 1 : 0;
      const refZ = 0;

      let ux = ty * refZ - tz * refY;
      let uy = tz * refX - tx * refZ;
      let uz = tx * refY - ty * refX;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;

      const vx = ty * uz - tz * uy;
      const vy = tz * ux - tx * uz;
      const vz = tx * uy - ty * ux;

      const r = evalRadius(t);
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        const ca = Math.cos(a) * r;
        const sa = Math.sin(a) * r;
        // Store cosine around tube in vCoord for subtle longitudinal botanical striations
        addVertex(
          cx + ux * ca + vx * sa,
          cy + uy * ca + vy * sa,
          cz + uz * ca + vz * sa,
          1 - t,
          Math.cos(a),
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

  /** Builds a sculpted 3D botanical rose leaflet with central midrib crease & fine serrated silhouette. */
  const addLeaflet = (
    origin: [number, number, number],
    dir: [number, number, number],
    length: number,
    width: number,
    archLift: number,
    droop: number,
    rollRad: number,
    shadeTint = 0.65
  ) => {
    const [ox, oy, oz] = origin;
    const dLen = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const fx = dir[0] / dLen;
    const fy = dir[1] / dLen;
    const fz = dir[2] / dLen;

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

    let ux = ry * fz - rz * fy;
    let uy = rz * fx - rx * fz;
    let uz = rx * fy - ry * fx;
    if (uy < 0) {
      ux = -ux;
      uy = -uy;
      uz = -uz;
    }

    const cr = Math.cos(rollRad);
    const sr = Math.sin(rollRad);
    const rrx = rx * cr + ux * sr;
    const rry = ry * cr + uy * sr;
    const rrz = rz * cr + uz * sr;
    const uux = -rx * sr + ux * cr;
    const uuy = -ry * sr + uy * cr;
    const uuz = -rz * sr + uz * cr;

    addGridMesh(7, 4, MaterialKind.Leaf, shadeTint, (u, v) => {
      // Subtle botanical serration along the leaf edge
      const serration = 1 + 0.055 * Math.sin(u * Math.PI * 9.0) * Math.sin(u * Math.PI);
      const halfW = Math.max(0.004, width * Math.sin(Math.pow(u, 0.68) * Math.PI) * serration);
      const along = u * length;
      const across = v * halfW;
      const lift = Math.sin(u * Math.PI * 0.74) * archLift - u * u * droop;
      // Distinct central V-midrib fold so the two halves of each leaf catch contrasting light!
      const vCrease = Math.abs(v) * 0.058 * Math.sin(u * Math.PI);
      const upOff = lift + vCrease;

      return [
        ox + fx * along + rrx * across + uux * upOff,
        oy + fy * along + rry * across + uuy * upOff,
        oz + fz * along + rrz * across + uuz * upOff,
      ];
    });
  };

  /** Adds a realistic curved 3D rose thorn sprouting off the stem. */
  const addThorn = (
    origin: [number, number, number],
    angle: number,
    stemR: number,
    length: number,
    hookDown = 0.025
  ) => {
    const [sx, sy, sz] = origin;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const tx = -sa;
    const tz = ca;

    const baseHalfW = 0.018;
    const r0 = stemR * 0.78;
    const vTop = addVertex(sx + ca * r0, sy + 0.044, sz + sa * r0, 0.1, 0, 0.4, MaterialKind.Thorn);
    const vBot = addVertex(sx + ca * r0, sy - 0.038, sz + sa * r0, 0.1, 0, 0.3, MaterialKind.Thorn);
    const vLeft = addVertex(
      sx + ca * r0 + tx * baseHalfW,
      sy + 0.002,
      sz + sa * r0 + tz * baseHalfW,
      0.2,
      -0.8,
      0.5,
      MaterialKind.Thorn
    );
    const vRight = addVertex(
      sx + ca * r0 - tx * baseHalfW,
      sy + 0.002,
      sz + sa * r0 - tz * baseHalfW,
      0.2,
      0.8,
      0.5,
      MaterialKind.Thorn
    );
    const vTip = addVertex(
      sx + ca * (stemR + length),
      sy - hookDown,
      sz + sa * (stemR + length),
      1.0,
      0,
      0.95,
      MaterialKind.Thorn
    );

    idxList.push(vTop, vLeft, vTip);
    idxList.push(vTop, vTip, vRight);
    idxList.push(vBot, vTip, vLeft);
    idxList.push(vBot, vRight, vTip);
  };

  // =========================================================================
  // Refined proportions for mobile portrait framing:
  // Graceful open blossom (y = +0.58..+1.52) atop a long, organically crooked,
  // multi-tone botanical stem (y = +0.50 down to y = -2.02) with 3 staggered
  // compound leaf branches & 5 crisp thorns!
  // =========================================================================
  const BLOSSOM_BASE_Y = 0.58;

  // -------------------------------------------------------------------------
  // 1. Detailed Open-Blooming 3D Garden Rose Blossom (28 organic petals)
  //    Balanced width so blossom & long stem share graceful natural proportions!
  // -------------------------------------------------------------------------
  const PETAL_COUNT = 28;
  for (let k = 0; k < PETAL_COUNT; k++) {
    const p = k / (PETAL_COUNT - 1);
    const jitterAngle = (rng() - 0.5) * 0.13;
    const jitterLen = (rng() - 0.5) * 0.04;
    const jitterTilt = (rng() - 0.5) * 0.045;
    const wavePhase = rng() * Math.PI * 2;
    const asymSkew = (rng() - 0.5) * 0.08;

    const theta = k * GOLDEN_ANGLE + 0.45 + jitterAngle;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    const tierGap = Math.pow(p, 1.15);
    const baseR = 0.028 + 0.135 * tierGap;

    // Graceful realistic open progression: tight central spiral -> airy open outer petals
    const openTilt = 0.11 + 0.74 * Math.pow(p, 1.12) + jitterTilt * (1 - 0.45 * p);
    const petalLen = 0.76 + 0.2 * Math.sin(p * Math.PI * 0.8) + jitterLen * 0.65;

    const maxHalfW = 0.145 + 0.195 * Math.pow(p, 0.84);
    const wrapArc = 1.28 - 0.6 * Math.pow(p, 0.86);
    const lipCurl = 0.028 + 0.14 * Math.pow(p, 1.24);
    const yOffset = (1 - p) * 0.18 - Math.pow(p, 1.8) * 0.05;

    addGridMesh(8, 6, MaterialKind.Petal, p, (u, v) => {
      const uShaped = Math.pow(u, 0.65);
      const widthEnv = Math.sin(uShaped * Math.PI * 0.88 + 0.13) * (0.54 + 0.46 * u);
      const localHalfW = maxHalfW * widthEnv;

      const rimWave =
        Math.pow(u, 2.0) *
        (0.02 * Math.sin(v * Math.PI * 1.4 + wavePhase) + asymSkew * v * 0.11);
      const along = Math.sin(u * Math.PI * 0.52) * petalLen + rimWave;

      const cupDepth = (1 - v * v) * (0.072 + 0.088 * p) * Math.sin(u * Math.PI);

      const curlT = smoothstep(0.58, 1.0, u);
      const curlSq = curlT * curlT;
      const edgeCurl = 0.64 + 0.46 * Math.exp(-v * v * 1.8);
      const radialCurl = curlSq * lipCurl * edgeCurl;
      const dropCurl = curlSq * curlT * lipCurl * 0.42 * edgeCurl;

      const spineBend = openTilt * (0.34 + 0.66 * Math.pow(u, 0.9));
      const radial = baseR + Math.sin(spineBend) * along + radialCurl - cupDepth * 0.36;
      const yLocal =
        BLOSSOM_BASE_Y + yOffset + Math.cos(spineBend) * along - dropCurl + 0.032 * Math.sin(u * Math.PI);

      const phi = v * wrapArc * (0.42 + 0.58 * widthEnv);
      const lateral = v * localHalfW * 0.42;

      const rx = radial * Math.cos(phi) + cupDepth * 0.22;
      const rz = radial * Math.sin(phi) + lateral;

      const wx = rx * cosT - rz * sinT;
      const wz = rx * sinT + rz * cosT;
      return [wx, yLocal, wz];
    });
  }

  // -------------------------------------------------------------------------
  // 2. Detailed Sculpted Botanical Calyx (Swollen Green Base + 5 Curved Sepals)
  // -------------------------------------------------------------------------
  addTube(
    7,
    10,
    MaterialKind.Sepal,
    0.4,
    (t) => [0, BLOSSOM_BASE_Y - 0.15 + t * 0.19, 0],
    (t) => 0.058 + Math.sin(t * Math.PI * 0.78) * 0.135
  );

  const SEPAL_COUNT = 5;
  for (let sIdx = 0; sIdx < SEPAL_COUNT; sIdx++) {
    const theta = (sIdx / SEPAL_COUNT) * Math.PI * 2 + 0.18;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    addGridMesh(7, 3, MaterialKind.Sepal, 0.85, (u, v) => {
      const halfW = Math.max(
        0.004,
        0.105 * Math.pow(1 - u, 1.15) * (0.48 + 0.52 * Math.sin(Math.min(1, u * 1.9) * Math.PI * 0.5))
      );
      const radial = 0.14 + Math.sin(u * Math.PI * 0.6) * 0.34 + u * u * 0.2;
      const y = BLOSSOM_BASE_Y - 0.06 + Math.pow(u, 1.1) * 0.34 - Math.sin(u * Math.PI) * 0.05;
      const lateral = v * halfW;

      const wx = radial * cosT - lateral * sinT;
      const wz = radial * sinT + lateral * cosT;
      return [wx, y, wz];
    });
  }

  // -------------------------------------------------------------------------
  // 3. Long, Slender, Organically Crooked Multi-Tone Rose Stem + 5 Thorns
  //    Subtle botanical zig-zag bends at each leaf node (t=0.31, 0.50, 0.69)
  //    plus organic natural bow & subtle node swellings!
  // -------------------------------------------------------------------------
  const stemPoint = (t: number): [number, number, number] => {
    const y = BLOSSOM_BASE_Y - 0.12 - t * 2.48;
    // Authentic inconsistent botanical stem: gentle upper crook left, subtle bend right at mid-node,
    // organic sway left at lower node, soft natural curve toward base!
    const x =
      -0.125 * Math.sin(t * Math.PI * 1.35) +
      0.088 * Math.sin(t * Math.PI * 2.75 - 0.55) +
      0.032 * Math.sin(t * Math.PI * 4.4 + 0.3) -
      0.05 * t * t;
    const z =
      0.078 * Math.sin(t * Math.PI * 1.2 + 0.15) -
      0.044 * Math.sin(t * Math.PI * 2.45) +
      0.018 * Math.cos(t * Math.PI * 3.8);
    return [x, y, z];
  };

  const stemRadiusAt = (t: number): number => {
    const baseR = t < 0.06 ? 0.068 - t * 0.25 : 0.053 - t * 0.011;
    // Slight realistic botanical node swellings where each leaf petiole emerges
    const n1 = Math.exp(-Math.pow((t - 0.31) / 0.038, 2)) * 0.008;
    const n2 = Math.exp(-Math.pow((t - 0.5) / 0.04, 2)) * 0.009;
    const n3 = Math.exp(-Math.pow((t - 0.69) / 0.04, 2)) * 0.008;
    const ripple = Math.sin(t * 23.0) * 0.0028;
    return Math.max(0.036, baseR + n1 + n2 + n3 + ripple);
  };

  addTube(30, 8, MaterialKind.Stem, 0.72, stemPoint, stemRadiusAt);

  // 5 realistic curved woody-olive thorns alternating naturally down the stem
  const thornSpecs = [
    { t: 0.14, angle: Math.PI - 0.32, len: 0.095 },
    { t: 0.25, angle: 0.28, len: 0.1 },
    { t: 0.41, angle: Math.PI + 0.42, len: 0.105 },
    { t: 0.59, angle: -0.35, len: 0.1 },
    { t: 0.8, angle: Math.PI - 0.2, len: 0.095 },
  ];
  for (const th of thornSpecs) {
    addThorn(stemPoint(th.t), th.angle, stemRadiusAt(th.t), th.len, 0.026);
  }

  // -------------------------------------------------------------------------
  // 4. Three Staggered Compound Rose Leaf Branches (Petioles + Multi-Tone Leaflets)
  //    Each branch has a slender curved petiole + terminal & lateral leaflets
  //    in varied botanical shades (fresh sage, deep emerald, dark forest-jade)!
  // -------------------------------------------------------------------------

  // Branch A — Upper-right delicate young sprig (t = 0.31)
  const [aX, aY, aZ] = stemPoint(0.31);
  const aMid: [number, number, number] = [aX + 0.22, aY + 0.16, aZ + 0.03];
  addTube(
    7,
    5,
    MaterialKind.Stem,
    0.88,
    (t) => [
      aX + (aMid[0] - aX) * t + Math.sin(t * Math.PI) * 0.03,
      aY + (aMid[1] - aY) * t - Math.sin(t * Math.PI) * 0.02,
      aZ + (aMid[2] - aZ) * t,
    ],
    (t) => 0.026 - t * 0.008
  );
  // Young brighter sage-emerald leaflets
  addLeaflet(aMid, [0.92, 0.18, 0.12], 0.52, 0.17, 0.09, 0.09, -0.18, 0.92);
  addLeaflet([aX + 0.13, aY + 0.09, aZ + 0.02], [0.55, 0.48, 0.34], 0.36, 0.13, 0.06, 0.06, 0.22, 0.84);

  // Branch B — Mid-left lush 3-leaflet compound rose branch (t = 0.50)
  const [bX, bY, bZ] = stemPoint(0.5);
  const bTip: [number, number, number] = [bX - 0.3, bY + 0.26, bZ + 0.05];
  addTube(
    8,
    5,
    MaterialKind.Stem,
    0.66,
    (t) => [
      bX + (bTip[0] - bX) * t - Math.sin(t * Math.PI) * 0.045,
      bY + (bTip[1] - bY) * t - Math.sin(t * Math.PI) * 0.035,
      bZ + (bTip[2] - bZ) * t,
    ],
    (t) => 0.03 - t * 0.009
  );
  // Broad sweeping terminal leaflet + 2 flanking lateral leaflets in rich multi-tone greens
  addLeaflet(bTip, [-0.96, 0.04, 0.16], 0.78, 0.23, 0.14, 0.14, 0.2, 0.72);
  addLeaflet([bX - 0.17, bY + 0.15, bZ + 0.03], [-0.55, 0.45, -0.35], 0.48, 0.17, 0.08, 0.08, -0.22, 0.85);
  addLeaflet([bX - 0.18, bY + 0.12, bZ + 0.05], [-0.62, -0.48, 0.32], 0.5, 0.17, 0.08, 0.09, 0.28, 0.46);

  // Branch C — Lower-right graceful cascading 3-leaflet branch (t = 0.69)
  const [cX, cY, cZ] = stemPoint(0.69);
  const cTip: [number, number, number] = [cX + 0.28, cY + 0.22, cZ + 0.04];
  addTube(
    8,
    5,
    MaterialKind.Stem,
    0.58,
    (t) => [
      cX + (cTip[0] - cX) * t + Math.sin(t * Math.PI) * 0.04,
      cY + (cTip[1] - cY) * t - Math.sin(t * Math.PI) * 0.03,
      cZ + (cTip[2] - cZ) * t,
    ],
    (t) => 0.029 - t * 0.009
  );
  addLeaflet(cTip, [0.84, -0.34, 0.16], 0.72, 0.22, 0.12, 0.12, -0.2, 0.62);
  addLeaflet([cX + 0.16, cY + 0.14, cZ + 0.02], [0.64, 0.36, -0.28], 0.52, 0.18, 0.09, 0.09, -0.16, 0.8);
  addLeaflet([cX + 0.15, cY + 0.1, cZ + 0.05], [0.32, -0.74, 0.38], 0.54, 0.18, 0.08, 0.08, 0.25, 0.38);

  // -------------------------------------------------------------------------
  // Compute smooth area-weighted vertex normals
  // -------------------------------------------------------------------------
  const vertexCount = posList.length / 3;
  const positions = new Float32Array(posList);
  const normals = new Float32Array(posList.length);
  const uCoord = new Float32Array(uList);
  const vCoord = new Float32Array(vList);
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
    vCoord,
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
  readonly bees: RoseBeesSimulation;
  readonly butterfly: RoseButterflySimulation;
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
  private overlayZBuffer: Float32Array = new Float32Array(0);
  private twilightShift = 0;

  constructor(seed = 2026) {
    this.mesh = createRoseMesh();
    this.bees = new RoseBeesSimulation(seed + 7016);
    this.butterfly = new RoseButterflySimulation(seed + 5173);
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
    for (let i = 0; i < 110; i++) {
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
        radius: 0.78 + rng() * 0.78,
        heightBase: -1.45 + rng() * 2.95,
        heightAmp: 0.08 + rng() * 0.14,
        angleOffset: rng() * Math.PI * 2,
        angularSpeed: (rng() < 0.5 ? 1 : -1) * (0.2 + rng() * 0.32),
        bobSpeed: 0.7 + rng() * 1.1,
        tint: i % 3,
      });
    }
  }

  /**
   * Advances both the HD 3D honeybee and the 3D Morpho Sapphire butterfly visiting the rose,
   * plus the smooth twilight aurora shift once the honeybee departs.
   */
  stepBees(dt: number, elapsedSec: number): void {
    this.bees.step(dt, elapsedSec);
    this.butterfly.step(dt, elapsedSec, this.bees.departTriggeredAt);

    const targetShift = this.bees.departTriggeredAt !== null ? 1 : 0;
    const safeDt = Math.min(0.05, Math.max(0.0005, dt));
    this.twilightShift += (targetShift - this.twilightShift) * (1 - Math.exp(-0.45 * safeDt));
  }

  /**
   * Checks if a touch/click hits the active bee (kept for compatibility).
   */
  tryStartleBeeAt(xPx: number, yPx: number, elapsedSec: number): Bee | null {
    return this.bees.tryStartleAt(xPx, yPx, elapsedSec);
  }

  /**
   * Checks if a touch/click or brush hits either the Morpho butterfly or the honeybee.
   */
  tryTouchCritterAt(
    xPx: number,
    yPx: number,
    elapsedSec: number,
    beeHitRadiusPx = 56,
    butterflyHitRadiusPx = 66
  ): CritterTouchResult | null {
    const bf = this.butterfly.tryStartleAt(xPx, yPx, elapsedSec, butterflyHitRadiusPx);
    if (bf) {
      return { kind: 'butterfly' };
    }
    const bee = this.bees.tryStartleAt(xPx, yPx, elapsedSec, beeHitRadiusPx);
    if (bee) {
      return { kind: 'bee', departed: bee.state === 'departing' };
    }
    return null;
  }

  /**
   * Phone-shake interaction: triggers the exact same reaction as tapping whichever insect
   * (Morpho Sapphire butterfly or HD honeybee) is currently visiting the rose.
   */
  tryShakeCritter(elapsedSec: number): CritterTouchResult | null {
    const bf = this.butterfly.tryStartleAny(elapsedSec);
    if (bf) {
      return { kind: 'butterfly' };
    }
    const bee = this.bees.tryStartleAny(elapsedSec);
    if (bee) {
      return { kind: 'bee', departed: bee.state === 'departing' };
    }
    return null;
  }

  /**
   * Rasterizes the living ASCII Aurora Borealis sky and 3D sculptural Rose into `grid`.
   * When `overlayGrid` (e.g. 4.2px micro-ASCII) is provided, the HD 3D honeybee and
   * Morpho Sapphire butterfly are rendered at high micro-ASCII density into `overlayGrid`
   * using the rose's exact 3D camera & Z-buffer; otherwise they render directly into `grid`.
   */
  rasterize(grid: GridBuffer, params: AuroraRoseFrameParams, overlayGrid?: GridBuffer): void {
    const { cols, rows, glyphIdx, rgba } = grid;
    const totalCells = cols * rows;
    if (this.zBuffer.length !== totalCells) {
      this.zBuffer = new Float32Array(totalCells);
    }
    this.zBuffer.fill(-1e9);

    if (overlayGrid) {
      overlayGrid.glyphIdx.fill(GLYPH.SPACE);
    }

    const {
      time,
      yaw,
      pitch,
      reveal,
      gyroX = 0,
      gyroY = 0,
      pointerLightX = 0,
      pointerLightY = 0,
      pointerLightStrength = 0,
    } = params;

    // 1. Deep night sky base + multi-plane parallax Aurora Borealis curtains + twinkling stars
    this.renderAuroraSky(grid, time, yaw, pitch, reveal, gyroX, gyroY);

    // 2. 3D Rose + orbiting magical sparkles + HD 3D bee & Morpho butterfly
    if (reveal > 0.005) {
      this.renderRose3D(
        grid,
        time,
        yaw,
        pitch,
        reveal,
        gyroX,
        gyroY,
        pointerLightX,
        pointerLightY,
        pointerLightStrength,
        overlayGrid
      );
    }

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
    reveal: number,
    gyroX = 0,
    gyroY = 0
  ): void {
    const { cols, rows, glyphIdx, rgba } = grid;
    const auroraAwaken = smoothstep(0, 1.8, time);
    const crownLift = reveal * 0.2;
    const clampedGyroX = clamp(gyroX, -1.35, 1.35);
    const clampedGyroY = clamp(gyroY, -1.25, 1.25);

    // Multi-plane holographic window parallax: deeper aurora curtains & distant stars
    // glide further opposite to the rose's foreground shift when tilting the phone.
    const pX = yaw * 0.52 + clampedGyroX * 0.72;
    const pY = pitch * 0.48 + clampedGyroY * 0.62;
    const px1 = pX * 0.145;
    const py1 = pY * 0.072;
    const px2 = pX * 0.215;
    const py2 = pY * 0.105;
    const px3 = pX * 0.085;
    const py3 = pY * 0.042;

    const invCols = 1 / Math.max(1, cols - 1);
    const invRows = 1 / Math.max(1, rows - 1);
    const rampMax = AURORA_RAMP.length - 1;

    for (let r = 0; r < rows; r++) {
      const ny = r * invRows;
      const rowOff = r * cols;
      const lowerClearance = 1 - reveal * 0.78 * smoothstep(0.42, 0.7, ny);
      const sy1 = ny + py1;
      const sy2 = ny + py2;
      const sy3 = ny + py3;

      for (let c = 0; c < cols; c++) {
        const nx = c * invCols;
        const sx1 = nx + px1;
        const sx2 = nx + px2;
        const sx3 = nx + px3;

        // Plane 2B — Midground primary aurora curtain
        const rib1 =
          0.54 -
          crownLift +
          0.08 * Math.sin(sx1 * 4.4 + time * 0.36) +
          0.042 * Math.cos(sx1 * 8.1 - time * 0.28) +
          0.022 * Math.sin(sx1 * 13.0 + time * 0.52);
        const dy1 = rib1 - sy1;
        let band1 = 0;
        let h1 = 0;
        if (dy1 > -0.1 && dy1 < 0.46) {
          const env = dy1 < 0 ? Math.exp(-(dy1 * dy1) / 0.0014) : Math.exp(-dy1 / 0.175);
          const rays =
            0.52 +
            0.48 *
              Math.sin(
                sx1 * 24.0 + Math.sin(sx1 * 6.5 + time * 0.45) * 2.4 - time * 0.92 + dy1 * 3.5
              );
          band1 = env * rays;
          h1 = clamp(dy1 / 0.32, 0, 1);
        }

        // Plane 2A — Distant upper aurora curtain (strongest parallax depth)
        const rib2 =
          0.4 -
          crownLift * 0.85 +
          0.068 * Math.cos(sx2 * 5.2 - time * 0.27 + 1.4) +
          0.036 * Math.sin(sx2 * 9.8 + time * 0.41);
        const dy2 = rib2 - sy2;
        let band2 = 0;
        let h2 = 0;
        if (dy2 > -0.09 && dy2 < 0.4) {
          const env = dy2 < 0 ? Math.exp(-(dy2 * dy2) / 0.0016) : Math.exp(-dy2 / 0.16);
          const rays =
            0.5 +
            0.5 *
              Math.cos(
                sx2 * 19.5 - Math.sin(sx2 * 5.0 - time * 0.35) * 2.0 + time * 0.78 - dy2 * 2.8
              );
          band2 = env * rays * 0.78;
          h2 = clamp(0.2 + dy2 / 0.28, 0, 1);
        }

        // Plane 2C — Lower closer aurora ribbon (gentler parallax depth)
        const rib3 =
          0.68 -
          crownLift * 1.1 +
          0.06 * Math.sin(sx3 * 3.6 - time * 0.22 + 2.8) +
          0.03 * Math.cos(sx3 * 7.4 + time * 0.33);
        const dy3 = rib3 - sy3;
        let band3 = 0;
        let h3 = 0;
        if (dy3 > -0.08 && dy3 < 0.34) {
          const env = dy3 < 0 ? Math.exp(-(dy3 * dy3) / 0.0015) : Math.exp(-dy3 / 0.14);
          const rays = 0.55 + 0.45 * Math.sin(sx3 * 16.0 + time * 0.65);
          band3 = env * rays * (0.72 - reveal * 0.58);
          h3 = clamp(dy3 / 0.28, 0, 1);
        }

        const totalIntensity = clamp(
          (band1 + band2 + band3) * auroraAwaken * lowerClearance,
          0,
          1.3
        );
        const idx = rowOff + c;

        if (totalIntensity > 0.085) {
          const normI = clamp((totalIntensity - 0.085) / 1.12, 0, 1);
          const weightSum = band1 + band2 + band3 + 1e-4;
          const h = (h1 * band1 + h2 * band2 + h3 * band3) / weightSum;

          let ar: number;
          let ag: number;
          let ab: number;
          if (h < 0.36) {
            const t = h / 0.36;
            ar = 36 + t * 14;
            ag = 242 - t * 32;
            ab = 152 + t * 84;
          } else if (h < 0.72) {
            const t = (h - 0.36) / 0.36;
            ar = 50 + t * 112;
            ag = 210 - t * 114;
            ab = 236 + t * 16;
          } else {
            const t = (h - 0.72) / 0.28;
            ar = 162 + t * 70;
            ag = 96 - t * 18;
            ab = 252 - t * 50;
          }

          // Subtle dreamy starlight-violet & warm gold shift as the Morpho Sapphire butterfly arrives!
          if (this.twilightShift > 0.01) {
            const tw = this.twilightShift * 0.52;
            const twR = h < 0.45 ? 112 + h * 140 : 178 + (h - 0.45) * 115;
            const twG = h < 0.45 ? 132 + h * 70 : 108 + (h - 0.45) * 135;
            const twB = h < 0.65 ? 248 : 248 - (h - 0.65) * 240;
            ar = ar * (1 - tw) + twR * tw;
            ag = ag * (1 - tw) + twG * tw;
            ab = ab * (1 - tw) + twB * tw;
          }

          const boost = 0.22 + normI * 0.82;
          const outR = Math.min(255, Math.round(BACKGROUND_RGB[0] + ar * boost));
          const outG = Math.min(255, Math.round(BACKGROUND_RGB[1] + ag * boost));
          const outB = Math.min(255, Math.round(BACKGROUND_RGB[2] + ab * boost));

          let gIdx = Math.min(rampMax, Math.floor(normI * (rampMax + 0.3)));
          if (normI > 0.28 && normI < 0.65 && ((c + r) & 3) === 0) {
            gIdx = 6; // GLYPH.PIPE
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

    const starBaseShiftX = yaw * 0.048 + clampedGyroX * 0.135;
    const starBaseShiftY = pitch * 0.028 + clampedGyroY * 0.082;
    for (let i = 0; i < this.stars.length; i++) {
      const st = this.stars[i];
      // Distant faint stars glide further behind the window than brighter closer stars
      const farFactor = 1.25 - 0.65 * st.depth;
      const sx = ((st.nx - starBaseShiftX * farFactor) % 1 + 1) % 1;
      const sy = ((st.ny - starBaseShiftY * farFactor) % 1 + 1) % 1;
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
    reveal: number,
    gyroX: number,
    gyroY: number,
    pointerLightX: number,
    pointerLightY: number,
    pointerLightStrength: number,
    overlayGrid?: GridBuffer
  ): void {
    const { cols, rows, cellW, cellH, glyphIdx, rgba } = grid;
    const widthPx = cols * cellW;
    const heightPx = rows * cellH;
    const minDimPx = Math.min(widthPx, heightPx);

    const revealEase = smoothstep(0, 1, reveal);
    const scaleAnim = 0.84 + 0.16 * revealEase;
    const entranceYaw = (1 - revealEase) * 0.26;
    const idleYaw = Math.sin(time * 0.52) * 0.042;
    const idlePitch = Math.sin(time * 0.4 + 1.1) * 0.02;
    const floatY = Math.sin(time * 1.1) * 0.024;

    // Hero resting pose: romantic 3/4 elevated view revealing the full layered rose spiral
    // while keeping the crooked green stem and compound leaves framed gracefully underneath!
    const RESTING_YAW = 0.12;
    const RESTING_PITCH = 0.54;
    const totalYaw = RESTING_YAW + yaw + entranceYaw + idleYaw;
    const totalPitch = RESTING_PITCH + pitch + idlePitch;

    const cosY = Math.cos(totalYaw);
    const sinY = Math.sin(totalYaw);
    const cosP = Math.cos(totalPitch);
    const sinP = Math.sin(totalPitch);

    const isPortrait = heightPx > widthPx * 1.15;
    const cameraDist = 5.45;
    // Balanced portrait composition: blossom sits gracefully in the upper half (~58% width),
    // while the long detailed crooked stem & 3 compound leaf branches fill down toward "para ti"!
    const verticalBudget = heightPx * (isPortrait ? 0.78 : 0.8);
    const horizontalBudget = widthPx * (isPortrait ? 0.82 : 0.68);
    const roseWorldHeight = 3.72;
    const roseWorldWidth = 2.45;
    const fovScale =
      Math.min(
        (verticalBudget * cameraDist) / roseWorldHeight,
        (horizontalBudget * cameraDist) / roseWorldWidth,
        minDimPx * (isPortrait ? 1.88 : 1.52)
      ) * scaleAnim;

    const clampedGyroX = clamp(gyroX, -1.35, 1.35);
    const clampedGyroY = clamp(gyroY, -1.25, 1.25);
    // Plane 3 (Hero subject): off-axis holographic window translation opposite to the sky/aurora
    // so tilting the phone makes the 3D rose, honeybee & Morpho butterfly visibly float forward!
    const roseParallaxX = clampedGyroX * Math.min(20, widthPx * 0.048);
    const roseParallaxY = clampedGyroY * Math.min(12, heightPx * 0.015);
    const centerX = widthPx * 0.5 + roseParallaxX;
    const centerY = heightPx * (isPortrait ? 0.44 : 0.46) + roseParallaxY;

    const { positions, normals, uCoord, vCoord, layer, materials, indices, vertexCount, triangleCount } =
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

    // =========================================================================
    // Carefully calibrated 3-source 3D lighting (pre-balanced for fluorescent CRT
    // so petals stay richly saturated crimson/rose without EVER blowing out white!)
    // =========================================================================
    let keyLx = 0.62 + gyroX * 0.78;
    let keyLy = 0.52 - gyroY * 0.55;
    let keyLz = 0.42;
    const keyLen = Math.hypot(keyLx, keyLy, keyLz) || 1;
    keyLx /= keyLen;
    keyLy /= keyLen;
    keyLz /= keyLen;

    const hKeyLen = Math.hypot(keyLx, keyLy, keyLz + 1);
    const hx = keyLx / hKeyLen;
    const hy = keyLy / hKeyLen;
    const hz = (keyLz + 1) / hKeyLen;

    let aurLx = -0.68 - Math.sin(time * 0.42) * 0.24 + gyroX * 0.24;
    let aurLy = 0.64 + Math.cos(time * 0.35) * 0.14 - gyroY * 0.2;
    let aurLz = 0.34;
    const aurLen = Math.hypot(aurLx, aurLy, aurLz) || 1;
    aurLx /= aurLen;
    aurLy /= aurLen;
    aurLz /= aurLen;

    const hAurLen = Math.hypot(aurLx, aurLy, aurLz + 1);
    const ahx = aurLx / hAurLen;
    const ahy = aurLy / hAurLen;
    const ahz = (aurLz + 1) / hAurLen;

    let ptrLx = pointerLightX * 0.82;
    let ptrLy = -pointerLightY * 0.72;
    let ptrLz = 0.65;
    const ptrLen = Math.hypot(ptrLx, ptrLy, ptrLz) || 1;
    ptrLx /= ptrLen;
    ptrLy /= ptrLen;
    ptrLz /= ptrLen;
    const hPtrLen = Math.hypot(ptrLx, ptrLy, ptrLz + 1);
    const phx = ptrLx / hPtrLen;
    const phy = ptrLy / hPtrLen;
    const phz = (ptrLz + 1) / hPtrLen;

    const auroraPhase = 0.5 + 0.5 * Math.sin(time * 0.52);
    // For foliage: authentic emerald/cyan/violet aurora rim
    const foliageRimR = 54 + auroraPhase * 88;
    const foliageRimG = 210 - auroraPhase * 74;
    const foliageRimB = 164 + auroraPhase * 52;
    // For crimson petals: warm magenta-violet aurora bounce (avoids adding green onto red -> never washes white!)
    const petalRimR = 148 + auroraPhase * 42;
    const petalRimG = 24 + auroraPhase * 16;
    const petalRimB = 128 + auroraPhase * 68;

    // Bottom-to-top aurora crystallization frontier across the full long stem & rose head
    const revealFrontierY = -2.18 + revealEase * 4.1;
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
      const v0 = vCoord[i0];
      const v1 = vCoord[i1];
      const v2 = vCoord[i2];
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

          if ((mat === MaterialKind.Petal || mat === MaterialKind.Leaf || mat === MaterialKind.Sepal) && nz < 0) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }

          const u = clamp(w0 * u0 + w1 * u1 + w2 * u2, 0, 1);
          const vVal = clamp(w0 * v0 + w1 * v1 + w2 * v2, -1, 1);
          const lay = clamp(w0 * l0 + w1 * l1 + w2 * l2, 0, 1);

          const ndotlKey = Math.max(0, nx * keyLx + ny * keyLy + nz * keyLz);
          const wrapKey = Math.max(0, (nx * keyLx + ny * keyLy + nz * keyLz + 0.24) / 1.24);
          const ndothKey = Math.max(0, nx * hx + ny * hy + nz * hz);

          const ndotlAur = Math.max(0, nx * aurLx + ny * aurLy + nz * aurLz);
          const ndothAur = Math.max(0, nx * ahx + ny * ahy + nz * ahz);

          const touchDiff =
            pointerLightStrength > 0.01
              ? Math.max(0, nx * ptrLx + ny * ptrLy + nz * ptrLz) * pointerLightStrength
              : 0;
          const touchSpec =
            pointerLightStrength > 0.01
              ? Math.pow(Math.max(0, nx * phx + ny * phy + nz * phz), 16) * pointerLightStrength
              : 0;

          const fresnel = Math.pow(clamp(1 - Math.abs(nz), 0, 1), 2.1);
          const auroraRim = ndotlAur * 0.52 + Math.max(0, ny * 0.65 + 0.35) * fresnel * 0.65;

          let outR: number;
          let outG: number;
          let outB: number;
          let lum: number;

          if (mat === MaterialKind.Petal) {
            // Pre-balanced for fluorescent CRT bloom:
            // deep velvety wine shadows, rich saturated rose-crimson body,
            // delicate warm rose-pink highlights ONLY on curled lips (never clipped white!)
            const outerBellyLift = smoothstep(0.48, 1.0, lay) * 0.22;
            const creviceAo =
              0.26 + outerBellyLift + (0.74 - outerBellyLift) * (0.28 * lay + 0.72 * Math.pow(u, 0.9));
            const rimEdge = smoothstep(0.8, 0.99, u);
            // Subtle darker margin on petal sides helps neighboring petals read distinctly
            const sideShadow = 1 - Math.pow(Math.abs(vVal), 2.6) * 0.18;

            const moonSpec = Math.pow(ndothKey, 18) * (0.2 + 0.55 * u);
            const aurSpec = Math.pow(ndothAur, 12) * (0.14 + 0.36 * u);

            const keyLight =
              (0.24 + 0.72 * wrapKey + touchDiff * 0.22) * creviceAo * sideShadow + rimEdge * 0.2;

            // Rich velvety rose-crimson base (controlled G & B so fluorescent CRT enhances rose color, never washes white)
            const baseR = 162 + u * 78 + lay * 12;
            const baseG = 16 + u * 28 + Math.pow(u, 2.8) * 30;
            const baseB = 46 + u * 38 + Math.pow(u, 2.4) * 30;

            outR = Math.min(
              238,
              baseR * keyLight +
                (moonSpec * 108 + touchSpec * 62) +
                (auroraRim * 0.22 + aurSpec * 0.24) * petalRimR
            );
            outG = Math.min(
              108,
              baseG * keyLight +
                (moonSpec * 52 + touchSpec * 30) +
                (auroraRim * 0.22 + aurSpec * 0.24) * petalRimG
            );
            outB = Math.min(
              138,
              baseB * keyLight +
                (moonSpec * 68 + touchSpec * 38) +
                (auroraRim * 0.22 + aurSpec * 0.24) * petalRimB
            );

            // Broad ASCII tonal range: dark crevices use :;-~, body uses =+*%, curled rims hit #%@ (never washed out!)
            lum = clamp(
              0.2 +
                keyLight * 0.56 +
                ndotlKey * 0.16 +
                moonSpec * 0.3 +
                auroraRim * 0.12 +
                rimEdge * 0.14,
              0.2,
              0.92
            );
          } else if (mat === MaterialKind.Thorn) {
            // Warm woody-olive / rosewood thorn accent with bright tip catch-light!
            const tipGlow = Math.pow(u, 1.3);
            const artLight = 0.55 + 0.45 * wrapKey;
            outR = (88 + tipGlow * 68) * artLight;
            outG = (96 + tipGlow * 34) * artLight;
            outB = (52 + tipGlow * 22) * artLight;
            lum = clamp(0.45 + tipGlow * 0.38, 0.42, 0.86);
          } else if (mat === MaterialKind.Stem) {
            // Multi-tone botanical stem: sunlit fresh olive-sage ridge + deep pine-emerald body +
            // cool nocturnal moss shadow + crafted detail fill light so the slender crooked stem reads crisply!
            const ridge = clamp(ndotlKey * 0.85 + Math.max(0, nx * 0.5 + nz * 0.5) * 0.35, 0, 1);
            const moonSpec = Math.pow(ndothKey, 10) * 0.32;
            // Subtle warm-sage to cool-forest gradient along stem circumference & height
            const heightWarmth = 0.35 + 0.65 * u;
            const artFill = 0.46 + 0.54 * wrapKey + touchDiff * 0.24;

            // Deep pine shadow -> rich botanical sage -> sunlit olive-lime ridge
            const baseR = 26 + ridge * 68 * heightWarmth;
            const baseG = 104 + ridge * 82 + heightWarmth * 18;
            const baseB = 56 + (1 - ridge) * 28;

            outR = baseR * artFill + moonSpec * 105 + auroraRim * foliageRimR * 0.16;
            outG = baseG * artFill + moonSpec * 155 + auroraRim * foliageRimG * 0.22;
            outB = baseB * artFill + moonSpec * 95 + auroraRim * foliageRimB * 0.18;

            lum = clamp(0.34 + artFill * 0.38 + ridge * 0.16 + moonSpec * 0.24, 0.34, 0.86);
          } else if (mat === MaterialKind.Sepal) {
            // Fresh botanical pistachio-emerald calyx cradling the crimson blossom
            const moonSpec = Math.pow(ndothKey, 12) * 0.26;
            const artFill = 0.42 + 0.58 * wrapKey + touchDiff * 0.2;
            const tipSage = Math.pow(u, 1.2);

            const baseR = 44 + tipSage * 52;
            const baseG = 136 + tipSage * 56;
            const baseB = 54 + tipSage * 20;

            outR = baseR * artFill + moonSpec * 100 + auroraRim * foliageRimR * 0.15;
            outG = baseG * artFill + moonSpec * 150 + auroraRim * foliageRimG * 0.2;
            outB = baseB * artFill + moonSpec * 90 + auroraRim * foliageRimB * 0.16;

            lum = clamp(0.28 + artFill * 0.44 + tipSage * 0.14 + moonSpec * 0.2, 0.26, 0.85);
          } else {
            // Rich multi-tone compound rose leaves:
            // - Brighter celadon-sage central midrib vein (|v| near 0)
            // - Varied leaf-to-leaf botanical hue via `lay` (young olive-sage -> deep forest jade -> dark teal-green)
            // - Subtle moonlight edge rim along leaf tips & margins
            const midrib = Math.exp(-Math.pow(vVal / 0.22, 2)) * (1 - u * 0.35);
            const margin = smoothstep(0.65, 1.0, Math.abs(vVal));
            const moonSpec = Math.pow(ndothKey, 12) * 0.3;
            const artFill = 0.36 + 0.64 * wrapKey + touchDiff * 0.22;

            // Multi-tone green variation across leaflets (lay: 0.38 dark jade .. 0.92 young sage)
            const baseR = 20 + lay * 46 + midrib * 44;
            const baseG = 96 + lay * 64 + midrib * 42 + u * 16;
            const baseB = 54 + (1 - lay) * 34 + margin * 26 + midrib * 16;

            outR = baseR * artFill + moonSpec * 110 + auroraRim * foliageRimR * 0.2;
            outG = baseG * artFill + moonSpec * 165 + auroraRim * foliageRimG * 0.26;
            outB = baseB * artFill + moonSpec * 120 + auroraRim * foliageRimB * 0.22;

            lum = clamp(
              0.22 + artFill * 0.48 + midrib * 0.16 + moonSpec * 0.26 + auroraRim * 0.14,
              0.2,
              0.86
            );
          }

          if (reveal < 0.995 && waveDist < 0.28) {
            const edgeGlow = 1 - clamp((waveDist + 0.15) / 0.43, 0, 1);
            const g2 = edgeGlow * edgeGlow;
            outR += g2 * 125;
            outG += g2 * 225;
            outB += g2 * 195;
            lum = Math.min(0.95, lum + g2 * 0.42);
          }

          const gIdx = Math.min(rampMax, Math.max(0, Math.floor(lum * (rampMax + 0.3))));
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
        // Plane 4: sparkles orbiting in front of the rose (z2 > 0) get subtle extra foreground parallax
        const fgDepth = Math.max(0, z2);
        const spParallaxX = clampedGyroX * fgDepth * 8.5;
        const spParallaxY = clampedGyroY * fgDepth * 5.0;
        const col = Math.floor((centerX + x1 * fovScale * invZ + spParallaxX) / cellW);
        const row = Math.floor((centerY - y2 * fovScale * invZ + spParallaxY) / cellH);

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
          rgba[o] = Math.round(115 * b + 30);
          rgba[o + 1] = Math.round(230 * b);
          rgba[o + 2] = Math.round(200 * b);
        } else if (sp.tint === 1) {
          rgba[o] = Math.round(235 * b);
          rgba[o + 1] = Math.round(165 * b);
          rgba[o + 2] = Math.round(182 * b);
        } else {
          rgba[o] = Math.round(190 * b);
          rgba[o + 1] = Math.round(142 * b);
          rgba[o + 2] = Math.round(240 * b);
        }
        rgba[o + 3] = 255;
      }
    }

    // 4. HD 3D Honeybee & 3D Morpho Sapphire Butterfly (shared 3D camera, Z-buffer & 3-source lighting)
    const critterProj: BeeProjectionContext = {
      cosY,
      sinY,
      cosP,
      sinP,
      floatY,
      cameraDist,
      fovScale,
      centerX,
      centerY,
      time,
      keyLx,
      keyLy,
      keyLz,
      hx,
      hy,
      hz,
      aurLx,
      aurLy,
      aurLz,
      ahx,
      ahy,
      ahz,
      ptrLx,
      ptrLy,
      ptrLz,
      phx,
      phy,
      phz,
      pointerLightStrength,
      auroraPhase,
    };

    if (overlayGrid) {
      const oCols = overlayGrid.cols;
      const oRows = overlayGrid.rows;
      const oTotal = oCols * oRows;
      if (this.overlayZBuffer.length !== oTotal) {
        this.overlayZBuffer = new Float32Array(oTotal);
      }

      // Map coarse rose Z-buffer into the fine micro-ASCII overlay Z-buffer for exact 3D depth occlusion
      const scaleX = overlayGrid.cellW / cellW;
      const scaleY = overlayGrid.cellH / cellH;
      for (let r = 0; r < oRows; r++) {
        const srcR = Math.min(rows - 1, Math.floor((r + 0.5) * scaleY));
        const srcRowOff = srcR * cols;
        const dstRowOff = r * oCols;
        for (let c = 0; c < oCols; c++) {
          const srcC = Math.min(cols - 1, Math.floor((c + 0.5) * scaleX));
          this.overlayZBuffer[dstRowOff + c] = this.zBuffer[srcRowOff + srcC];
        }
      }

      this.bees.rasterize(overlayGrid, this.overlayZBuffer, critterProj, true);
      this.butterfly.rasterize(overlayGrid, this.overlayZBuffer, critterProj);

      // Clear underlying coarse rose characters strictly behind opaque micro-ASCII insect body/wing cells
      // so the rose never bleeds through dark chitin stripes or velvet sapphire wing borders!
      const oGlyphs = overlayGrid.glyphIdx;
      const oRgba = overlayGrid.rgba;
      for (let r = 0; r < oRows; r++) {
        const srcR = Math.min(rows - 1, Math.floor((r + 0.5) * scaleY));
        const srcRowOff = srcR * cols;
        const dstRowOff = r * oCols;
        for (let c = 0; c < oCols; c++) {
          const oIdx = dstRowOff + c;
          if (oGlyphs[oIdx] !== GLYPH.SPACE && oRgba[oIdx * 4 + 3] === 255) {
            const srcC = Math.min(cols - 1, Math.floor((c + 0.5) * scaleX));
            glyphIdx[srcRowOff + srcC] = GLYPH.SPACE;
          }
        }
      }
    } else {
      this.bees.rasterize(grid, this.zBuffer, critterProj, false);
      this.butterfly.rasterize(grid, this.zBuffer, critterProj);
    }
  }
}
