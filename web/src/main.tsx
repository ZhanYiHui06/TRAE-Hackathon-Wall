import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './styles/global.css';
import { api, session } from './api';
import { LangProvider } from './i18n';
import { Loading, Toasts, TopBarHost } from './components/ui';

// Every route is its own chunk: phones never download admin or big-screen code.
const Checkin = lazy(() => import('./pages/Checkin'));
const Universe = lazy(() => import('./pages/Universe'));
const Showcase = lazy(() => import('./pages/Showcase'));
const Draw = lazy(() => import('./pages/Draw'));
const Submit = lazy(() => import('./pages/Submit'));
const Interpret = lazy(() => import('./pages/Interpret'));
const Judge = lazy(() => import('./pages/Judge'));
const ScreenUniverse = lazy(() => import('./pages/ScreenUniverse'));
const ScreenDraw = lazy(() => import('./pages/ScreenDraw'));
const ScreenShowcase = lazy(() => import('./pages/ScreenShowcase'));
const Admin = lazy(() => import('./admin/Admin'));

function Home() {
  const [dest, setDest] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const fallback = () => (session.token() ? '/universe' : '/checkin');
    api.state()
      .then((s) => {
        if (!alive) return;
        if (s.settings.screenMode === 'showcase' || s.settings.showcaseOpen) setDest('/showcase');
        else setDest(fallback());
      })
      .catch(() => { if (alive) setDest(fallback()); });
    return () => { alive = false; };
  }, []);
  if (!dest) return <div className="page"><Loading /></div>;
  return <Navigate to={dest} replace />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider>
      <BrowserRouter>
        <TopBarHost>
          <Suspense fallback={<div className="page"><Loading /></div>}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/checkin" element={<Checkin />} />
              <Route path="/universe" element={<Universe />} />
              <Route path="/showcase" element={<Showcase />} />
              <Route path="/draw" element={<Draw />} />
              <Route path="/submit" element={<Submit />} />
              <Route path="/interpret" element={<Interpret />} />
              <Route path="/judge/:token" element={<Judge />} />
              <Route path="/screen/universe" element={<ScreenUniverse />} />
              <Route path="/screen/draw" element={<ScreenDraw />} />
              <Route path="/screen/showcase" element={<ScreenShowcase />} />
              <Route path="/admin/*" element={<Admin />} />
              <Route path="*" element={<Home />} />
            </Routes>
          </Suspense>
        </TopBarHost>
      </BrowserRouter>
      <Toasts />
    </LangProvider>
  </StrictMode>,
);
