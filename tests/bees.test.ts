import { describe, expect, it } from 'vitest';
import { AuroraRoseEngine } from '../src/engine/auroraRose';
import { MAX_BEES } from '../src/engine/bees';
import { GLYPH_CHARS } from '../src/engine/palette';
import { createGridBuffer } from '../src/engine/rasterizer';

describe('RoseBeesSimulation & 3D ASCII bees', () => {
  it('keeps at most 3 bees and waits until a few seconds after the rose blooms before arriving', () => {
    const engine = new AuroraRoseEngine(2026);
    expect(engine.bees.bees.length).toBe(MAX_BEES);
    expect(MAX_BEES).toBe(3);

    // During initial aurora + rose reveal (0..6.0s), bees remain waiting off-stage
    let t = 0;
    const dt = 1 / 60;
    while (t < 6.0) {
      t += dt;
      engine.stepBees(dt, t);
    }
    expect(engine.bees.bees.every((b) => b.state === 'waiting')).toBe(true);

    // After staggered delays (by t = 13s), all 3 bees have arrived and are visiting the rose
    while (t < 13.0) {
      t += dt;
      engine.stepBees(dt, t);
    }
    expect(engine.bees.bees.every((b) => b.visible && b.state !== 'waiting')).toBe(true);
    for (const bee of engine.bees.bees) {
      const distToRoseCenter = Math.hypot(bee.x, bee.y - 1.15, bee.z);
      expect(distToRoseCenter).toBeLessThan(1.3);
    }
  });

  it('gently detaches a bee when touched and immediately returns it to the rose', () => {
    const engine = new AuroraRoseEngine(2026);
    const grid = createGridBuffer(80, 84, 4.6, 9.6);

    // Advance until all 3 bees are actively visiting the rose
    let t = 0;
    const dt = 1 / 60;
    while (t < 13.0) {
      t += dt;
      engine.stepBees(dt, t);
    }
    engine.rasterize(grid, { time: t, yaw: 0, pitch: 0, reveal: 1 });

    const target = engine.bees.bees[0];
    const startX = target.x;
    const startY = target.y;
    const startZ = target.z;

    // Touch directly on bee 0's projected screen coordinates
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

  it('rasterizes vibrant golden honeybees with valid ASCII glyphs into the shared GridBuffer', () => {
    const engine = new AuroraRoseEngine(2026);
    const grid = createGridBuffer(80, 84, 4.6, 9.6);

    let t = 0;
    const dt = 1 / 60;
    while (t < 13.5) {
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
      // Vivid honey-gold / amber bee stripe cells
      if (r > 215 && g > 135 && b < 80) {
        goldenBeeCells++;
      }
    }
    expect(goldenBeeCells).toBeGreaterThanOrEqual(14);
  });
});
