import { describe, expect, it } from 'vitest';
import { AuroraRoseEngine } from '../src/engine/auroraRose';
import { BEE_AUTO_DEPART_SEC, BEE_FAREWELL_TOUCHES } from '../src/engine/bees';
import { BUTTERFLY_ENTRANCE_DELAY_SEC } from '../src/engine/butterfly';
import { GLYPH, GLYPH_CHARS } from '../src/engine/palette';
import { createGridBuffer } from '../src/engine/rasterizer';

describe('Morpho Sapphire 3D Butterfly & 3-touch bee transition', () => {
  it('triggers bee farewell on the 3rd touch and summons the Morpho Sapphire butterfly onto the rose', () => {
    const engine = new AuroraRoseEngine(2026);
    const baseGrid = createGridBuffer(80, 84, 4.6, 9.6);
    const overlayGrid = createGridBuffer(144, 152, 2.55, 4.9);

    let t = 0;
    const dt = 1 / 60;
    while (t < 11.2) {
      t += dt;
      engine.stepBees(dt, t);
    }

    const bee = engine.bees.bees[0];
    expect(engine.butterfly.butterfly.state).toBe('waiting');
    expect(BEE_FAREWELL_TOUCHES).toBe(3);

    // Touch 1 & Touch 2: bee startles playfully and stays visiting
    for (let touch = 1; touch <= 2; touch++) {
      engine.rasterize(baseGrid, { time: t, yaw: 0, pitch: 0, reveal: 1 }, overlayGrid);
      const hit = engine.tryTouchCritterAt(bee.screenX, bee.screenY, t);
      expect(hit?.kind).toBe('bee');
      expect(hit?.departed).toBe(false);
      expect(bee.state).toBe('startled');

      for (let i = 0; i < 45; i++) {
        t += dt;
        engine.stepBees(dt, t);
      }
    }

    // Touch 3: bee launches its graceful spiral farewell into the aurora!
    engine.rasterize(baseGrid, { time: t, yaw: 0, pitch: 0, reveal: 1 }, overlayGrid);
    const thirdHit = engine.tryTouchCritterAt(bee.screenX, bee.screenY, t);
    expect(thirdHit?.kind).toBe('bee');
    expect(thirdHit?.departed).toBe(true);
    expect(bee.state).toBe('departing');
    expect(engine.bees.departTriggeredAt).not.toBeNull();

    // Advance past BUTTERFLY_ENTRANCE_DELAY_SEC and verify arrival fires once
    let sawArrivalFlag = false;
    const departTime = engine.bees.departTriggeredAt!;
    while (t < departTime + BUTTERFLY_ENTRANCE_DELAY_SEC + 0.3) {
      t += dt;
      engine.stepBees(dt, t);
      if (engine.butterfly.justArrived) sawArrivalFlag = true;
    }
    expect(sawArrivalFlag).toBe(true);
    expect(engine.butterfly.butterfly.visible).toBe(true);
    expect(engine.butterfly.butterfly.state).toBe('approaching');

    // Let the bee finish departing and the butterfly glide down to perch on the rose crown
    while (t < departTime + BUTTERFLY_ENTRANCE_DELAY_SEC + 4.4) {
      t += dt;
      engine.stepBees(dt, t);
    }
    expect(bee.state).toBe('gone');
    expect(engine.butterfly.butterfly.state).toBe('perched');
  });

  it('auto-departs the bee and summons the butterfly as a contemplative fallback without touches', () => {
    const engine = new AuroraRoseEngine(2026);
    let t = 0;
    const dt = 1 / 60;
    while (t < BEE_AUTO_DEPART_SEC + BUTTERFLY_ENTRANCE_DELAY_SEC + 0.5) {
      t += dt;
      engine.stepBees(dt, t);
    }

    expect(engine.bees.hasDeparted()).toBe(true);
    expect(engine.butterfly.butterfly.visible).toBe(true);
    expect(engine.butterfly.butterfly.state).not.toBe('waiting');
  });

  it('rasterizes electric sapphire & celestial-gold Morpho wings on the 4.2px micro-ASCII overlay and reacts to touch', () => {
    const engine = new AuroraRoseEngine(2026);
    const baseGrid = createGridBuffer(80, 84, 4.6, 9.6);
    const overlayGrid = createGridBuffer(144, 152, 2.55, 4.9);

    // Advance until butterfly is perched gracefully on the rose crown
    let t = 0;
    const dt = 1 / 60;
    while (t < BEE_AUTO_DEPART_SEC + BUTTERFLY_ENTRANCE_DELAY_SEC + 4.8) {
      t += dt;
      engine.stepBees(dt, t);
    }

    engine.rasterize(baseGrid, { time: t, yaw: 0, pitch: 0, reveal: 1 }, overlayGrid);

    let sapphireWingCells = 0;
    let goldPearlCells = 0;
    for (let i = 0; i < overlayGrid.cols * overlayGrid.rows; i++) {
      const g = overlayGrid.glyphIdx[i];
      expect(g).toBeLessThan(GLYPH_CHARS.length);
      if (g === GLYPH.SPACE) continue;
      const o = i * 4;
      const r = overlayGrid.rgba[o];
      const gr = overlayGrid.rgba[o + 1];
      const b = overlayGrid.rgba[o + 2];
      // Vivid Morpho electric sapphire blue cells
      if (b > 175 && b > r + 90) sapphireWingCells++;
      // Celestial gold marginal pearl / wing-root cells
      if (r > 180 && gr > 140 && b < 110) goldPearlCells++;
    }

    // High-density 4.2px micro-ASCII overlay produces a lush, intricate butterfly
    expect(sapphireWingCells).toBeGreaterThan(80);
    expect(goldPearlCells).toBeGreaterThan(8);

    // Touch directly on the butterfly -> playful startle with sapphire-gold sparkles & return!
    const bf = engine.butterfly.butterfly;
    const hit = engine.tryTouchCritterAt(bf.screenX, bf.screenY, t);
    expect(hit?.kind).toBe('butterfly');
    expect(bf.state).toBe('startled');
    expect(engine.butterfly.sparkles.length).toBeGreaterThanOrEqual(8);

    // After gliding arc (~3s), butterfly settles smoothly back onto the rose
    for (let i = 0; i < 190; i++) {
      t += dt;
      engine.stepBees(dt, t);
    }
    expect(bf.state === 'perched' || bf.state === 'returning').toBe(true);
  });
});
