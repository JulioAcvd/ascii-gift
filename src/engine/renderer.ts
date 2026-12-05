import { Canvas2DAsciiRenderer } from './canvas2dRenderer';
import type { ActiveBackend, CrtRenderParams, GridBuffer, RendererMode } from './types';
import { WebGL2AsciiRenderer } from './webgl2Renderer';

export interface AsciiOverlayLayer {
  grid: GridBuffer;
  fontSize: number;
  /** Optional horizontal pixel offset (CSS px) for subtle glass-plane parallax alignment. */
  offsetX?: number;
  /** Optional vertical pixel offset (CSS px) for aligning compact banner/dedication layers. */
  offsetY?: number;
}

export interface AsciiRenderer {
  readonly backend: ActiveBackend;
  resize(width: number, height: number, dpr: number, fontSize: number): void;
  render(
    grid: GridBuffer,
    crt?: CrtRenderParams,
    overlays?: AsciiOverlayLayer | readonly AsciiOverlayLayer[]
  ): void;
  dispose(): void;
}

export function createAsciiRenderer(
  canvas: HTMLCanvasElement,
  mode: RendererMode
): AsciiRenderer {
  if (mode === 'auto' || mode === 'webgl2') {
    const webgl = WebGL2AsciiRenderer.tryCreate(canvas);
    if (webgl) {
      return webgl;
    }
  }
  return new Canvas2DAsciiRenderer(canvas);
}
