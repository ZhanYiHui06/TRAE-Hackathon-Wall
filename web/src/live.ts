import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, session } from './api';
import { errStatus } from './i18n';
import { throttle, useSSE, type SSEHandlers } from './sse';
import type { Me, Settings } from './types';

/**
 * Live participant session: /api/me + settings, kept fresh by SSE.
 * Redirects to /checkin when there is no (valid) token or the event is reset.
 */
export function useMeLive(extra?: SSEHandlers) {
  const nav = useNavigate();
  const [me, setMe] = useState<Me | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [offline, setOffline] = useState(false);
  const extraRef = useRef(extra);
  extraRef.current = extra;

  const kick = useCallback(() => { session.clear(); nav('/checkin', { replace: true }); }, [nav]);

  const refresh = useCallback(async () => {
    if (!session.token()) { kick(); return null; }
    try {
      const m = await api.me();
      setMe(m);
      setOffline(false);
      return m;
    } catch (e) {
      const s = errStatus(e);
      if (s === 401) kick();
      else setOffline(true);
      return null;
    }
  }, [kick]);

  const refreshState = useCallback(() => {
    api.state().then((s) => setSettings(s.settings)).catch(() => {});
  }, []);

  useEffect(() => { refresh(); refreshState(); }, [refresh, refreshState]);

  const refreshSoon = useMemo(() => throttle(() => { refresh(); }, 1000), [refresh]);

  useSSE({
    teams: () => { refreshSoon(); extraRef.current?.teams?.(); },
    participants: () => { extraRef.current?.participants?.(); },
    redraw: (d) => { refreshSoon(); extraRef.current?.redraw?.(d); },
    draw: (d) => { refreshSoon(); extraRef.current?.draw?.(d); },
    submission: (d) => { refreshSoon(); extraRef.current?.submission?.(d); },
    settings: (s) => { setSettings(s); extraRef.current?.settings?.(s); },
    reset: () => kick(),
    reconnect: () => { refresh(); refreshState(); extraRef.current?.reconnect?.(); },
  });

  return { me, settings, refresh, offline, setMe };
}
