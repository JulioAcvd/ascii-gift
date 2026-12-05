import { describe, expect, it } from 'vitest';
import { AuroraRoseEngine } from '../src/engine/auroraRose';
import { MAX_BEES } from '../src/engine/bees';
import { GLYPH_CHARS } from '../src/engine/palette';
import { createGridBuffer } from '../src/engine/rasterizer';

describe('RoseBeesSimulation & 3D ASCII honeybee', () => {
  it('keeps a single bee that waits until after the rose blooms and leaves a short trail in flight', () => {
    const engine = new AuroraRoseEngine(2026);
    expect(engine.bees.bees.length).toBe(MAX_BEES);
    expect(MAX_BEES).toBe(1);

    // During initial aurora + rose reveal (0..6.0s), the bee remains waiting off-stage
    let t = 0;
    const dt = 1 / 60;
    while (t < 6.0) {
      t += dt;
      engine.stepBees(dt, t);
    }
    expect(engine.bees.bees[0].state).toBe('waiting');

    // Shortly after spawn (t = 7.4s), the bee is actively flying toward the rose with a short trail
    while (t < 7.4) {
      t += dt;
      engine.stepBees(dt, t);
    }
    const bee = engine.bees.bees[0];
    expect(bee.visible).toBe(true);
    expect(bee.state).toBe('approaching');
    expect(engine.bees.pollen.length).toBeGreaterThanOrEqual(4);
    expect(engine.bees.pollen.length).toBeLessThanOrEqual(32);

    // By t = 11.5s, the bee has arrived and is visiting the rose blossom closely
    while (t < 11.5) {
      t += dt;
      engine.stepBees(dt, t);
    }
    const distToRoseCenter = Math.hypot(bee.x, bee.y - 1.15, bee.z);
    expect(distToRoseCenter).toBeLessThan(1.3);
  });

  it('gently detaches the bee when touched and immediately returns it to the rose', () => {
    const engine = new AuroraRoseEngine(2026);
    const grid = createGridBuffer(80, 84, 4.6, 9.6);

    let t = 0;
    const dt = 1 / 60;
    while (t < 11.5) {
      t += dt;
      engine.stepBees(dt, t);
    }
    engine.rasterize(grid, { time: t, yaw: 0, pitch: 0, reveal: 1 });

    const target = engine.bees.bees[0];
    const startX = target.x;
    const startY = target.y;
    const startZ = target.z;

    const startled = engine.tryStartleBeeAt(target.screenX, target.screenY, t);
    expect(startled?.id).toBe(target.id);
    expect(target.state).toBe('startled');
    expect(engine.bees.pollen.length).toBeGreaterThanOrEqual(5);

    // Step 0.35s: bee visibly detaches away from its perch on the rose
    for (let i = 0; i < 21; i++) {
      t += dt;
      engine.stepBees(dt, t);
    }
    const detachDist = Math.hypot(target.x - startX, target.y - startY, target.z - startZ);
    expect(detachDist).toBeGreaterThan(0.28);

    // Step another 0.25s: transitions immediately into returning
    for (let i = 0; i < 15; i++) {
      t += dt;
      engine.stepBees(dt, t);
    }
    expect(target.state === 'returning' || target.state === 'perched').toBe(true);

    // Step another 1.6s: back safely on its target petal on the rose!
    for (let i = 0; i < 96; i++) {
      t += dt;
      engine.stepBees(dt, t);
    }
    expect(target.state === 'perched' || target.state === 'hovering').toBe(true);
    const spot = target.perchSpots[target.perchIndex];
    const distToTargetPetal = Math.hypot(target.x - spot.x, target.y - spot.y, target.z - spot.z);
    expect(distToTargetPetal).toBeLessThan(0.35);
  });

  it('rasterizes the delicate golden 3D honeybee with valid ASCII glyphs into the shared GridBuffer', () => {
    const engine = new AuroraRoseEngine(2026);
    const grid = createGridBuffer(80, 84, 4.6, 9.6);

    let t = 0;
    const dt = 1 / 60;
    while (t < 11.5) {
      t += dt;
      engine.stepBees(dt, t);
    }
    engine.rasterize(grid, { time: t, yaw: 0, pitch: 0, reveal: 1 });

    let goldenBeeCells = 0;
    for (let i = 0; i < grid.cols * grid.rows; i++) {
      expect(grid.glyphIdx[i]).toBeLessThan(GLYPH_CHARS.length);
      const o = i * 4;
      const r = grid.rgba[o];
      const g = grid.rgba[o + 1];
      const b = grid.rgba[o + 2];
      if (r > 215 && g > 135 && b < 80) {
        goldenBeeCells++;
      }
    }
    expect(goldenBeeCells).toBeGreaterThanOrEqual(6);
  });

  it('folds wings smoothly when perched, spreads them instantly when startled, and reacts to 3D lighting', () => {
    const engine = new AuroraRoseEngine(2026);

    let t = 0;
    const dt = 1 / 60;
    while (t < 11.5) {
      t += dt;
      engine.stepBees(dt, t);
    }

    const bee = engine.bees.bees[0];
    // Advance briefly if needed until the bee settles onto a petal perch
    while (bee.state !== 'perched' && t < 16) {
      t += dt;
      engine.stepBees(dt, t);
    }
    expect(bee.state).toBe('perched');
    for (let i = 0; i < 45; i++) {
      t += dt;
      engine.stepBees(dt, t);
    }
    expect(bee.wingFold).toBeGreaterThan(0.75);

    // Startling the perched bee immediately snaps wings open into active flight
    engine.bees.startleBee(bee, t);
    expect(bee.state).toBe('startled');
    expect(bee.wingFold).toBeLessThan(0.1);

    // Verify 3D bee shading responds dynamically to gyroscope light direction
    const leftGrid = createGridBuffer(80, 84, 4.6, 9.6);
    const rightGrid = createGridBuffer(80, 84, 4.6, 9.6);
    engine.rasterize(leftGrid, { time: t, yaw: 0, pitch: 0, reveal: 1, gyroX: -1, gyroY: 0.2 });
    engine.rasterize(rightGrid, { time: t, yaw: 0, pitch: 0, reveal: 1, gyroX: 1, gyroY: -0.2 });

    const cx = Math.round(bee.screenX / leftGrid.cellW);
    const cy = Math.round(bee.screenY / leftGrid.cellH);
    let litDiffCells = 0;
    for (let r = Math.max(0, cy - 6); r <= Math.min(leftGrid.rows - 1, cy + 6); r++) {
      for (let c = Math.max(0, cx - 8); c <= Math.min(leftGrid.cols - 1, cx + 8); c++) {
        const o = (r * leftGrid.cols + c) * 4;
        const diff =
          Math.abs(leftGrid.rgba[o] - rightGrid.rgba[o]) +
          Math.abs(leftGrid.rgba[o + 1] - rightGrid.rgba[o + 1]) +
          Math.abs(leftGrid.rgba[o + 2] - rightGrid.rgba[o + 2]);
        if (diff > 18) litDiffCells++;
      }
    }
    expect(litDiffCells).toBeGreaterThan(5);
  });
});
