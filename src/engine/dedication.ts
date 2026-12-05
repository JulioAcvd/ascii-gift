import { CHAR_TO_GLYPH, GLYPH } from './palette';
import type { GridBuffer } from './types';

export interface DedicationLayout {
  /** Pixel X center of the literal sculpted ASCII heart (CSS px). */
  heartCenterX: number;
  /** Pixel Y center of the dedication line & heart (CSS px). */
  centerY: number;
  /** Horizontal pixel offset (CSS px) to pass as `offsetX` for subtle glass-plane parallax. */
  textOffsetX: number;
  /** Top Y offset (CSS px) to pass as `offsetY` for the 1-row ASCII text overlay layer. */
  textOffsetY: number;
}

const LEFT_TEXT = 'hecho con';
const RIGHT_PREFIX = 'para ';
const RIGHT_NAME = 'Marlen';
const RIGHT_TEXT = RIGHT_PREFIX + RIGHT_NAME;
/** Number of text-grid spaces reserved between "hecho con" and "para Marlen" for the literal ASCII heart. */
const HEART_GAP_COLS = 6;

/**
 * Literal sculpted 11x5 heart art built strictly from pure 7-bit ASCII characters.
 * Rendered on the 4.2px micro-ASCII overlay (~28px x 24px on mobile) so its proportions
 * form an unmistakable, plump, lush heart silhouette right between "hecho con" and "para Marlen"!
 */
const ASCII_HEART_ROWS = [
  ' .::. .::. ',
  ':@%%#@#%%@:',
  ' *%#####%* ',
  "  '=%#%='  ",
  "    ':'    ",
] as const;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Rasterizes the integrated ASCII dedication ("hecho con [literal ASCII heart] para Marlen")
 * across:
 *  - `textGrid`: a compact 1-row ASCII GridBuffer (rendered at ~12px inside the WebGL2 CRT FBO)
 *  - `microOverlayGrid`: the 4.2px micro-ASCII GridBuffer where the sculpted pulsing ASCII heart sits
 *
 * Returns exact pixel alignment coordinates so WebGL2/Canvas2D composite both seamlessly
 * through the same flat fluorescent CRT shader.
 */
