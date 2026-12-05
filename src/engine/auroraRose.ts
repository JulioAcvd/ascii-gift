import { BACKGROUND_RGB, GLYPH, REALISTIC_RAMP } from './palette';
import type { GridBuffer } from './types';

export interface RoseRotationLimits {
  maxYaw: number;
  maxPitchUp: number;
  maxPitchDown: number;
}

/**
 * Constrained rotation bounds (radians):
 * generous enough to admire the 3D petals, spiral heart, stem & leaves,
 * while keeping the rose gracefully framed on portrait phone screens.
 */
export const DEFAULT_ROSE_LIMITS: RoseRotationLimits = {
  maxYaw: (58 * Math.PI) / 180,
  maxPitchUp: (28 * Math.PI) / 180,
  maxPitchDown: (22 * Math.PI) / 180,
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
 * Generates a complete, watertight sculptural 3D Rose mesh:
 * - 26 Fibonacci-spiral layered petals with cupped interiors & outward-curled lips
 * - 5 pointed green sepals underneath the blossom
 * - S-curved botanical stem with subtle thorns
 * - 2 arched 3D rose leaves with central midrib crease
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

  const BLOSSOM_Y = 0.44;

  // -------------------------------------------------------------------------
  // 1. 26 Layered Fibonacci-Spiral Rose Petals
  // -------------------------------------------------------------------------
  const PETAL_COUNT = 26;
  for (let k = 0; k < PETAL_COUNT; k++) {
    const p = k / (PETAL_COUNT - 1); // 0 = tight inner bud, 1 = full outer bloom
    const theta = k * GOLDEN_ANGLE;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    const baseR = 0.032 + 0.165 * Math.pow(p, 1.15);
    const petalLen = 0.36 + 0.46 * Math.pow(p, 0.82);
    const maxWidth = 0.18 + 0.36 * Math.pow(p, 0.85);
    const openTilt = 0.12 + 1.06 * Math.pow(p, 1.16);
    const curlStrength = 0.06 + 0.34 * Math.pow(p, 1.25);
    const wrapArc = 0.92 - 0.38 * p;
    const yBaseOffset = -0.05 * p;

    addGridMesh(5, 5, MaterialKind.Petal, p, (u, v) => {
      // Sculpted rounded-heart petal silhouette
      const widthEnv = Math.sin(Math.pow(u, 0.68) * Math.PI * 0.9 + 0.12);
      const upperFullness = 0.48 + 0.52 * Math.sin(u * Math.PI * 0.62);
      const localHalfW = maxWidth * widthEnv * upperFullness;

      // Subtle central rose-lip notch at the upper rim
      const tipNotch = u > 0.72 ? -0.045 * ((u - 0.72) / 0.28) * Math.cos(v * Math.PI * 0.5) : 0;

      // Local height along petal spine + outward opening tilt
      const s = u * petalLen + tipNotch;
      const cupDepth = (1 - v * v) * (0.08 + 0.1 * p) * Math.sin(u * Math.PI);

      // Characteristic outward-curling rose petal lip near u -> 1
      const lipT = Math.max(0, (u - 0.5) / 0.5);
      const lipCurl = lipT * lipT * curlStrength * (1 - 0.3 * v * v);
      const curlDrop = lipT * lipT * lipT * curlStrength * 0.48;

      const radial = baseR + Math.sin(openTilt) * s + lipCurl - cupDepth * 0.45;
      const yLocal = BLOSSOM_Y + yBaseOffset + Math.cos(openTilt) * s - curlDrop + 0.03 * Math.sin(u * Math.PI);

      // Wrap petal laterally around the bud axis so inner petals form an unmistakable swirl
      const phi = v * wrapArc * (0.45 + 0.55 * widthEnv);
      const lateral = v * localHalfW * 0.62;

      const rx = radial * Math.cos(phi) + cupDepth * 0.25;
      const rz = radial * Math.sin(phi) + lateral;

      // Rotate petal around blossom Y axis by golden-angle theta
      const wx = rx * cosT - rz * sinT;
      const wz = rx * sinT + rz * cosT;
      return [wx, yLocal, wz];
    });
  }

  // -------------------------------------------------------------------------
  // 2. 5 Pointed Green Sepals (Calyx underneath the blossom)
  // -------------------------------------------------------------------------
  const SEPAL_COUNT = 5;
  for (let sIdx = 0; sIdx < SEPAL_COUNT; sIdx++) {
    const theta = (sIdx / SEPAL_COUNT) * Math.PI * 2 + 0.35;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    addGridMesh(4, 2, MaterialKind.Sepal, 0.5, (u, v) => {
      const halfW = 0.095 * (1 - u * 0.88) * Math.sin(Math.min(1, u * 1.45) * Math.PI * 0.5 + 0.25);
      const radial = 0.07 + u * 0.44;
      // Arch gently outward then droop down at the pointed tips
      const y = BLOSSOM_Y - 0.06 + Math.sin(u * Math.PI * 0.7) * 0.06 - u * u * 0.22;
      const lateral = v * halfW;

      const wx = radial * cosT - lateral * sinT;
      const wz = radial * sinT + lateral * cosT;
      return [wx, y, wz];
    });
  }

  // -------------------------------------------------------------------------
  // 3. Graceful S-Curved 3D Stem
  // -------------------------------------------------------------------------
  const stemPoint = (t: number): [number, number, number] => {
    const y = BLOSSOM_Y - 0.08 - t * 1.38;
    const x = Math.sin(t * Math.PI * 1.18) * 0.085 - t * 0.03;
    const z = Math.sin(t * Math.PI * 0.85) * 0.045;
    return [x, y, z];
  };

  const stemSegs = 14;
  const stemSides = 6;
  const stemBase = posList.length / 3;
  for (let i = 0; i <= stemSegs; i++) {
    const t = i / stemSegs;
    const [cx, cy, cz] = stemPoint(t);
    // Slightly thicker receptacle right under the flower
    const r = i === 0 ? 0.085 : i === 1 ? 0.062 : 0.048 - t * 0.01;
    for (let j = 0; j < stemSides; j++) {
      const a = (j / stemSides) * Math.PI * 2;
      addVertex(cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r, 1 - t, 0.5, MaterialKind.Stem);
    }
  }
  for (let i = 0; i < stemSegs; i++) {
    for (let j = 0; j < stemSides; j++) {
      const nextJ = (j + 1) % stemSides;
      const a = stemBase + i * stemSides + j;
      const b = stemBase + i * stemSides + nextJ;
      const c = stemBase + (i + 1) * stemSides + j;
      const d = stemBase + (i + 1) * stemSides + nextJ;
      idxList.push(a, c, b);
      idxList.push(b, c, d);
    }
  }

  // Tiny sculpted thorns on the stem
  const thorns = [
    { t: 0.28, angle: 0.5 },
    { t: 0.56, angle: Math.PI + 0.35 },
    { t: 0.78, angle: -0.4 },
  ];
  for (const th of thorns) {
    const [sx, sy, sz] = stemPoint(th.t);
    const ca = Math.cos(th.angle);
    const sa = Math.sin(th.angle);
    const v0 = addVertex(sx + ca * 0.035, sy + 0.035, sz + sa * 0.035, 0.3, 0.3, MaterialKind.Stem);
    const v1 = addVertex(sx + ca * 0.035, sy - 0.025, sz + sa * 0.035, 0.3, 0.3, MaterialKind.Stem);
    const v2 = addVertex(sx + ca * 0.115, sy - 0.008, sz + sa * 0.115, 0.85, 0.8, MaterialKind.Stem);
    idxList.push(v0, v1, v2);
  }

  // -------------------------------------------------------------------------
  // 4. Two Sculpted 3D Rose Leaves
  // -------------------------------------------------------------------------
  const leaves = [
    { t: 0.38, dirX: -1, yaw: -0.28, length: 0.56, width: 0.21, lift: 0.14 },
    { t: 0.62, dirX: 1, yaw: 0.24, length: 0.52, width: 0.19, lift: 0.1 },
  ];

  for (const lf of leaves) {
    const [ox, oy, oz] = stemPoint(lf.t);
    const cosY = Math.cos(lf.yaw);
    const sinY = Math.sin(lf.yaw);

    addGridMesh(5, 4, MaterialKind.Leaf, 0.7, (u, v) => {
      // Pointed botanical rose-leaf silhouette (tiny epsilon prevents degenerate zero-area tip normals)
      const halfW = Math.max(0.004, lf.width * Math.sin(Math.pow(u, 0.72) * Math.PI));
      const along = 0.04 + u * lf.length;
      const archY = Math.sin(u * Math.PI * 0.78) * lf.lift - u * u * 0.12;
      // V-crease along midrib for authentic 3D light catch
      const creaseY = Math.abs(v) * 0.055 * Math.sin(u * Math.PI);
      const localX = along * lf.dirX;
      const localZ = v * halfW;

      const wx = ox + localX * cosY - localZ * sinY;
      const wy = oy + archY + creaseY;
      const wz = oz + localX * sinY + localZ * cosY;
      return [wx, wy, wz];
    });
  }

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
    for (let i = 0; i < 95; i++) {
      this.stars.push({
        nx: rng(),
        ny: rng() * 0.92,
        depth: 0.25 + rng() * 0.75,
        phase: rng() * Math.PI * 2,
        speed: 0.6 + rng() * 1.4,
        glyph: starGlyphs[Math.floor(rng() * starGlyphs.length)],
      });
    }

    this.sparkles = [];
    for (let i = 0; i < 28; i++) {
      this.sparkles.push({
        radius: 0.68 + rng() * 0.72,
        heightBase: -0.75 + rng() * 1.65,
        heightAmp: 0.08 + rng() * 0.14,
        angleOffset: rng() * Math.PI * 2,
        angularSpeed: (rng() < 0.5 ? 1 : -1) * (0.22 + rng() * 0.34),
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
    // As the rose reveals, curtains gently lift slightly upward to crown the rose
    const crownLift = reveal * 0.11;
    const parallaxX = yaw * 0.075;
    const parallaxY = pitch * 0.04;

    const invCols = 1 / Math.max(1, cols - 1);
    const invRows = 1 / Math.max(1, rows - 1);
    const rampMax = AURORA_RAMP.length - 1;

    // Precompute curtain ribbons across columns (3 overlapping boreal curtains)
    for (let r = 0; r < rows; r++) {
      const ny = r * invRows;
      const rowOff = r * cols;

      for (let c = 0; c < cols; c++) {
        const nx = c * invCols;
        const sx = nx + parallaxX;
        const sy = ny + parallaxY;

        // Curtain 1: sweeping emerald-to-violet main ribbon
        const rib1 =
          0.56 -
          crownLift +
          0.085 * Math.sin(sx * 4.4 + time * 0.36) +
          0.045 * Math.cos(sx * 8.1 - time * 0.28) +
          0.025 * Math.sin(sx * 13.0 + time * 0.52);
        const dy1 = rib1 - sy;
        let band1 = 0;
        let h1 = 0;
        if (dy1 > -0.1 && dy1 < 0.48) {
          const env = dy1 < 0 ? Math.exp(-(dy1 * dy1) / 0.0014) : Math.exp(-dy1 / 0.185);
          const rays =
            0.52 +
            0.48 *
              Math.sin(
                sx * 24.0 + Math.sin(sx * 6.5 + time * 0.45) * 2.4 - time * 0.92 + dy1 * 3.5
              );
          band1 = env * rays;
          h1 = clamp(dy1 / 0.34, 0, 1);
        }

        // Curtain 2: higher cyan-violet ethereal veil
        const rib2 =
          0.42 -
          crownLift * 0.75 +
          0.07 * Math.cos(sx * 5.2 - time * 0.27 + 1.4) +
          0.038 * Math.sin(sx * 9.8 + time * 0.41);
        const dy2 = rib2 - sy;
        let band2 = 0;
        let h2 = 0;
        if (dy2 > -0.09 && dy2 < 0.42) {
          const env = dy2 < 0 ? Math.exp(-(dy2 * dy2) / 0.0016) : Math.exp(-dy2 / 0.165);
          const rays =
            0.5 +
            0.5 *
              Math.cos(
                sx * 19.5 - Math.sin(sx * 5.0 - time * 0.35) * 2.0 + time * 0.78 - dy2 * 2.8
              );
          band2 = env * rays * 0.78;
          h2 = clamp(0.18 + dy2 / 0.3, 0, 1);
        }

        // Curtain 3: lower subtle mint-rose shimmer sweeping softly before rose arrives
        const rib3 =
          0.7 -
          crownLift * 1.15 +
          0.06 * Math.sin(sx * 3.6 - time * 0.22 + 2.8) +
          0.03 * Math.cos(sx * 7.4 + time * 0.33);
        const dy3 = rib3 - sy;
        let band3 = 0;
        let h3 = 0;
        if (dy3 > -0.08 && dy3 < 0.34) {
          const env = dy3 < 0 ? Math.exp(-(dy3 * dy3) / 0.0015) : Math.exp(-dy3 / 0.14);
          const rays = 0.55 + 0.45 * Math.sin(sx * 16.0 + time * 0.65);
          band3 = env * rays * (0.68 - reveal * 0.34);
          h3 = clamp(dy3 / 0.28, 0, 1);
        }

        // Gentle center vignette softening behind the rose so crimson petals stand out cleanly
        const dxCenter = (nx - 0.5) * 1.5;
        const dyCenter = (ny - 0.49) * 1.35;
        const roseBackDim = 1 - reveal * 0.32 * Math.exp(-(dxCenter * dxCenter + dyCenter * dyCenter) * 3.2);

        const totalIntensity = clamp((band1 + band2 + band3) * auroraAwaken * roseBackDim, 0, 1.35);
        const idx = rowOff + c;

        if (totalIntensity > 0.085) {
          const normI = clamp((totalIntensity - 0.085) / 1.12, 0, 1);

          // Blend altitude factor weighted by curtain brightness
          const weightSum = band1 + band2 + band3 + 1e-4;
          const h = (h1 * band1 + h2 * band2 + h3 * band3) / weightSum;

          // Authentic Aurora Borealis color spectrum:
          // Low edge: luminous emerald-mint -> Mid: aqua-cyan -> High tips: arctic violet-magenta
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

          // Subtle luminous breath & vertical shimmer
          const boost = 0.24 + normI * 0.88;
          const outR = Math.min(255, Math.round(BACKGROUND_RGB[0] + ar * boost));
          const outG = Math.min(255, Math.round(BACKGROUND_RGB[1] + ag * boost));
          const outB = Math.min(255, Math.round(BACKGROUND_RGB[2] + ab * boost));

          let gIdx = Math.min(rampMax, Math.floor(normI * (rampMax + 0.3)));
          // Occasional vertical curtain ray glyph '|' on crisp mid-intensity ridges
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

    // Subtle twinkling arctic stars on darker sky cells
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

    // Gentle living levitation + entrance scale/turn
    const revealEase = smoothstep(0, 1, reveal);
    const scaleAnim = 0.78 + 0.22 * revealEase;
    const entranceYaw = (1 - revealEase) * 0.55;
    const idleYaw = Math.sin(time * 0.55) * 0.055;
    const idlePitch = Math.sin(time * 0.42 + 1.1) * 0.028;
    const floatY = Math.sin(time * 1.15) * 0.032;

    const totalYaw = yaw + entranceYaw + idleYaw;
    // Slight downward resting view (~10deg) so the viewer naturally admires the rose spiral heart!
    const totalPitch = pitch + 0.18 + idlePitch;

    const cosY = Math.cos(totalYaw);
    const sinY = Math.sin(totalYaw);
    const cosP = Math.cos(totalPitch);
    const sinP = Math.sin(totalPitch);

    // Responsive portrait-first framing: fills vertical phone viewport heroically
    const isPortrait = heightPx > widthPx * 1.15;
    const fovScale = minDimPx * (isPortrait ? 1.56 : 1.32) * scaleAnim;
    const cameraDist = 4.35;
    const centerX = widthPx * 0.5;
    const centerY = heightPx * (isPortrait ? 0.51 : 0.53);

    const { positions, normals, uCoord, layer, materials, indices, vertexCount, triangleCount } =
      this.mesh;

    // 1. Transform all vertices & normals into view/grid space
    for (let v = 0; v < vertexCount; v++) {
      const o = v * 3;
      const vx = positions[o];
      const vy = positions[o + 1] + floatY;
      const vz = positions[o + 2];

      // Rotate around Y (yaw)
      const x1 = vx * cosY + vz * sinY;
      const z1 = -vx * sinY + vz * cosY;

      // Rotate around X (pitch)
      const y2 = vy * cosP - z1 * sinP;
      const z2 = vy * sinP + z1 * cosP;

      const invZ = 1 / Math.max(0.8, cameraDist - z2);
      const screenX = centerX + x1 * fovScale * invZ;
      const screenY = centerY - y2 * fovScale * invZ;

      this.projX[v] = screenX / cellW;
      this.projY[v] = screenY / cellH;
      this.projZ[v] = z2;
      this.worldY[v] = positions[o + 1];

      // Rotate normal identically
      const nx = normals[o];
      const ny = normals[o + 1];
      const nz = normals[o + 2];

      const nx1 = nx * cosY + nz * sinY;
      const nz1 = -nx * sinY + nz * cosY;
      this.rotNx[v] = nx1;
      this.rotNy[v] = ny * cosP - nz1 * sinP;
      this.rotNz[v] = ny * sinP + nz1 * cosP;
    }

    // Light directions (warm moonlight key + aurora top bounce + subtle front fill)
    const keyLx = 0.44;
    const keyLy = 0.66;
    const keyLz = 0.61;
    // Half-vector for crisp Blinn-Phong velvet specular sheen (view dir = 0,0,1)
    const hLen = Math.hypot(keyLx, keyLy, keyLz + 1);
    const hx = keyLx / hLen;
    const hy = keyLy / hLen;
    const hz = (keyLz + 1) / hLen;

    // Aurora breathing hue shifts the rim light softly between emerald and violet
    const auroraPhase = 0.5 + 0.5 * Math.sin(time * 0.55);
    const rimR = 68 + auroraPhase * 110;
    const rimG = 232 - auroraPhase * 92;
    const rimB = 195 + auroraPhase * 55;

    // Materialize sweep frontier (bottom-to-top + petals blooming out of stardust)
    const revealFrontierY = -1.32 + revealEase * 2.95;
    const rampMax = REALISTIC_RAMP.length - 1;

    // 2. Rasterize every triangle into GridBuffer with barycentric Z-buffer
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
          if (w0 < -0.02) continue;
          const w1 = ((x2 - px) * (y0 - py) - (y2 - py) * (x0 - px)) * invArea;
          if (w1 < -0.02) continue;
          const w2 = 1 - w0 - w1;
          if (w2 < -0.02) continue;

          const z = w0 * z0 + w1 * z1 + w2 * z2;
          const cellIdx = rowOff + c;
          if (z <= this.zBuffer[cellIdx]) continue;

          // Smooth vertical aurora-materialize reveal wave
          const wy = w0 * wy0 + w1 * wy1 + w2 * wy2;
          const waveDist = revealFrontierY - wy;
          if (reveal < 0.995) {
            if (waveDist < -0.14) continue;
            if (waveDist < 0.16) {
              // Sparkling dither along the materialization frontier
              const hash = Math.sin(c * 12.9898 + r * 78.233 + Math.floor(time * 18) * 0.37) * 43758.5453;
              const frac = hash - Math.floor(hash);
              const prob = (waveDist + 0.14) / 0.3;
              if (frac > prob) continue;
            }
          }

          this.zBuffer[cellIdx] = z;

          // Interpolated unit normal (double-sided for thin botanical petals & leaves)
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
          const wrapDiff = Math.max(0, (nx * keyLx + ny * keyLy + nz * keyLz + 0.38) / 1.38);
          const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
          const fresnel = Math.pow(clamp(1 - Math.abs(nz), 0, 1), 2.15);
          const auroraBounce = Math.max(0, ny * 0.72 + 0.28) * fresnel;

          let outR: number;
          let outG: number;
          let outB: number;
          let lum: number;

          if (mat === MaterialKind.Petal) {
            // Deep velvety burgundy inside bud -> luminous crimson -> rose-pink curled lip
            const ao = 0.28 + 0.72 * (0.32 * lay + 0.68 * Math.pow(u, 0.85));
            const spec = Math.pow(ndoth, 18) * (0.35 + 0.65 * u);
            const lipGlow = Math.pow(u, 2.6) * 0.26;
            const light = (0.16 + 0.84 * wrapDiff) * ao + lipGlow;

            // Rich botanical rose crimson palette
            const baseR = 148 + u * 102 + lay * 18;
            const baseG = 16 + u * 44 + Math.pow(u, 2.4) * 52;
            const baseB = 46 + u * 54 + Math.pow(u, 2.2) * 46;

            outR = baseR * light + spec * 255 + auroraBounce * rimR * 0.34;
            outG = baseG * light + spec * 208 + auroraBounce * rimG * 0.34;
            outB = baseB * light + spec * 224 + auroraBounce * rimB * 0.34;

            lum = clamp(light * 0.78 + ndotl * 0.22 + spec * 0.65 + auroraBounce * 0.22, 0.08, 1);
          } else if (mat === MaterialKind.Leaf || mat === MaterialKind.Sepal) {
            const spec = Math.pow(ndoth, 14) * 0.28;
            const light = 0.24 + 0.76 * wrapDiff;
            const tipLift = u * 26;
            outR = (22 + tipLift * 0.4) * light + spec * 175 + auroraBounce * rimR * 0.28;
            outG = (128 + tipLift) * light + spec * 245 + auroraBounce * rimG * 0.35;
            outB = (78 + tipLift * 0.6) * light + spec * 195 + auroraBounce * rimB * 0.3;
            lum = clamp(light * 0.72 + spec * 0.45 + auroraBounce * 0.18, 0.1, 0.92);
          } else {
            // Cylindrical stem
            const spec = Math.pow(ndoth, 12) * 0.22;
            const light = 0.22 + 0.78 * wrapDiff;
            outR = 26 * light + spec * 140 + auroraBounce * rimR * 0.2;
            outG = 114 * light + spec * 210 + auroraBounce * rimG * 0.28;
            outB = 64 * light + spec * 155 + auroraBounce * rimB * 0.24;
            lum = clamp(light * 0.68 + spec * 0.35, 0.1, 0.85);
          }

          // Luminous aurora crystallization flash along the reveal frontier
          if (reveal < 0.995 && waveDist < 0.26) {
            const edgeGlow = 1 - clamp((waveDist + 0.14) / 0.4, 0, 1);
            const g2 = edgeGlow * edgeGlow;
            outR += g2 * 145;
            outG += g2 * 245;
            outB += g2 * 225;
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
        const sy = sp.heightBase + Math.sin(time * sp.bobSpeed + sp.angleOffset) * sp.heightAmp + floatY;

        const x1 = sx * cosY + sz * sinY;
        const z1 = -sx * sinY + sz * cosY;
        const y2 = sy * cosP - z1 * sinP;
        const z2 = sy * sinP + z1 * cosP;

        const invZ = 1 / Math.max(0.8, cameraDist - z2);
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
          // Aurora mint-aqua
          rgba[o] = Math.round(125 * b + 35);
          rgba[o + 1] = Math.round(248 * b);
          rgba[o + 2] = Math.round(215 * b);
        } else if (sp.tint === 1) {
          // Warm rose-gold sparkle
          rgba[o] = Math.round(255 * b);
          rgba[o + 1] = Math.round(192 * b);
          rgba[o + 2] = Math.round(208 * b);
        } else {
          // Enchanted lavender
          rgba[o] = Math.round(205 * b);
          rgba[o + 1] = Math.round(158 * b);
          rgba[o + 2] = Math.round(255 * b);
        }
        rgba[o + 3] = 255;
      }
    }
  }
}
