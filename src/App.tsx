import { useCallback, useEffect, useRef, useState } from 'react';
import { GiftAudio } from './engine/giftAudio';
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
  const transitionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
        transitionTimerRef.current = null;
      }
      audio.dispose();
    };
  }, [audio]);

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
    transitionTo('aurora-rose');
  }, [audio, haptics, transitionTo]);

  const handleReplay = useCallback(() => {
    audio.unlock();
    audio.playRoseShimmer(0.7);
    haptics.softTouch();
    transitionTo('bubbles');
  }, [audio, haptics, transitionTo]);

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
            muted={muted}
            onToggleMute={handleToggleMute}
            onAllPopped={handleBubblesComplete}
          />
        )}

        {scene === 'aurora-rose' && (
          <AuroraRoseScene
            audio={audio}
            haptics={haptics}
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