export function rasterizeAsciiDedication(
  textGrid: GridBuffer,
  microOverlayGrid: GridBuffer,
  _viewportW: number,
  viewportH: number,
  time: number,
  reveal: number,
  parallaxX = 0,
  parallaxY = 0
): DedicationLayout {
  textGrid.glyphIdx.fill(GLYPH.SPACE);

  // Subtle glass-plane micro-parallax keeps the dedication anchored near the glass
  // while text & sculpted ASCII heart stay pixel-locked together.
  const textOffsetX = Math.round(clamp(parallaxX, -1.35, 1.35) * 3.0);
  const shiftY = Math.round(clamp(parallaxY, -1.25, 1.25) * 1.8);

  const centerY = Math.max(24, viewportH - 44) + shiftY;
  const textOffsetY = Math.round(centerY - textGrid.cellH * 0.5);

  const totalCols = LEFT_TEXT.length + HEART_GAP_COLS + RIGHT_TEXT.length;
  const startCol = Math.max(0, Math.floor((textGrid.cols - totalCols) * 0.5));
  const heartCenterCol = startCol + LEFT_TEXT.length + HEART_GAP_COLS * 0.5;
  const heartCenterX = heartCenterCol * textGrid.cellW + textOffsetX;

  // Gentle fade-in once the 3D rose is blooming (matches previous caption timing)
  const vis = smoothstep(0.62, 1.0, reveal);
  if (vis <= 0.01) {
    return { heartCenterX, centerY, textOffsetX, textOffsetY };
  }

  const alphaByte = clamp(Math.round(vis * 242), 0, 255);
  // Subtle dreamy breathing glow along the dedication characters
  const breath = 0.92 + 0.08 * Math.sin(time * 1.4);

  const writeText = (str: string, colOffset: number, isName: boolean) => {
    for (let i = 0; i < str.length; i++) {
      const col = colOffset + i;
      if (col < 0 || col >= textGrid.cols) continue;
      const ch = str[i];
      if (ch === ' ') continue;
      const gIdx = CHAR_TO_GLYPH[ch];
      if (!gIdx) continue;

      const wave = 0.94 + 0.06 * Math.sin(time * 1.8 - col * 0.25);
      const k = breath * wave;
      textGrid.glyphIdx[col] = gIdx;
      const o = col * 4;
      if (isName) {
        // Warm luminous rose-blush gold accent for "Marlen"
        textGrid.rgba[o] = clamp(Math.round(250 * k), 0, 252);
        textGrid.rgba[o + 1] = clamp(Math.round(202 * k), 0, 232);
        textGrid.rgba[o + 2] = clamp(Math.round(218 * k), 0, 240);
      } else {
        // Soft moonlit lavender-pearl for "hecho con" & "para"
        textGrid.rgba[o] = clamp(Math.round(214 * k), 0, 240);
        textGrid.rgba[o + 1] = clamp(Math.round(208 * k), 0, 240);
        textGrid.rgba[o + 2] = clamp(Math.round(236 * k), 0, 248);
      }
      textGrid.rgba[o + 3] = alphaByte;
    }
  };

  writeText(LEFT_TEXT, startCol, false);
  const rightStart = startCol + LEFT_TEXT.length + HEART_GAP_COLS;
  writeText(RIGHT_PREFIX, rightStart, false);
  writeText(RIGHT_NAME, rightStart + RIGHT_PREFIX.length, true);

  // Rasterize the literal 11x5 sculpted ASCII heart onto the fine micro-ASCII overlay layer!
  // Organic double-beat ("lub-dub") heartbeat pulse
  const phase = (time * 1.15) % 1;
  const lub = Math.exp(-Math.pow((phase - 0.14) / 0.055, 2));
  const dub = Math.exp(-Math.pow((phase - 0.3) / 0.065, 2)) * 0.72;
  const beat = clamp(lub + dub, 0, 1);

  const heartRows = ASCII_HEART_ROWS.length;
  const heartCols = ASCII_HEART_ROWS[0].length;
  const originCol = Math.round(heartCenterX / microOverlayGrid.cellW - heartCols * 0.5);
  const originRow = Math.round(centerY / microOverlayGrid.cellH - heartRows * 0.5);

  const mCols = microOverlayGrid.cols;
  const mRows = microOverlayGrid.rows;
  const mGlyphs = microOverlayGrid.glyphIdx;
  const mRgba = microOverlayGrid.rgba;
  const heartAlpha = clamp(Math.round(vis * 255), 0, 255);

  for (let r = 0; r < heartRows; r++) {
    const rowStr = ASCII_HEART_ROWS[r];
    const dstR = originRow + r;
    if (dstR < 0 || dstR >= mRows) continue;
    const rowOff = dstR * mCols;

    for (let c = 0; c < heartCols; c++) {
      const ch = rowStr[c];
      if (ch === ' ') continue;
      const gIdx = CHAR_TO_GLYPH[ch];
      if (!gIdx) continue;

      const dstC = originCol + c;
      if (dstC < 0 || dstC >= mCols) continue;

      const idx = rowOff + dstC;
      mGlyphs[idx] = gIdx;

      // 3D-like velvety rose-crimson shading across the sculpted heart (CRT-calibrated!)
      const isHighlight = ch === '@' || (r === 1 && (c === 2 || c === 3 || c === 7));
      const isCore = ch === '#' || ch === '%';
      const lift = 0.86 + beat * 0.24;

      const o = idx * 4;
      if (isHighlight) {
        // Warm luminous blush-pink specular catchlight on upper heart lobes
        mRgba[o] = clamp(Math.round((242 + beat * 8) * lift), 0, 248);
        mRgba[o + 1] = clamp(Math.round((102 + beat * 34) * lift), 0, 148);
        mRgba[o + 2] = clamp(Math.round((138 + beat * 32) * lift), 0, 178);
      } else if (isCore) {
        // Rich velvety crimson heart interior (matches the 3D rose petals!)
        mRgba[o] = clamp(Math.round(234 * lift), 0, 244);
        mRgba[o + 1] = clamp(Math.round((34 + beat * 24) * lift), 0, 86);
        mRgba[o + 2] = clamp(Math.round((78 + beat * 24) * lift), 0, 122);
      } else {
        // Soft glowing ruby contour
        mRgba[o] = clamp(Math.round(196 * lift), 0, 232);
        mRgba[o + 1] = clamp(Math.round((28 + beat * 16) * lift), 0, 72);
        mRgba[o + 2] = clamp(Math.round((68 + beat * 18) * lift), 0, 108);
      }
      mRgba[o + 3] = heartAlpha;
    }
  }

  return { heartCenterX, centerY, textOffsetX, textOffsetY };
}
