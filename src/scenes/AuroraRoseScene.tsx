import { useEffect, useRef, useState } from 'react';
import { AudioToggle } from '../components/AudioToggle';
import {
  AuroraRoseEngine,
  DEFAULT_ROSE_LIMITS,
  applySoftRotationLimit,
  type RoseRotationLimits,
} from '../engine/auroraRose';
import { rasterizeAsciiDedication } from '../engine/dedication';
import type { GiftAudio } from '../engine/giftAudio';
import { measureCellMetrics } from '../engine/glyphAtlas';
import type { GyroscopeEngine } from '../engine/gyroscope';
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
  /** Shared phone gyroscope controller for live tilt-reactive 3D light & motion. */
  gyro?: GyroscopeEngine;
  /** Controlled mute state. */
  muted: boolean;
  /** Callback to toggle mute state. */
  onToggleMute: () => void;
  /** Optional CRT mode override (defaults to flat fluorescent CRT). */
  crtMode?: CrtMode;
  /** Optional custom rotation bounds. */
  limits?: RoseRotationLimits;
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
  gyro,
  muted,
  onToggleMute,
  crtMode = 'fluorescent',
  limits = DEFAULT_ROSE_LIMITS,
  onReplay,
}: AuroraRoseSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<AuroraRoseEngine | null>(null);
  const elapsedRef = useRef(0);

  const [activeBackend, setActiveBackend] = useState<ActiveBackend>('webgl2');
  const [roseReady, setRoseReady] = useState(false);

  const crtIntensity = 1.05;

  // Interactive 3D rotation + touch light state (refs for 60-120fps zero-rerender dragging)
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
    pointerLightX: 0,
    pointerLightY: 0,
    pointerLightStrength: 0,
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
    engineRef.current = engine;
    elapsedRef.current = 0;

    // Phone-shake gesture counts as tapping whichever insect (honeybee or Morpho butterfly) is active!
    const unsubscribeShake = gyro?.onShake(() => {
      const shaken = engine.tryShakeCritter(elapsedRef.current);
      if (!shaken) return;
      if (shaken.kind === 'butterfly') {
        audio.playButterflyFlutter();
        haptics.butterflyFlutter();
      } else {
        audio.playBeeFlutter();
        if (shaken.departed) {
          haptics.sceneTransition();
        } else {
          haptics.beeFlutter();
        }
      }
    });
    let width = Math.max(240, container.clientWidth || window.innerWidth);
    let height = Math.max(240, container.clientHeight || window.innerHeight);

    // Classic detailed ASCII grid for the rose + dedicated micro-ASCII overlay layer (4.2px mobile)
    // for the HD 3D honeybee, Morpho Sapphire butterfly & sculpted ASCII heart + integrated ASCII dedication!
    const baseFont = width < 640 ? 7.5 : 10;
    const baseOverlayFont = width < 640 ? 4.2 : 5.4;
    const baseDedicationFont = width < 640 ? 11.5 : 13.5;
    let adaptiveBoost = 0;
    let currentFont = baseFont;
    let currentOverlayFont = baseOverlayFont;
    let currentDedicationFont = baseDedicationFont;
    let grid: GridBuffer = createGridBuffer(1, 1, 5, 10);
    let overlayGrid: GridBuffer = createGridBuffer(1, 1, 2.6, 5);
    let dedicationGrid: GridBuffer = createGridBuffer(1, 1, 7, 13);

    const rebuildGrid = (force = false) => {
      const targetFont = Math.max(7, Math.min(20, baseFont + adaptiveBoost));
      const targetOverlayFont = Math.max(3.8, Math.min(9, baseOverlayFont + adaptiveBoost * 0.45));
      const targetDedicationFont = width < 640 ? 11.5 : 13.5;
      const metrics = measureCellMetrics(targetFont);
      const cols = Math.max(18, Math.ceil(width / metrics.cellW));
      const rows = Math.max(16, Math.ceil(height / metrics.cellH));

      const oMetrics = measureCellMetrics(targetOverlayFont);
      const oCols = Math.max(32, Math.ceil(width / oMetrics.cellW));
      const oRows = Math.max(28, Math.ceil(height / oMetrics.cellH));

      const dMetrics = measureCellMetrics(targetDedicationFont);
      const dCols = Math.max(28, Math.floor(width / dMetrics.cellW));

      if (
        force ||
        currentFont !== targetFont ||
        currentOverlayFont !== targetOverlayFont ||
        currentDedicationFont !== targetDedicationFont ||
        grid.cols !== cols ||
        grid.rows !== rows ||
        overlayGrid.cols !== oCols ||
        overlayGrid.rows !== oRows ||
        dedicationGrid.cols !== dCols ||
        Math.abs(grid.cellW - metrics.cellW) > 0.05 ||
        Math.abs(grid.cellH - metrics.cellH) > 0.05
      ) {
        currentFont = targetFont;
        currentOverlayFont = targetOverlayFont;
        currentDedicationFont = targetDedicationFont;
        grid = createGridBuffer(cols, rows, metrics.cellW, metrics.cellH);
        overlayGrid = createGridBuffer(oCols, oRows, oMetrics.cellW, oMetrics.cellH);
        dedicationGrid = createGridBuffer(dCols, 1, dMetrics.cellW, dMetrics.cellH);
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
      elapsedRef.current = elapsed;

      if (rawDtMs > 1 && rawDtMs < 100) {
        avgIntervalMs = avgIntervalMs * 0.92 + rawDtMs * 0.08;
      }

      const workStart = performance.now();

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

      // Advance the HD 3D honeybee & Morpho Sapphire butterfly visiting the rose
      engine.stepBees(dt, elapsed);
      if (engine.butterfly.justArrived) {
        audio.playButterflyArrive();
        haptics.butterflyArrive();
      }

      // Sample phone gyroscope tilt for reactive 3D light + gentle physical parallax
      const tilt = gyro ? gyro.sample(dt) : { x: 0, y: 0, active: false };

      const st = rotRef.current;
      const lim = limitsRef.current;

      if (!st.dragging) {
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

        // Smoothly fade interactive finger light out after release
        st.pointerLightStrength *= Math.exp(-5.5 * dt);
      } else {
        st.pointerLightStrength += (1 - st.pointerLightStrength) * (1 - Math.exp(-10 * dt));
      }

      const smoothFollow = 1 - Math.exp(-12 * dt);
      st.yaw += (st.targetYaw - st.yaw) * smoothFollow;
      st.pitch += (st.targetPitch - st.pitch) * smoothFollow;

      // Blend generous gyroscope wrist freedom with finger-dragged rotation (still within graceful bounds)
      const combinedYaw = clamp(st.yaw + tilt.x * 0.68, -lim.maxYaw - 0.18, lim.maxYaw + 0.18);
      const combinedPitch = clamp(
        st.pitch + tilt.y * 0.34,
        -lim.maxPitchDown - 0.14,
        lim.maxPitchUp + 0.14
      );

      engine.rasterize(
        grid,
        {
          time: elapsed,
          yaw: combinedYaw,
          pitch: combinedPitch,
          reveal,
          gyroX: tilt.x,
          gyroY: tilt.y,
          pointerLightX: st.pointerLightX,
          pointerLightY: st.pointerLightY,
          pointerLightStrength: st.pointerLightStrength,
        },
        overlayGrid
      );

      const dedicationLayout = rasterizeAsciiDedication(
        dedicationGrid,
        overlayGrid,
        width,
        height,
        elapsed,
        reveal,
        tilt.x,
        tilt.y
      );

      renderer.render(
        grid,
        {
          mode: crtMode,
          intensity: crtIntensity,
          time: elapsed,
        },
        [
          {
            grid: overlayGrid,
            fontSize: currentOverlayFont,
          },
          {
            grid: dedicationGrid,
            fontSize: currentDedicationFont,
            offsetX: dedicationLayout.textOffsetX,
            offsetY: dedicationLayout.textOffsetY,
          },
        ]
      );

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
      unsubscribeShake?.();
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.dispose();
      engineRef.current = null;
    };
  }, [audio, crtIntensity, crtMode, gyro, haptics]);

  const updatePointerLight = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    rotRef.current.pointerLightX = clamp(((clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    rotRef.current.pointerLightY = clamp(((clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    audio.unlock();
    gyro?.enableFromUserGesture();

    const st = rotRef.current;
    st.dragging = true;
    st.pointerId = e.pointerId;
    st.lastX = e.clientX;
    st.lastY = e.clientY;
    st.lastMoveTime = performance.now();
    st.velYaw = 0;
    st.velPitch = 0;
    updatePointerLight(e.clientX, e.clientY);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore unsupported capture
    }

    // Check if the user touched the Morpho butterfly or the honeybee!
    const rect = containerRef.current?.getBoundingClientRect();
    const localX = rect ? e.clientX - rect.left : e.clientX;
    const localY = rect ? e.clientY - rect.top : e.clientY;
    const touchedCritter = engineRef.current?.tryTouchCritterAt(localX, localY, elapsedRef.current, 56, 68);

    if (touchedCritter?.kind === 'butterfly') {
      audio.playButterflyFlutter();
      haptics.butterflyFlutter();
    } else if (touchedCritter?.kind === 'bee') {
      audio.playBeeFlutter();
      if (touchedCritter.departed) {
        haptics.sceneTransition();
      } else {
        haptics.beeFlutter();
      }
    } else if (roseReady) {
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
    updatePointerLight(e.clientX, e.clientY);

    // Brushing directly over the butterfly or honeybee while dragging triggers its playful reaction!
    let brushedCritter = false;
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect && engineRef.current) {
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const brushed = engineRef.current.tryTouchCritterAt(localX, localY, elapsedRef.current, 38, 48);
      if (brushed?.kind === 'butterfly') {
        brushedCritter = true;
        audio.playButterflyFlutter();
        haptics.butterflyFlutter();
      } else if (brushed?.kind === 'bee') {
        brushedCritter = true;
        audio.playBeeFlutter();
        if (brushed.departed) {
          haptics.sceneTransition();
        } else {
          haptics.beeFlutter();
        }
      }
    }

    const moveDist = Math.hypot(dx, dy);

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
    } else if (!brushedCritter && roseReady && moveDist > 5) {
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
