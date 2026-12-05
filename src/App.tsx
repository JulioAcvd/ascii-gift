import { useCallback, useEffect, useRef, useState } from 'react';
import { GiftAudio } from './engine/giftAudio';
import { GyroscopeEngine } from './engine/gyroscope';
import { HapticsEngine } from './engine/haptics';
import { AuroraRoseScene } from './scenes/AuroraRoseScene';
import { BubblesScene } from './scenes/BubblesScene';

type SceneId = 'bubbles' | 'aurora-rose';

const TRANSITION_MS = 620;

export function App() {
  const [scene, setScene] = useState<SceneId>('bubbles');
  const [exiting, setExiting] = useState(false);
  const [muted, setMuted] = useState(false);

  const [audio] = useState(() => new GiftAudio(false));
  const [haptics] = useState(() => new HapticsEngine(true));
  const [gyro] = useState(() => new GyroscopeEngine());
  const transitionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    gyro.autoAttachIfSupported();
    return () => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
        transitionTimerRef.current = null;
      }
      audio.dispose();
      gyro.dispose();
    };
  }, [audio, gyro]);

  const transitionTo = useCallback((next: SceneId) => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
    }
    setExiting(true);
    transitionTimerRef.current = window.setTimeout(() => {
      transitionTimerRef.current = null;
      setScene(next);
      setExiting(false);
    }, TRANSITION_MS);
  }, []);

  const handleBubblesComplete = useCallback(() => {
    audio.playTransitionToAurora();
    haptics.sceneTransition();
    gyro.recenter();
    transitionTo('aurora-rose');
  }, [audio, gyro, haptics, transitionTo]);

  const handleReplay = useCallback(() => {
    audio.unlock();
    gyro.enableFromUserGesture();
    audio.playRoseShimmer(0.7);
    haptics.softTouch();
    transitionTo('bubbles');
  }, [audio, gyro, haptics, transitionTo]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audio.setMuted(next);
      if (!next) {
        audio.unlock();
      }
      return next;
    });
  }, [audio]);

  return (
    <div className="gift-stage">
      <div key={scene} className={`gift-scene-layer ${exiting ? 'is-exiting' : ''}`}>
        {scene === 'bubbles' && (
          <BubblesScene
            audio={audio}
            haptics={haptics}
            gyro={gyro}
            muted={muted}
            onToggleMute={handleToggleMute}
            onAllPopped={handleBubblesComplete}
          />
        )}

        {scene === 'aurora-rose' && (
          <AuroraRoseScene
            audio={audio}
            haptics={haptics}
            gyro={gyro}
            muted={muted}
            onToggleMute={handleToggleMute}
            onReplay={handleReplay}
          />
        )}
      </div>
    </div>
  );
}

export default App;
