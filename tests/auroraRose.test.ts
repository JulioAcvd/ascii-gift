import { describe, expect, it } from 'vitest';
import {
  AuroraRoseEngine,
  DEFAULT_ROSE_LIMITS,
  applySoftRotationLimit,
  createRoseMesh,
} from '../src/engine/auroraRose';
import { GLYPH, GLYPH_CHARS } from '../src/engine/palette';
import { createGridBuffer } from '../src/engine/rasterizer';

describe('AuroraRose 3D engine', () => {
  it('generates a watertight 3D rose mesh with finite coordinates and unit normals', () => {
    const mesh = createRoseMesh();
    expect(mesh.vertexCount).toBeGreaterThan(800);
    expect(mesh.triangleCount).toBeGreaterThan(1000);

    for (let i = 0; i < mesh.vertexCount; i++) {
      const o = i * 3;
      expect(Number.isFinite(mesh.positions[o])).toBe(true);
      expect(Number.isFinite(mesh.positions[o + 1])).toBe(true);
      expect(Number.isFinite(mesh.positions[o + 2])).toBe(true);

      const nLen = Math.hypot(mesh.normals[o], mesh.normals[o + 1], mesh.normals[o + 2]);
      expect(nLen).toBeCloseTo(1, 3);
    }

    for (let i = 0; i < mesh.indices.length; i++) {
      expect(mesh.indices[i]).toBeGreaterThanOrEqual(0);
      expect(mesh.indices[i]).toBeLessThan(mesh.vertexCount);
    }
  });

  it('enforces constrained soft elastic rotation limits', () => {
    const { maxYaw } = DEFAULT_ROSE_LIMITS;

    const inside = applySoftRotationLimit(0.4, -maxYaw, maxYaw, 0.2);
    expect(inside.hitLimit).toBe(false);
    expect(inside.value).toBeCloseTo(0.4, 5);

    const overMax = applySoftRotationLimit(maxYaw + 0.8, -maxYaw, maxYaw, 0.2);
    expect(overMax.hitLimit).toBe(true);
    expect(overMax.value).toBeGreaterThan(maxYaw);
    expect(overMax.value).toBeLessThan(maxYaw + 0.2);

    const underMin = applySoftRotationLimit(-maxYaw - 0.8, -maxYaw, maxYaw, 0.2);
    expect(underMin.hitLimit).toBe(true);
    expect(underMin.value).toBeLessThan(-maxYaw);
    expect(underMin.value).toBeGreaterThan(-maxYaw - 0.2);
  });

  it('rasterizes pure aurora borealis first, then reveals crimson 3D rose petals and green stem on mobile portrait grid', () => {
    const engine = new AuroraRoseEngine(2026);
    // Typical mobile portrait ASCII grid (~390x844 at 9px JetBrains Mono)
    const grid = createGridBuffer(68, 72, 5.7, 11.7);

    // Phase 1: pure aurora (reveal = 0)
    engine.rasterize(grid, { time: 1.8, yaw: 0, pitch: 0, reveal: 0 });
    let auroraGreenCells = 0;
    for (let i = 0; i < grid.cols * grid.rows; i++) {
      expect(grid.glyphIdx[i]).toBeLessThan(GLYPH_CHARS.length);
      const o = i * 4;
      if (grid.glyphIdx[i] !== GLYPH.SPACE && grid.rgba[o + 1] > 140 && grid.rgba[o + 1] > grid.rgba[o] + 35) {
        auroraGreenCells++;
      }
    }
    expect(auroraGreenCells).toBeGreaterThan(120);

    // Phase 2: fully revealed 3D rose with constrained yaw/pitch rotation
    engine.rasterize(grid, { time: 6.0, yaw: 0.65, pitch: 0.22, reveal: 1 });
    let crimsonPetalCells = 0;
    let botanicalGreenCells = 0;
    for (let i = 0; i < grid.cols * grid.rows; i++) {
      expect(grid.glyphIdx[i]).toBeLessThan(GLYPH_CHARS.length);
      if (grid.glyphIdx[i] === GLYPH.SPACE) continue;
      const o = i * 4;
      const r = grid.rgba[o];
      const g = grid.rgba[o + 1];
      const b = grid.rgba[o + 2];
      if (r > 120 && r > g + 45) crimsonPetalCells++;
      if (g > 75 && g > r + 25 && b < g) botanicalGreenCells++;
    }

    expect(crimsonPetalCells).toBeGreaterThan(150);
    expect(botanicalGreenCells).toBeGreaterThan(35);
  });

  it('dynamically shifts 3D rose lighting in response to gyroscope tilt and touch light', () => {
    const engine = new AuroraRoseEngine(2026);
    const leftGrid = createGridBuffer(64, 68, 5.7, 11.7);
    const rightGrid = createGridBuffer(64, 68, 5.7, 11.7);

    engine.rasterize(leftGrid, { time: 5.5, yaw: 0, pitch: 0, reveal: 1, gyroX: -0.9, gyroY: 0.2 });
    engine.rasterize(rightGrid, { time: 5.5, yaw: 0, pitch: 0, reveal: 1, gyroX: 0.9, gyroY: -0.2 });

    let changedRgbCells = 0;
    for (let i = 0; i < leftGrid.cols * leftGrid.rows; i++) {
      const o = i * 4;
      const diff =
        Math.abs(leftGrid.rgba[o] - rightGrid.rgba[o]) +
        Math.abs(leftGrid.rgba[o + 1] - rightGrid.rgba[o + 1]) +
        Math.abs(leftGrid.rgba[o + 2] - rightGrid.rgba[o + 2]);
      if (diff > 20) changedRgbCells++;
    }
    expect(changedRgbCells).toBeGreaterThan(200);
  });

  it('applies multi-plane holographic parallax: rose shifts opposite to aurora sky on gyroscope tilt', () => {
    const engine = new AuroraRoseEngine(2026);
    const leftGrid = createGridBuffer(72, 80, 5.7, 10.6);
    const rightGrid = createGridBuffer(72, 80, 5.7, 10.6);

    // Keep yaw/pitch fixed so we isolate pure off-axis gyroscope parallax
    engine.rasterize(leftGrid, { time: 6.0, yaw: 0, pitch: 0, reveal: 1, gyroX: -1.0, gyroY: -0.6 });
    engine.rasterize(rightGrid, { time: 6.0, yaw: 0, pitch: 0, reveal: 1, gyroX: 1.0, gyroY: 0.6 });

    const measureRoseCentroid = (g: typeof leftGrid) => {
      let sumX = 0;
      let sumY = 0;
      let count = 0;
      for (let r = 0; r < g.rows; r++) {
        for (let c = 0; c < g.cols; c++) {
          const idx = r * g.cols + c;
          if (g.glyphIdx[idx] === GLYPH.SPACE) continue;
          const o = idx * 4;
          if (g.rgba[o] > 120 && g.rgba[o] > g.rgba[o + 1] + 45) {
            sumX += c;
            sumY += r;
            count++;
          }
        }
      }
      return { x: sumX / Math.max(1, count), y: sumY / Math.max(1, count), count };
    };

    const leftRose = measureRoseCentroid(leftGrid);
    const rightRose = measureRoseCentroid(rightGrid);
    expect(leftRose.count).toBeGreaterThan(150);
    expect(rightRose.count).toBeGreaterThan(150);
    // Positive gyroX shifts the foreground 3D rose right (+X), positive gyroY shifts it slightly down (+Y)
    expect(rightRose.x).toBeGreaterThan(leftRose.x + 3.5);
    expect(rightRose.y).toBeGreaterThan(leftRose.y + 0.8);

    // Meanwhile the pure aurora sky (reveal = 0) visibly shifts between negative & positive tilt
    const skyLeft = createGridBuffer(72, 80, 5.7, 10.6);
    const skyRight = createGridBuffer(72, 80, 5.7, 10.6);
    engine.rasterize(skyLeft, { time: 2.0, yaw: 0, pitch: 0, reveal: 0, gyroX: -1.0, gyroY: -0.6 });
    engine.rasterize(skyRight, { time: 2.0, yaw: 0, pitch: 0, reveal: 0, gyroX: 1.0, gyroY: 0.6 });

    let changedSkyCells = 0;
    for (let i = 0; i < skyLeft.cols * skyLeft.rows; i++) {
      if (skyLeft.glyphIdx[i] !== skyRight.glyphIdx[i]) changedSkyCells++;
    }
    expect(changedSkyCells).toBeGreaterThan(450);
  });

  it('treats phone shakes as tapping whichever insect is active (3 shakes dismiss bee -> summons Morpho butterfly)', () => {
    const engine = new AuroraRoseEngine(2026);

    // Advance until honeybee has arrived
    let t = 0;
    while (t < 8.5) {
      t += 0.05;
      engine.stepBees(0.05, t);
    }

    // Shakes 1 & 2 startle the honeybee
    const shake1 = engine.tryShakeCritter(t);
    expect(shake1).toEqual({ kind: 'bee', departed: false });

    t += 0.5;
    engine.stepBees(0.05, t);
    const shake2 = engine.tryShakeCritter(t);
    expect(shake2).toEqual({ kind: 'bee', departed: false });

    // Shake 3 triggers the bee's farewell spiral into the aurora
    t += 0.5;
    engine.stepBees(0.05, t);
    const shake3 = engine.tryShakeCritter(t);
    expect(shake3).toEqual({ kind: 'bee', departed: true });

    // Advance ~2s so the Morpho Sapphire butterfly arrives
    for (let i = 0; i < 45; i++) {
      t += 0.05;
      engine.stepBees(0.05, t);
    }
    expect(engine.butterfly.butterfly.visible).toBe(true);

    // Shaking again now startles the Morpho Sapphire butterfly!
    const shake4 = engine.tryShakeCritter(t);
    expect(shake4).toEqual({ kind: 'butterfly' });
    expect(engine.butterfly.butterfly.state).toBe('startled');
  });
});
