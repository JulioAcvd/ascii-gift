import { useEffect, useRef, useState } from 'react';
import { AudioToggle } from '../components/AudioToggle';
import type { GiftAudio } from '../engine/giftAudio';
import { measureCellMetrics } from '../engine/glyphAtlas';
import type { HapticsEngine } from '../engine/haptics';
import { BubbleSimulation, FIXED_DT } from '../engine/physics';
import { createGridBuffer, rasterizeScene } from '../engine/rasterizer';
import { createAsciiRenderer, type AsciiRenderer } from '../engine/renderer';
import type { ActiveBackend, GridBuffer, PopEvent, RenderSettings } from '../engine/types';
import './BubblesScene.css';

export interface BubblesSceneProps {
  /** Shared magical audio engine (persists across scene transitions). */
  audio: GiftAudio;
  /** Shared mobile haptics helper. */
  haptics: HapticsEngine;
  /** Number of bubbles to clear before advancing. Defaults to 10 on mobile, 14 on desktop. */
  bubbleCount?: number;
  /** Subtle ASCII prompt displayed at the bottom. Pass "" to hide. */
  hint?: string;
  /** Controlled mute state for audio. */
  muted?: boolean;
  /** Callback to toggle mute state. */
  onToggleMute?: () => void;
  /** Optional visual overrides (font size, bubble/background style, CRT mode, etc.). */
  initialSettings?: Partial<RenderSettings>;
  /** Delay in ms after the final bubble pops before invoking onAllPopped. */
  completeDelayMs?: number;
  /** Callback invoked on every bubble pop. */
  onPop?: (event: PopEvent, remaining: number) => void;
  /** Callback invoked once all bubbles have been cleared. */
  onAllPopped?: () => void;
}

function getDefaultSettings(): RenderSettings {
  const isCompact = typeof window !== 'undefined' && window.innerWidth < 640;
  return {
    fontSize: isCompact ? 10 : 12,
    rendererMode: 'auto',
    adaptiveQuality: true,
    targetBubbleCount: isCompact ? 10 : 14,
    bubbleStyle: 'realistic',
    backgroundStyle: 'atmosphere',
    backgroundOpacity: 0.65,
    wobbleIntensity: 1.0,
    crtMode: 'classic',
    crtIntensity: isCompact ? 0.78 : 0.92,
  };
}

