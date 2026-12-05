import { GLYPH_CHARS } from './palette';

export const MONO_FONT_FAMILY =
  "'JetBrains Mono', ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, Consolas, monospace";

export interface CellMetrics {
  fontSize: number;
  cellW: number;
  cellH: number;
}

export interface GlyphAtlas {
  canvas: HTMLCanvasElement;
  glyphCount: number;
  cellW: number;
  cellH: number;
  texCellW: number;
  texCellH: number;
  dpr: number;
}

let measureCtx: CanvasRenderingContext2D | null = null;

export function measureCellMetrics(fontSize: number): CellMetrics {
  const clamped = Math.max(3.5, Math.min(28, Math.round(fontSize * 10) / 10));
  if (typeof document === 'undefined') {
    return {
      fontSize: clamped,
      cellW: Math.max(2.2, Math.round(clamped * 0.61 * 100) / 100),
      cellH: Math.max(4.0, Math.round(clamped * 1.16 * 100) / 100),
    };
  }

  if (!measureCtx) {
    const c = document.createElement('canvas');
    measureCtx = c.getContext('2d');
  }

  if (!measureCtx) {
    return {
      fontSize: clamped,
      cellW: Math.max(2.2, Math.round(clamped * 0.61 * 100) / 100),
      cellH: Math.max(4.0, Math.round(clamped * 1.16 * 100) / 100),
    };
  }

  // Measure at 2x font size for sub-pixel accuracy on micro-ASCII sizes (e.g. 4.2px)
  measureCtx.font = `500 ${clamped * 2}px ${MONO_FONT_FAMILY}`;
  const metrics = measureCtx.measureText('M');
  const measuredW = metrics.width > 0 ? metrics.width / 2 : clamped * 0.61;

  return {
    fontSize: clamped,
    cellW: Math.max(2.2, Math.round(measuredW * 100) / 100),
    cellH: Math.max(4.0, Math.round(clamped * 1.16 * 100) / 100),
  };
}

/**
 * Renders every pure ASCII glyph once onto a high-DPI supersampled horizontal strip texture
 * so both micro-ASCII (4.2px) and normal ASCII characters stay razor-sharp on mobile OLEDs.
 */
export function buildGlyphAtlas(fontSize: number, dpr: number): GlyphAtlas {
  const safeDpr = Math.max(1, Math.min(3, dpr));
  const metrics = measureCellMetrics(fontSize);
  const glyphCount = GLYPH_CHARS.length;

  // Oversample smaller glyph sizes (up to 4x total scale, capped safely under 4096px WebGL2 texture limit)
  const targetScale = metrics.fontSize < 14 ? Math.min(4, safeDpr * 1.85) : Math.min(3, safeDpr * 1.35);
  const maxCellW = Math.floor(4096 / glyphCount);
  const effectiveScale = Math.max(1, Math.min(targetScale, maxCellW / Math.max(1, metrics.cellW)));

  const texCellW = Math.max(10, Math.ceil(metrics.cellW * effectiveScale));
  const texCellH = Math.max(14, Math.ceil(metrics.cellH * effectiveScale));

  const canvas = document.createElement('canvas');
  canvas.width = texCellW * glyphCount;
  canvas.height = texCellH;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 ${metrics.fontSize * effectiveScale}px ${MONO_FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const centerY = texCellH * 0.52;
    for (let i = 0; i < glyphCount; i++) {
      const ch = GLYPH_CHARS[i];
      if (ch === ' ') continue;
      ctx.fillText(ch, i * texCellW + texCellW * 0.5, centerY);
    }
  }

  return {
    canvas,
    glyphCount,
    cellW: metrics.cellW,
    cellH: metrics.cellH,
    texCellW,
    texCellH,
    dpr: safeDpr,
  };
}
