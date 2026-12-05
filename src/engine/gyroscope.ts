/**
 * Mobile gyroscope / DeviceOrientation controller with automatic neutral-posture
 * calibration and seamless iOS 13+ permission handling.
 *
 * Outputs smooth normalized tilt in [-1, 1] for both X (left/right roll) and
 * Y (up/down pitch), driving reactive 3D lighting and subtle parallax on phones.
 */

interface DeviceSensorEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const SHAKE_PEAK_THRESHOLD = 11.5; // m/s^2 linear accel (deliberate shake vs ~1-3.5 m/s^2 gentle tilt)
const SHAKE_STRONG_FLICK_THRESHOLD = 18.5; // m/s^2 single crisp wrist snap
const SHAKE_MIN_PEAK_GAP_MS = 45;
const SHAKE_WINDOW_MS = 420;
const SHAKE_COOLDOWN_MS = 750;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class GyroscopeEngine {
  private active = false;
  private listening = false;
  private motionListening = false;
  private permissionRequested = false;
  private motionPermissionRequested = false;

  private baselineGamma: number | null = null;
  private baselineBeta: number | null = null;

  private rawX = 0;
  private rawY = 0;
  private smoothX = 0;
  private smoothY = 0;

  // High-pass gravity estimator (fallback when acceleration without gravity isn't provided)
  private gravInitialized = false;
  private gravX = 0;
  private gravY = 0;
  private gravZ = 0;

  // Shake detection state
  private lastPeakMs = -10_000;
  private peakCount = 0;
  private lastShakeMs = -10_000;
  private readonly shakeListeners = new Set<() => void>();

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

  private readonly onMotion = (e: DeviceMotionEvent): void => {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const acc = e.acceleration;
    if (acc && acc.x !== null && acc.y !== null && acc.z !== null) {
      this.processMotionSample(acc.x, acc.y, acc.z, nowMs, false);
      return;
    }
    const accG = e.accelerationIncludingGravity;
    if (accG && accG.x !== null && accG.y !== null && accG.z !== null) {
      this.processMotionSample(accG.x, accG.y, accG.z, nowMs, true);
    }
  };

  /**
   * Subscribes to deliberate phone-shake events (returns an unsubscribe cleanup function).
   */
  onShake(listener: () => void): () => void {
    this.shakeListeners.add(listener);
    return () => {
      this.shakeListeners.delete(listener);
    };
  }

  /**
   * Evaluates one accelerometer sample (m/s^2) and fires shake listeners when a deliberate
   * phone shake or crisp wrist flick is detected (ignoring gentle parallax tilts).
   */
  processMotionSample(
    ax: number,
    ay: number,
    az: number,
    nowMs: number,
    includesGravity = false
  ): boolean {
    let lx = ax;
    let ly = ay;
    let lz = az;

    if (includesGravity) {
      if (!this.gravInitialized) {
        this.gravInitialized = true;
        this.gravX = ax;
        this.gravY = ay;
        this.gravZ = az;
        return false;
      }
      // First-order low-pass filter isolates gravity; residual is linear shake acceleration
      this.gravX = this.gravX * 0.8 + ax * 0.2;
      this.gravY = this.gravY * 0.8 + ay * 0.2;
      this.gravZ = this.gravZ * 0.8 + az * 0.2;
      lx = ax - this.gravX;
      ly = ay - this.gravY;
      lz = az - this.gravZ;
    }

    if (nowMs - this.lastShakeMs < SHAKE_COOLDOWN_MS) {
      return false;
    }

    const mag = Math.hypot(lx, ly, lz);
    if (mag < SHAKE_PEAK_THRESHOLD) {
      if (nowMs - this.lastPeakMs > SHAKE_WINDOW_MS) {
        this.peakCount = 0;
      }
      return false;
    }

    let triggered = false;
    if (mag >= SHAKE_STRONG_FLICK_THRESHOLD) {
      triggered = true;
    } else if (nowMs - this.lastPeakMs >= SHAKE_MIN_PEAK_GAP_MS) {
      if (nowMs - this.lastPeakMs <= SHAKE_WINDOW_MS) {
        this.peakCount += 1;
      } else {
        this.peakCount = 1;
      }
      this.lastPeakMs = nowMs;
      if (this.peakCount >= 2) {
        triggered = true;
      }
    }

    if (triggered) {
      this.lastShakeMs = nowMs;
      this.lastPeakMs = nowMs;
      this.peakCount = 0;
      for (const listener of this.shakeListeners) {
        listener();
      }
      return true;
    }
    return false;
  }

  /**
   * Automatically attaches on browsers that don't require an explicit iOS permission prompt (e.g. Android Chrome).
   */
  autoAttachIfSupported(): void {
    if (typeof window === 'undefined') return;
    if (!this.listening && typeof DeviceOrientationEvent !== 'undefined') {
      const ctor = DeviceOrientationEvent as unknown as DeviceSensorEventWithPermission;
      if (typeof ctor.requestPermission !== 'function') {
        this.attach();
      }
    }
    if (!this.motionListening && typeof DeviceMotionEvent !== 'undefined') {
      const motionCtor = DeviceMotionEvent as unknown as DeviceSensorEventWithPermission;
      if (typeof motionCtor.requestPermission !== 'function') {
        this.attachMotion();
      }
    }
  }

  /**
   * Call inside any user tap/pointer event (e.g. first bubble pop or rose touch).
   * Requests iOS 13+ orientation & motion permissions cleanly when required; starts immediately on Android.
   */
  enableFromUserGesture(): void {
    if (typeof window === 'undefined') return;

    if (!this.listening && typeof DeviceOrientationEvent !== 'undefined') {
      const ctor = DeviceOrientationEvent as unknown as DeviceSensorEventWithPermission;
      if (typeof ctor.requestPermission === 'function') {
        if (!this.permissionRequested) {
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
        }
      } else {
        this.attach();
      }
    }

    if (!this.motionListening && typeof DeviceMotionEvent !== 'undefined') {
      const motionCtor = DeviceMotionEvent as unknown as DeviceSensorEventWithPermission;
      if (typeof motionCtor.requestPermission === 'function') {
        if (!this.motionPermissionRequested) {
          this.motionPermissionRequested = true;
          void motionCtor
            .requestPermission()
            .then((state) => {
              if (state === 'granted') {
                this.attachMotion();
              }
            })
            .catch(() => {
              // Ignore if denied or unavailable in non-HTTPS context
            });
        }
      } else {
        this.attachMotion();
      }
    }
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
    if (typeof window !== 'undefined') {
      if (this.listening) {
        window.removeEventListener('deviceorientation', this.onOrientation);
      }
      if (this.motionListening) {
        window.removeEventListener('devicemotion', this.onMotion);
      }
    }
    this.listening = false;
    this.motionListening = false;
    this.active = false;
    this.shakeListeners.clear();
  }

  private attach(): void {
    if (this.listening || typeof window === 'undefined') return;
    this.listening = true;
    window.addEventListener('deviceorientation', this.onOrientation, { passive: true });
  }

  private attachMotion(): void {
    if (this.motionListening || typeof window === 'undefined') return;
    this.motionListening = true;
    window.addEventListener('devicemotion', this.onMotion, { passive: true });
  }
}
