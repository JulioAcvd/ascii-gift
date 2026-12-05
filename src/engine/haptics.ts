/**
 * Mobile-friendly haptic feedback helper using the Vibration API.
 * Gracefully no-ops on unsupported browsers (e.g. desktop / iOS Safari).
 */
export class HapticsEngine {
  private enabled: boolean;
  private lastBoundaryTime = 0;

  constructor(enabled = true) {
    this.enabled = enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  private pulse(pattern: number | number[]): void {
    if (!this.enabled || !this.isSupported()) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore if browser blocks vibration outside a user gesture
    }
  }

  /** Crisp tactile pop scaled gently by bubble radius. */
  pop(radius: number): void {
    const norm = Math.max(0, Math.min(1, (radius - 24) / 90));
    const ms = Math.round(10 + norm * 12);
    this.pulse(ms);
  }

  /** Enchanted rising pulse when finishing Scene 1 and transitioning to the Aurora. */
  sceneTransition(): void {
    this.pulse([14, 52, 20, 58, 34]);
  }

  /** Soft blooming pulse when the 3D rose materializes out of the aurora. */
  roseReveal(): void {
    this.pulse([12, 60, 18, 70, 26]);
  }

  /** Subtle touch confirmation when grabbing the 3D rose. */
  softTouch(): void {
    this.pulse(7);
  }

  /** Delicate playful wing-flutter double-tap when gently startling the bee off the rose. */
  beeFlutter(): void {
    this.pulse([7, 28, 10]);
  }

  /** Soft cascading shimmer pulse when the Morpho butterfly arrives over the rose. */
  butterflyArrive(): void {
    this.pulse([10, 48, 16, 58, 22]);
  }

  /** Weightless, airy triple-flutter pulse when touching the Morpho butterfly. */
  butterflyFlutter(): void {
    this.pulse([6, 36, 8, 42, 6]);
  }

  /** Gentle tactile bump when hitting the soft rotation limit (throttled). */
  rotationBoundary(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastBoundaryTime < 260) return;
    this.lastBoundaryTime = now;
    this.pulse(9);
  }
}
