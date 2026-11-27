import { useEffect, useRef, type MutableRefObject } from 'react';
import type { PublicParticipant, PublicTeam } from '../types';
import { UniverseEngine } from './engine';
import './universe.css';

type Props = {
  people: PublicParticipant[] | null;
  teams: PublicTeam[] | null;
  meId?: string | null;
  mode: 'interactive' | 'screen';
  selected?: string | null;
  matches?: Set<string> | null;
  meLabel?: string;
  horizonShift?: number;
  onSelect?: (id: string | null) => void;
  onArrive?: (p: PublicParticipant) => void;
  engineRef?: MutableRefObject<UniverseEngine | null>;
};

export function UniverseCanvas(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stars = useRef<HTMLCanvasElement>(null);
  const engine = useRef<UniverseEngine | null>(null);
  const cb = useRef(props);
  cb.current = props;

  useEffect(() => {
    const e = new UniverseEngine(canvas.current!, stars.current, {
      mode: props.mode,
      meLabel: props.meLabel,
      onSelect: (id) => cb.current.onSelect?.(id),
      onArrive: (p) => cb.current.onArrive?.(p),
    });
    engine.current = e;
    if (import.meta.env.DEV) (window as unknown as { __uni?: UniverseEngine }).__uni = e;
    if (props.engineRef) props.engineRef.current = e;
    return () => { e.destroy(); engine.current = null; if (props.engineRef) props.engineRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.mode, props.meLabel]);

  useEffect(() => {
    if (props.people && props.teams) engine.current?.setData(props.people, props.teams, props.meId ?? null);
  }, [props.people, props.teams, props.meId, props.mode, props.meLabel]);
  useEffect(() => { engine.current?.setSelected(props.selected ?? null); }, [props.selected, props.mode, props.meLabel]);
  useEffect(() => { engine.current?.setMatches(props.matches ?? null); }, [props.matches, props.mode, props.meLabel]);
  useEffect(() => { engine.current?.setHorizonShift(props.horizonShift ?? 0); }, [props.horizonShift, props.mode, props.meLabel]);

  return (
    <div className="uni-stage" data-mode={props.mode}>
      <div className="uni-nebula" aria-hidden="true" />
      <div className="uni-grid" aria-hidden="true" />
      <canvas ref={stars} className="uni-stars" aria-hidden="true" />
      <canvas ref={canvas} className="uni-canvas" />
    </div>
  );
}
