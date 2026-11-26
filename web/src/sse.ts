import { useEffect, useRef } from 'react';
import type { DrawEvent, InterpretDraft, InterpretLine, InterpretStateEvent, Settings } from './types';

export type SSEHandlers = {
  hello?: (d: { serverTime: number }) => void;
  participants?: () => void;
  teams?: () => void;
  draw?: (d: DrawEvent) => void;
  redraw?: (d: { teamId: string }) => void;
  submission?: (d: { teamId: string }) => void;
  settings?: (d: Settings) => void;
  reset?: () => void;
  interpret_line?: (d: InterpretLine) => void;
  interpret_draft?: (d: { draft: InterpretDraft | null }) => void;
  interpret_state?: (d: InterpretStateEvent) => void;
  interpret_clear?: () => void;
  /** fired when the stream comes back after a drop — refetch everything */
  reconnect?: () => void;
};

const EVENTS = [
  'hello', 'participants', 'teams', 'draw', 'redraw', 'submission', 'settings', 'reset',
  'interpret_line', 'interpret_draft', 'interpret_state', 'interpret_clear',
] as const;

/**
 * One EventSource per page with explicit reconnect + backoff. (Native EventSource retries on
 * its own, but gives up for good on some proxy errors — e.g. a 502 while the server restarts.)
 */
export function useSSE(handlers: SSEHandlers, enabled = true) {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;
    let es: EventSource | null = null;
    let timer = 0;
    let attempt = 0;
    let dropped = false;
    let dead = false;

    const connect = () => {
      if (dead) return;
      es = new EventSource('/api/events');
      es.onopen = () => {
        attempt = 0;
        if (dropped) { dropped = false; ref.current.reconnect?.(); }
      };
      es.onerror = () => {
        es?.close();
        es = null;
        dropped = true;
        if (dead) return;
        const delay = Math.min(15000, 800 * 2 ** attempt++) + Math.random() * 600;
        window.clearTimeout(timer);
        timer = window.setTimeout(connect, delay);
      };
      EVENTS.forEach((name) => {
        es!.addEventListener(name, (ev) => {
          let data: any = {};
          try { data = JSON.parse((ev as MessageEvent).data || '{}'); } catch { /* ignore */ }
          (ref.current[name] as ((d: any) => void) | undefined)?.(data);
        });
      });
    };
    connect();

    // Phones suspend the stream in the background; reconnect promptly when we come back.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !es && !dead) {
        window.clearTimeout(timer);
        attempt = 0;
        connect();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      dead = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      es?.close();
    };
  }, [enabled]);
}

/** Trailing-edge throttle: collapses bursts of SSE pings into at most one call per `ms`. */
export function throttle(fn: () => void, ms: number): () => void {
  let last = 0;
  let timer = 0;
  return () => {
    const now = Date.now();
    const wait = last + ms - now;
    if (wait <= 0) { last = now; fn(); }
    else if (!timer) timer = window.setTimeout(() => { timer = 0; last = Date.now(); fn(); }, wait);
  };
}
