import { useEffect, useRef, useState } from 'react';
import { AudioToggle } from '../components/AudioToggle';
import {
  AuroraRoseEngine,
  DEFAULT_ROSE_LIMITS,
  applySoftRotationLimit,
  type RoseRotationLimits,
} from '../engine/auroraRose';
import type { GiftAudio } from '../engine/giftAudio';
import { measureCellMetrics } from '../engine/glyphAtlas';
import type { HapticsEngine } from '../engine/haptics';
import { createGridBuffer } from '../engine/rasterizer';
import { createAsciiRenderer, type AsciiRenderer } from '../engine/renderer';
import type { ActiveBackend, CrtMode, GridBuffer } from '../engine/types';
import './AuroraRoseScene.css';

export interface AuroraRoseSceneProps {
  /** Shared magical audio engine unlocked during Scene 1. */
  audio: GiftAudio;
  /** Shared mobile haptics helper. */
  haptics: HapticsEngine;
  /** Controlled mute state. */
  muted: boolean;
  /** Callback to toggle mute state. */
  onToggleMute: () => void;
  /** Optional CRT mode override (defaults to classic Retro TV). */
  crtMode?: CrtMode;
  /** Optional custom rotation bounds. */
  limits?: RoseRotationLimits;
  /** Optional poetic caption shown softly once the rose is revealed. */
  caption?: string;
  /** Optional callback to replay from Scene 1. */
  onReplay?: () => void;
}