export function BubblesScene({
  audio,
  haptics,
  bubbleCount,
  hint = 'revienta las burbujas',
  muted = false,
  onToggleMute,
  initialSettings,
  completeDelayMs = 680,
  onPop,
  onAllPopped,
}: BubblesSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<BubbleSimulation | null>(null);

  const audioRef = useRef(audio);
  audioRef.current = audio;
  const hapticsRef = useRef(haptics);
  hapticsRef.current = haptics;
  const onPopRef = useRef(onPop);
  onPopRef.current = onPop;
  const onAllPoppedRef = useRef(onAllPopped);
  onAllPoppedRef.current = onAllPopped;
  const completeDelayRef = useRef(completeDelayMs);
  completeDelayRef.current = completeDelayMs;

  const [settings] = useState<RenderSettings>(() => {
    const defaults = getDefaultSettings();
    return {
      ...defaults,
      ...initialSettings,
      targetBubbleCount: bubbleCount ?? initialSettings?.targetBubbleCount ?? defaults.targetBubbleCount,
    };
  });

  const totalBubbles = settings.targetBubbleCount;
  const [remaining, setRemaining] = useState(totalBubbles);
  const [activeBackend, setActiveBackend] = useState<ActiveBackend>('webgl2');

  const remainingRef = useRef(totalBubbles);
  const completedRef = useRef(false);
  const completeTimerRef = useRef<number | null>(null);
  const lastMoveTimeRef = useRef<number>(0);

  const checkCompletion = (sim: BubbleSimulation) => {
    const nextRemaining = sim.bubbles.length;
    if (nextRemaining !== remainingRef.current) {
      remainingRef.current = nextRemaining;
      setRemaining(nextRemaining);
    }
    if (nextRemaining === 0 && !completedRef.current) {
      completedRef.current = true;
      completeTimerRef.current = window.setTimeout(() => {
        completeTimerRef.current = null;
        onAllPoppedRef.current?.();
      }, completeDelayRef.current);
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let renderer: AsciiRenderer;
    try {
      renderer = createAsciiRenderer(canvas, settings.rendererMode);
      setActiveBackend(renderer.backend);
    } catch {
      return;
    }

    let width = Math.max(240, container.clientWidth || window.innerWidth);
    let height = Math.max(240, container.clientHeight || window.innerHeight);

    const sim = new BubbleSimulation({
      width,
      height,
      targetBubbleCount: settings.targetBubbleCount,
      autoRespawn: false,
      allowSpawnOnEmpty: false,
    });
    simRef.current = sim;
    remainingRef.current = sim.bubbles.length;
    setRemaining(sim.bubbles.length);
    completedRef.current = false;

    let adaptiveBoost = 0;
    let currentEffectiveFont = settings.fontSize;
    let grid: GridBuffer = createGridBuffer(1, 1, 8, 14);

    const rebuildGridAndRenderer = (force = false) => {
      const targetFont = Math.max(
        9,
        Math.min(24, settings.fontSize + (settings.adaptiveQuality ? adaptiveBoost : 0))
      );
      const metrics = measureCellMetrics(targetFont);
      const cols = Math.max(12, Math.ceil(width / metrics.cellW));
      const rows = Math.max(8, Math.ceil(height / metrics.cellH));

      if (
        force ||
        currentEffectiveFont !== targetFont ||
        grid.cols !== cols ||
        grid.rows !== rows ||
        Math.abs(grid.cellW - metrics.cellW) > 0.05 ||
        Math.abs(grid.cellH - metrics.cellH) > 0.05
      ) {
        currentEffectiveFont = targetFont;
        grid = createGridBuffer(cols, rows, metrics.cellW, metrics.cellH);
        renderer.resize(width, height, window.devicePixelRatio || 1, targetFont);
      }
    };

    rebuildGridAndRenderer(true);

    let cancelled = false;
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) {
          rebuildGridAndRenderer(true);
        }
      });
    }

    const resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      width = Math.max(240, Math.round(rect.width));
      height = Math.max(240, Math.round(rect.height));
      sim.resize(width, height);
      rebuildGridAndRenderer(true);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let lastRafTime = performance.now();
    let accumulator = 0;
    let avgIntervalMs = 16.67;
    let avgWorkMs = 1.0;
    let slowDurationMs = 0;
    let fastDurationMs = 0;

    const frameLoop = (now: number) => {
      rafId = window.requestAnimationFrame(frameLoop);

      const rawDtMs = now - lastRafTime;
      lastRafTime = now;
      const clampedDtSec = Math.min(0.05, Math.max(0.0005, rawDtMs / 1000));

      if (rawDtMs > 1 && rawDtMs < 100) {
        avgIntervalMs = avgIntervalMs * 0.92 + rawDtMs * 0.08;
      }

      const workStart = performance.now();

      accumulator += clampedDtSec;
      let steps = 0;
      while (accumulator >= FIXED_DT && steps < 6) {
        sim.step(FIXED_DT);
        accumulator -= FIXED_DT;
        steps++;
      }

      const pops = sim.drainPopEvents();
      if (pops.length > 0) {
        for (let i = 0; i < pops.length; i++) {
          const ev = pops[i];
          audioRef.current.playPop(ev.radius, ev.cause);
          hapticsRef.current.pop(ev.radius);
          onPopRef.current?.(ev, sim.bubbles.length);
        }
        checkCompletion(sim);
      }

      const alpha = Math.max(0, Math.min(1, accumulator / FIXED_DT));
      rasterizeScene(sim, grid, alpha, {
        bubbleStyle: settings.bubbleStyle,
        backgroundStyle: settings.backgroundStyle,
        backgroundOpacity: settings.backgroundOpacity,
        wobbleIntensity: settings.wobbleIntensity,
      });
      renderer.render(grid, {
        mode: settings.crtMode,
        intensity: settings.crtIntensity,
        time: sim.time,
      });

      const workMs = performance.now() - workStart;
      avgWorkMs = avgWorkMs * 0.9 + workMs * 0.1;

      if (settings.adaptiveQuality) {
        const instantFps = 1000 / Math.max(1, avgIntervalMs);
        if (instantFps < 52 && avgWorkMs > 10.5) {
          slowDurationMs += rawDtMs;
          fastDurationMs = 0;
          if (slowDurationMs > 1400 && adaptiveBoost < 6) {
            adaptiveBoost += 2;
            slowDurationMs = 0;
            rebuildGridAndRenderer(false);
          }
        } else if (avgWorkMs < 4.5 && instantFps >= 58) {
          fastDurationMs += rawDtMs;
          slowDurationMs = 0;
          if (fastDurationMs > 3800 && adaptiveBoost > 0) {
            adaptiveBoost = Math.max(0, adaptiveBoost - 2);
            fastDurationMs = 0;
            rebuildGridAndRenderer(false);
          }
        } else {
          slowDurationMs = Math.max(0, slowDurationMs - rawDtMs * 0.5);
          fastDurationMs = 0;
        }
      }
    };

    rafId = window.requestAnimationFrame(frameLoop);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.dispose();
      simRef.current = null;
      if (completeTimerRef.current !== null) {
        window.clearTimeout(completeTimerRef.current);
        completeTimerRef.current = null;
      }
    };
  }, [settings]);

  const getLocalCoords = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: e.clientX, y: e.clientY };
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    if (!sim) return;
    const now = performance.now();
    const dt = lastMoveTimeRef.current > 0 ? (now - lastMoveTimeRef.current) / 1000 : FIXED_DT;
    lastMoveTimeRef.current = now;
    const { x, y } = getLocalCoords(e);
    sim.setPointer(x, y, true, dt);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    audioRef.current.unlock();

    const sim = simRef.current;
    if (!sim) return;
    const { x, y } = getLocalCoords(e);
    sim.setPointer(x, y, true, FIXED_DT);

    const result = sim.handlePointerDown(x, y);
    if (result.action === 'popped') {
      const drained = sim.drainPopEvents();
      for (const ev of drained) {
        audioRef.current.playPop(ev.radius, ev.cause);
        hapticsRef.current.pop(ev.radius);
        onPopRef.current?.(ev, sim.bubbles.length);
      }
      checkCompletion(sim);
    }
  };

  const handlePointerLeave = () => {
    const sim = simRef.current;
    if (!sim) return;
    sim.setPointer(sim.pointerX, sim.pointerY, false);
    lastMoveTimeRef.current = 0;
  };

  const poppedCount = Math.max(0, totalBubbles - remaining);
  const useCssCrtFallback = activeBackend === 'canvas2d' && settings.crtMode !== 'off';
  const crtCssClass = useCssCrtFallback ? `ascii-crt-fallback ascii-crt-${settings.crtMode}` : '';

  return (
    <div
      ref={containerRef}
      className={`bubbles-scene ${crtCssClass}`.trim()}
      style={
        useCssCrtFallback
          ? ({ '--crt-intensity': settings.crtIntensity } as React.CSSProperties)
          : undefined
      }
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerLeave={handlePointerLeave}
      onPointerCancel={handlePointerLeave}
    >
      <canvas
        ref={canvasRef}
        className="bubbles-scene-canvas"
        aria-label="Escena interactiva de burbujas ASCII"
      />

      {useCssCrtFallback && <div className="bubbles-crt-overlay" aria-hidden="true" />}

      {hint !== '' && (
        <div
          className={`bubbles-scene-hint ${remaining === 0 ? 'is-cleared' : ''}`}
          role="status"
          aria-live="polite"
        >
          <span className="bubbles-hint-text">{hint}</span>
          <span className="bubbles-hint-counter">
            [{poppedCount}/{totalBubbles}]
          </span>
        </div>
      )}

      {onToggleMute && (
        <div
          className="bubbles-corner-hud"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <AudioToggle muted={muted} onToggle={onToggleMute} />
        </div>
      )}
    </div>
  );
}
