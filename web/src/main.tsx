import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './styles/global.css';
import { session } from './api';
import { LangProvider } from './i18n';
import { Loading, Toasts, TopBarHost } from './components/ui';

// Every route is its own chunk: phones never download admin or big-screen code.
const Checkin = lazy(() => import('./pages/Checkin'));
const Universe = lazy(() => import('./pages/Universe'));
const Draw = lazy(() => import('./pages/Draw'));
const Submit = lazy(() => import('./pages/Submit'));
const Interpret = lazy(() => import('./pages/Interpret'));
const Judge = lazy(() => import('./pages/Judge'));
const ScreenUniverse = lazy(() => import('./pages/ScreenUniverse'));
const ScreenDraw = lazy(() => import('./pages/ScreenDraw'));
const ScreenShowcase = lazy(() => import('./pages/ScreenShowcase'));
const Admin = lazy(() => import('./admin/Admin'));

function Home() {
  return <Navigate to={session.token() ? '/universe' : '/checkin'} replace />;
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
