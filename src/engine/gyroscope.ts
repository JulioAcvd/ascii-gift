/**
 * Mobile gyroscope / DeviceOrientation controller with automatic neutral-posture
 * calibration and seamless iOS 13+ permission handling.
 *
 * Outputs smooth normalized tilt in [-1, 1] for both X (left/right roll) and
 * Y (up/down pitch), driving reactive 3D lighting and subtle parallax on phones.
 */

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class GyroscopeEngine {
  private active = false;
  private listening = false;
  private permissionRequested = false;

  private baselineGamma: number | null = null;
  private baselineBeta: number | null = null;

  private rawX = 0;
  private rawY = 0;
  private smoothX = 0;
  private smoothY = 0;

  private readonly onOrientation = (e: DeviceOrientationEvent): void => {
    if (e.gamma === null || e.beta === null) return;

    const gamma = e.gamma; // left-right tilt (-90..90 deg)
    const beta = e.beta;   // front-back tilt (-180..180 deg)

    if (this.baselineGamma === null || this.baselineBeta === null) {
      this.baselineGamma = gamma;
      this.baselineBeta = beta;
    } else {
      // Only adapt baseline very slowly when close to resting posture,
      // so deliberately holding a wide phone tilt keeps full range without fighting back!
      const nearRest = Math.abs(gamma - this.baselineGamma) < 12 && Math.abs(beta - this.baselineBeta) < 12;
      if (nearRest) {
        this.baselineGamma += (gamma - this.baselineGamma) * 0.0012;
        this.baselineBeta += (beta - this.baselineBeta) * 0.0012;
      }
    }

    const dGamma = gamma - this.baselineGamma;
    const dBeta = beta - this.baselineBeta;

    // Wider expressive tilt range (~35 deg wrist tilt -> [-1.35, 1.35]) for freer 3D exploration
    this.rawX = clamp(dGamma / 24, -1.35, 1.35);
    this.rawY = clamp(dBeta / 22, -1.25, 1.25);
    this.active = true;
  };

  /**
   * Automatically attaches on browsers that don't require an explicit iOS permission prompt (e.g. Android Chrome).
   */
  autoAttachIfSupported(): void {
    if (typeof window === 'undefined' || this.listening) return;
    if (typeof DeviceOrientationEvent === 'undefined') return;
    const ctor = DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof ctor.requestPermission !== 'function') {
      this.attach();
    }
  }

  /**
   * Call inside any user tap/pointer event (e.g. first bubble pop or rose touch).
   * Requests iOS 13+ sensor permission cleanly when required; starts immediately on Android.
   */
  enableFromUserGesture(): void {
    if (typeof window === 'undefined' || this.listening) return;
    if (typeof DeviceOrientationEvent === 'undefined') return;

    const ctor = DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof ctor.requestPermission === 'function') {
      if (this.permissionRequested) return;
      this.permissionRequested = true;
      void ctor
        .requestPermission()
        .then((state) => {
          if (state === 'granted') {
            this.attach();
          }
        })
        .catch(() => {
          // Ignore if denied or unavailable in non-HTTPS context
        });
      return;
    }

    this.attach();
  }

  /**
   * Advance smoothing filter once per animation frame and return current normalized tilt.
   */
  sample(dt: number): { x: number; y: number; active: boolean } {
    if (!this.active) {
      return { x: 0, y: 0, active: false };
    }
    const alpha = 1 - Math.exp(-7.5 * Math.min(0.05, Math.max(0.001, dt)));
    this.smoothX += (this.rawX - this.smoothX) * alpha;
    this.smoothY += (this.rawY - this.smoothY) * alpha;
    return { x: this.smoothX, y: this.smoothY, active: true };
  }

  recenter(): void {
    this.baselineGamma = null;
    this.baselineBeta = null;
  }

  dispose(): void {
    if (this.listening && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientation', this.onOrientation);
    }
    this.listening = false;
    this.active = false;
  }

  private attach(): void {
    if (this.listening || typeof window === 'undefined') return;
    this.listening = true;
    window.addEventListener('deviceorientation', this.onOrientation, { passive: true });
  }
}