const REVEAL_START_SEC = 2.15;
const REVEAL_DURATION_SEC = 3.25;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function AuroraRoseScene({
  audio,
  haptics,
  muted,
  onToggleMute,
  crtMode = 'classic',
  limits = DEFAULT_ROSE_LIMITS,
  caption = 'para ti',
  onReplay,
}: AuroraRoseSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [activeBackend, setActiveBackend] = useState<ActiveBackend>('webgl2');
  const [roseReady, setRoseReady] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);

  const isCompact = typeof window !== 'undefined' && window.innerWidth < 640;
  const crtIntensity = isCompact ? 0.78 : 0.92;

  // Interactive 3D rotation state (kept in refs for 60-120fps zero-rerender dragging)
  const rotRef = useRef({
    targetYaw: 0,
    targetPitch: 0,
    yaw: 0,
    pitch: 0,
    velYaw: 0,
    velPitch: 0,
    dragging: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    lastMoveTime: 0,
    totalDragPx: 0,
  });

  const limitsRef = useRef(limits);
  limitsRef.current = limits;

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let renderer: AsciiRenderer;
    try {
      renderer = createAsciiRenderer(canvas, 'auto');
      setActiveBackend(renderer.backend);
    } catch {
      return;
    }

    const engine = new AuroraRoseEngine(2026);
    let width = Math.max(240, container.clientWidth || window.innerWidth);
    let height = Math.max(240, container.clientHeight || window.innerHeight);

    const baseFont = width < 640 ? 9 : 11;
    let adaptiveBoost = 0;
    let currentFont = baseFont;
    let grid: GridBuffer = createGridBuffer(1, 1, 6, 12);

    const rebuildGrid = (force = false) => {
      const targetFont = Math.max(8, Math.min(20, baseFont + adaptiveBoost));
      const metrics = measureCellMetrics(targetFont);
      const cols = Math.max(18, Math.ceil(width / metrics.cellW));
      const rows = Math.max(16, Math.ceil(height / metrics.cellH));

      if (
        force ||
        currentFont !== targetFont ||
        grid.cols !== cols ||
        grid.rows !== rows ||
        Math.abs(grid.cellW - metrics.cellW) > 0.05 ||
        Math.abs(grid.cellH - metrics.cellH) > 0.05
      ) {
        currentFont = targetFont;
        grid = createGridBuffer(cols, rows, metrics.cellW, metrics.cellH);
        renderer.resize(width, height, window.devicePixelRatio || 1, targetFont);
      }
    };

    rebuildGrid(true);

    let cancelled = false;
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) rebuildGrid(true);
      });
    }

    const resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      width = Math.max(240, Math.round(rect.width));
      height = Math.max(240, Math.round(rect.height));
      rebuildGrid(true);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let lastNow = performance.now();
    let elapsed = 0;
    let revealAudioPlayed = false;
    let roseReadyNotified = false;
    let avgIntervalMs = 16.67;
    let avgWorkMs = 1.5;
    let slowDurationMs = 0;

    const loop = (now: number) => {
      rafId = window.requestAnimationFrame(loop);

      const rawDtMs = now - lastNow;
      lastNow = now;
      const dt = Math.min(0.05, Math.max(0.0005, rawDtMs / 1000));
      elapsed += dt;

      if (rawDtMs > 1 && rawDtMs < 100) {
        avgIntervalMs = avgIntervalMs * 0.92 + rawDtMs * 0.08;
      }

      const workStart = performance.now();

      // Choreography: pure aurora -> rose reveal audio/haptics -> interactive prompt
      const reveal = clamp((elapsed - REVEAL_START_SEC) / REVEAL_DURATION_SEC, 0, 1);

      if (!revealAudioPlayed && elapsed >= REVEAL_START_SEC + 0.1) {
        revealAudioPlayed = true;
        audio.playRoseReveal();
        haptics.roseReveal();
      }

      if (!roseReadyNotified && reveal >= 0.72) {
        roseReadyNotified = true;
        setRoseReady(true);
      }

      // Smooth constrained spring-inertia for 3D rotation
      const st = rotRef.current;
      const lim = limitsRef.current;

      if (!st.dragging) {
        // Apply gentle coasting inertia, then spring softly back inside hard limits
        st.targetYaw += st.velYaw * dt;
        st.targetPitch += st.velPitch * dt;
        const coastDecay = Math.exp(-6.5 * dt);
        st.velYaw *= coastDecay;
        st.velPitch *= coastDecay;

        const clampedYaw = clamp(st.targetYaw, -lim.maxYaw, lim.maxYaw);
        const clampedPitch = clamp(st.targetPitch, -lim.maxPitchDown, lim.maxPitchUp);

        const springBack = 1 - Math.exp(-11 * dt);
        st.targetYaw += (clampedYaw - st.targetYaw) * springBack;
        st.targetPitch += (clampedPitch - st.targetPitch) * springBack;
      }

      const smoothFollow = 1 - Math.exp(-12 * dt);
      st.yaw += (st.targetYaw - st.yaw) * smoothFollow;
      st.pitch += (st.targetPitch - st.pitch) * smoothFollow;

      engine.rasterize(grid, {
        time: elapsed,
        yaw: st.yaw,
        pitch: st.pitch,
        reveal,
      });

      renderer.render(grid, {
        mode: crtMode,
        intensity: crtIntensity,
        time: elapsed,
      });

      // Gentle adaptive quality guard for older phones
      const workMs = performance.now() - workStart;
      avgWorkMs = avgWorkMs * 0.9 + workMs * 0.1;
      const instantFps = 1000 / Math.max(1, avgIntervalMs);
      if (instantFps < 48 && avgWorkMs > 12) {
        slowDurationMs += rawDtMs;
        if (slowDurationMs > 1500 && adaptiveBoost < 4) {
          adaptiveBoost += 1;
          slowDurationMs = 0;
          rebuildGrid(false);
        }
      } else {
        slowDurationMs = Math.max(0, slowDurationMs - rawDtMs * 0.5);
      }
    };

    rafId = window.requestAnimationFrame(loop);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.dispose();
    };
  }, [audio, crtIntensity, crtMode, haptics]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    audio.unlock();

    const st = rotRef.current;
    st.dragging = true;
    st.pointerId = e.pointerId;
    st.lastX = e.clientX;
    st.lastY = e.clientY;
    st.lastMoveTime = performance.now();
    st.velYaw = 0;
    st.velPitch = 0;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore unsupported capture
    }

    if (roseReady) {
      haptics.softTouch();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = rotRef.current;
    if (!st.dragging || st.pointerId !== e.pointerId) return;

    const now = performance.now();
    const dt = Math.max(0.008, (now - st.lastMoveTime) / 1000);
    st.lastMoveTime = now;

    const dx = e.clientX - st.lastX;
    const dy = e.clientY - st.lastY;
    st.lastX = e.clientX;
    st.lastY = e.clientY;

    const moveDist = Math.hypot(dx, dy);
    st.totalDragPx += moveDist;
    if (!hasInteracted && st.totalDragPx > 28) {
      setHasInteracted(true);
    }

    // Mobile thumb-tuned angular sensitivity
    const sensitivityX = 0.0082;
    const sensitivityY = 0.0062;
    const rawYaw = st.targetYaw + dx * sensitivityX;
    const rawPitch = st.targetPitch + dy * sensitivityY;

    const lim = limitsRef.current;
    const softYaw = applySoftRotationLimit(rawYaw, -lim.maxYaw, lim.maxYaw, 0.2);
    const softPitch = applySoftRotationLimit(rawPitch, -lim.maxPitchDown, lim.maxPitchUp, 0.14);

    const deltaYaw = softYaw.value - st.targetYaw;
    const deltaPitch = softPitch.value - st.targetPitch;
    st.targetYaw = softYaw.value;
    st.targetPitch = softPitch.value;

    st.velYaw = clamp(deltaYaw / dt, -2.4, 2.4);
    st.velPitch = clamp(deltaPitch / dt, -1.8, 1.8);

    if (softYaw.hitLimit || softPitch.hitLimit) {
      haptics.rotationBoundary();
    } else if (roseReady && moveDist > 5) {
      audio.playRoseShimmer(Math.min(1, moveDist / 32));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = rotRef.current;
    if (!st.dragging || st.pointerId !== e.pointerId) return;
    st.dragging = false;
    st.pointerId = -1;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const useCssCrtFallback = activeBackend === 'canvas2d' && crtMode !== 'off';
  const crtCssClass = useCssCrtFallback ? `ascii-crt-fallback ascii-crt-${crtMode}` : '';

  return (
    <div
      ref={containerRef}
      className={`aurora-rose-scene ${crtCssClass}`.trim()}
      style={
        useCssCrtFallback
          ? ({ '--crt-intensity': crtIntensity } as React.CSSProperties)
          : undefined
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <canvas
        ref={canvasRef}
        className="aurora-rose-canvas"
        aria-label="Aurora boreal ASCII que revela una rosa en 3D interactiva"
      />

      {useCssCrtFallback && <div className="aurora-crt-overlay" aria-hidden="true" />}

      {caption !== '' && (
        <div className={`aurora-rose-caption ${roseReady ? 'is-visible' : ''}`} aria-live="polite">
          {caption}
        </div>
      )}

      <div
        className={`aurora-rose-hint ${roseReady && !hasInteracted ? 'is-visible' : ''}`}
        aria-hidden={!roseReady || hasInteracted}
      >
        <span>&lt;· desliza para girar ·&gt;</span>
      </div>

      <div
        className="aurora-corner-hud"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        {onReplay && (
          <button
            type="button"
            className="aurora-corner-btn"
            onClick={onReplay}
            aria-label="Volver al inicio"
            title="Volver al inicio"
          >
            [↺]
          </button>
        )}
        <AudioToggle muted={muted} onToggle={onToggleMute} />
      </div>
    </div>
  );
}
