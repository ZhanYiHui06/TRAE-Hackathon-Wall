import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject } from 'react';
import type { PublicParticipant } from '../types';
import { reducedMotion } from '../components/motion';
import { hash32, type UniverseEngine } from './engine';
import './arrival-overlay.css';

type Props = {
  participant: PublicParticipant;
  engineRef?: MutableRefObject<UniverseEngine | null>;
  variant?: 'screen' | 'interactive';
  onDone: () => void;
};

type Stage = 'enter' | 'hold' | 'morph' | 'fly' | 'landed';

/**
 * Full-screen cinematic check-in arrival ceremony:
 *  1. Full-screen backdrop blur + center fade-in: "{name}，欢迎来到 TRAE World"
 *  2. Calm 3-second spotlight hold while the 3D planet locks onto this builder's exact hero coordinates
 *  3. Text condenses into a TRAE-emerald energy core and morphs directly into the builder's 3D avatar medallion
 *  4. Backdrop blur dissolves as the avatar glides & scales pixel-perfectly into its resting spot on the planet,
 *     handing off seamlessly to the live canvas avatar with double emerald shockwave ripples.
 */
export function ArrivalOverlay({ participant, engineRef, variant = 'interactive', onDone }: Props) {
  const [stage, setStage] = useState<Stage>('enter');
  const [flyStyle, setFlyStyle] = useState<CSSProperties | undefined>(undefined);
  const [noTarget, setNoTarget] = useState(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const landedRef = useRef(false);

  const baseSize = variant === 'screen' ? 124 : (typeof window !== 'undefined' && window.innerWidth < 540 ? 92 : 108);
  const avatarIdx = hash32(participant.id) % 18;
  const col = avatarIdx % 6;
  const row = Math.floor(avatarIdx / 6);
  const bgPos = `${(col / 5) * 100}% ${(row / 2) * 100}%`;

  useEffect(() => {
    const id = participant.id;
    const reduced = reducedMotion();
    landedRef.current = false;

    // Lock the planet onto this builder behind the blur and hide its canvas sprite until touchdown
    engineRef?.current?.holdArrival(id);

    const timers: number[] = [];
    const at = (ms: number, fn: () => void) => { timers.push(window.setTimeout(fn, ms)); };

    if (reduced) {
      at(40, () => setStage('hold'));
      at(3040, () => {
        landedRef.current = true;
        engineRef?.current?.igniteArrival(id);
        setStage('landed');
      });
      at(3300, () => onDoneRef.current());
    } else {
      // 0..520ms: blur + text fade-in
      at(40, () => setStage('hold'));
      // 520..3520ms: exact 3.0s crisp spotlight hold, then morph text → circular avatar
      at(3520, () => {
        // Re-assert lock in case participant list arrived just after mount
        engineRef?.current?.holdArrival(id);
        setStage('morph');
      });
      // 4120ms: glide avatar from viewport center onto its exact projected planet coordinates
      at(4120, () => {
        const rect = engineRef?.current?.getNodeScreenRect(id) ?? null;
        if (rect && rect.r > 4) {
          const dx = rect.x - window.innerWidth / 2;
          const dy = rect.y - window.innerHeight / 2;
          const scale = (rect.r * 2) / baseSize;
          setNoTarget(false);
          setFlyStyle({
            transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`,
          });
        } else {
          setNoTarget(true);
          setFlyStyle({ transform: 'translate3d(0, 12px, 0) scale(0.72)' });
        }
        setStage('fly');
      });
      // 4740ms: exact touchdown — reveal real canvas avatar & fire double TRAE-emerald shockwaves
      at(4740, () => {
        landedRef.current = true;
        engineRef?.current?.igniteArrival(id);
        setStage('landed');
      });
      // 4920ms: unmount overlay cleanly
      at(4920, () => onDoneRef.current());
    }

    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      if (!landedRef.current) engineRef?.current?.holdArrival(null);
    };
  }, [participant.id, engineRef, baseSize]);

  return (
    <div
      className="arr-root"
      data-stage={stage}
      data-variant={variant}
      data-notarget={noTarget || undefined}
      role="status"
      aria-live="polite"
    >
      <div className="arr-backdrop" aria-hidden="true" />
      <div className="arr-core" aria-hidden="true" />

      <div className="arr-stage">
        <h2 className="arr-text">
          <span className="arr-name">{participant.name}</span>
          <span className="arr-sep">，欢迎来到</span>
          <span className="arr-brand">TRAE World</span>
        </h2>

        <div
          className="arr-ava-wrap"
          style={{
            width: baseSize,
            height: baseSize,
            marginLeft: -baseSize / 2,
            marginTop: -baseSize / 2,
            ...flyStyle,
          }}
          aria-hidden="true"
        >
          <div className="arr-ava-halo" />
          <div className="arr-ava" style={{ backgroundPosition: `${bgPos}, center, center` }} />
          <div className="arr-ava-ring" />
        </div>
      </div>
    </div>
  );
}
