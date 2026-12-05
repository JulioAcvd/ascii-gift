import { describe, expect, it } from 'vitest';
import { GyroscopeEngine } from '../src/engine/gyroscope';

describe('GyroscopeEngine shake detection', () => {
  it('ignores gentle parallax tilting and triggers once per deliberate shake with cooldown', () => {
    const gyro = new GyroscopeEngine();
    let shakes = 0;
    const unsubscribe = gyro.onShake(() => {
      shakes += 1;
    });

    // Gentle wrist tilt (~2.5 m/s^2) never triggers a shake
    for (let i = 0; i < 20; i++) {
      expect(gyro.processMotionSample(2.1, -1.4, 0.8, 1000 + i * 30, false)).toBe(false);
    }
    expect(shakes).toBe(0);

    // Two crisp shake spikes within 420ms -> triggers 1 shake
    expect(gyro.processMotionSample(13.2, 1.5, 0.4, 2000, false)).toBe(false);
    expect(gyro.processMotionSample(-13.8, -1.2, 0.5, 2110, false)).toBe(true);
    expect(shakes).toBe(1);

    // Immediate aftershock spikes within 750ms cooldown do NOT double-count
    expect(gyro.processMotionSample(22.0, 0, 0, 2250, false)).toBe(false);
    expect(gyro.processMotionSample(-22.0, 0, 0, 2400, false)).toBe(false);
    expect(shakes).toBe(1);

    // After cooldown expires (> 750ms), a crisp single wrist flick triggers a 2nd shake
    expect(gyro.processMotionSample(20.5, 2.0, 0, 3000, false)).toBe(true);
    expect(shakes).toBe(2);

    unsubscribe();
    expect(gyro.processMotionSample(21.0, 0, 0, 4000, false)).toBe(true);
    expect(shakes).toBe(2);
  });

  it('supports accelerationIncludingGravity fallback by filtering out static 9.81 m/s^2 gravity', () => {
    const gyro = new GyroscopeEngine();
    let shakes = 0;
    gyro.onShake(() => {
      shakes += 1;
    });

    // Phone held steady with gravity along Z -> zero false shakes
    for (let i = 0; i < 15; i++) {
      expect(gyro.processMotionSample(0.2, 0.1, 9.81, 1000 + i * 20, true)).toBe(false);
    }
    expect(shakes).toBe(0);

    // Deliberate side-to-side shake on top of gravity
    gyro.processMotionSample(16.5, 0.2, 9.81, 1500, true);
    const triggered = gyro.processMotionSample(-16.5, -0.3, 9.81, 1610, true);
    expect(triggered).toBe(true);
    expect(shakes).toBe(1);
  });
});
