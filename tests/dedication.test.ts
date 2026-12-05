import { describe, expect, it } from 'vitest';
import { rasterizeAsciiDedication } from '../src/engine/dedication';
import { GLYPH, GLYPH_CHARS } from '../src/engine/palette';
import { createGridBuffer } from '../src/engine/rasterizer';

describe('Integrated ASCII dedication & sculpted ASCII heart', () => {
  it('stays hidden during pure aurora and renders "hecho con [ASCII heart] para Marlen" once revealed', () => {
    const textGrid = createGridBuffer(54, 1, 7.0, 13.3);
    const microGrid = createGridBuffer(148, 170, 2.55, 4.87);

    // Phase 1: hidden before rose blooms
    rasterizeAsciiDedication(textGrid, microGrid, 378, 820, 1.5, 0.2);
    expect(Array.from(textGrid.glyphIdx).every((g) => g === GLYPH.SPACE)).toBe(true);
    expect(Array.from(microGrid.glyphIdx).every((g) => g === GLYPH.SPACE)).toBe(true);

    // Phase 2: fully revealed
    rasterizeAsciiDedication(textGrid, microGrid, 378, 820, 6.2, 1.0);

    const renderedLine = Array.from(textGrid.glyphIdx)
      .map((g) => GLYPH_CHARS[g] ?? ' ')
      .join('');
    expect(renderedLine).toContain('hecho con');
    expect(renderedLine).toContain('para Marlen');

    // Verify the literal sculpted crimson heart rendered onto the 4.2px micro-ASCII overlay
    let crimsonHeartCells = 0;
    const rowsWithHeart = new Set<number>();
    for (let r = 0; r < microGrid.rows; r++) {
      for (let c = 0; c < microGrid.cols; c++) {
        const idx = r * microGrid.cols + c;
        const g = microGrid.glyphIdx[idx];
        expect(g).toBeLessThan(GLYPH_CHARS.length);
        if (g === GLYPH.SPACE) continue;
        const o = idx * 4;
        if (microGrid.rgba[o] > 160 && microGrid.rgba[o] > microGrid.rgba[o + 1] + 50) {
          crimsonHeartCells++;
          rowsWithHeart.add(r);
        }
      }
    }

    // 11x5 sculpted ASCII heart spans all 5 rows with 30+ crimson cells
    expect(rowsWithHeart.size).toBe(5);
    expect(crimsonHeartCells).toBeGreaterThanOrEqual(30);
  });

  it('keeps the dedication text and sculpted ASCII heart pixel-locked under subtle glass-plane parallax', () => {
    const textGrid = createGridBuffer(54, 1, 7.0, 13.3);
    const microGrid = createGridBuffer(148, 170, 2.55, 4.87);

    const neutral = rasterizeAsciiDedication(textGrid, microGrid, 378, 820, 6.2, 1.0, 0, 0);
    microGrid.glyphIdx.fill(GLYPH.SPACE);
    const tilted = rasterizeAsciiDedication(textGrid, microGrid, 378, 820, 6.2, 1.0, 1.0, 1.0);

    expect(neutral.textOffsetX).toBe(0);
    expect(tilted.textOffsetX).toBe(3);
    expect(tilted.heartCenterX - neutral.heartCenterX).toBeCloseTo(tilted.textOffsetX, 5);
    expect(tilted.centerY - neutral.centerY).toBe(2);
    expect(tilted.textOffsetY - neutral.textOffsetY).toBe(2);
  });
});
