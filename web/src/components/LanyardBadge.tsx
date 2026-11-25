import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './ui';
import { useT } from '../i18n';
import './lanyard-badge.css';

type Props = {
  onClose: () => void;
  children: ReactNode;
  accent?: boolean;
  /** Short badge code printed near the top clip, e.g. "BUILDER PASS" */
  tag?: string;
  /** Right-side status label in the top bar */
  badgeStatus?: string;
  /** Optional footer serial code */
  serial?: string;
};

/**
 * Interactive 3D Physical Lanyard Badge ("甩工牌").
 *
 * Uses a real-time 2-joint damped spring-pendulum simulation (rAF, zero React re-renders per frame):
 *  - Joint 1 (top viewport anchor → woven TRAE strap): drop bounce + elastic strap stretch + pendulum swing.
 *  - Joint 2 (swivel metal clasp → laminated badge card): phase-lagged whip swing + 3D twistY/tiltX +
 *    live holographic foil glare driven by the instantaneous 3D angles.
 *  - Interactive: hover tilts gently in 3D; grab & drag any non-button area of the badge to flick it!
 *  - Retract exit: closing yanks the lanyard briskly upward off the top of the viewport with trailing whip.
 */
export function LanyardBadge({ onClose, children, accent, tag = 'BUILDER PASS', badgeStatus, serial }: Props) {
  const t = useT();
  const backdropRef = useRef<HTMLDivElement>(null);
  const pendulumRef = useRef<HTMLDivElement>(null);
  const strapRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [exiting, setExiting] = useState(false);
  const exitAtRef = useRef<number | null>(null);

  const triggerClose = useCallback(() => {
    if (exitAtRef.current !== null) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onCloseRef.current();
      return;
    }
    exitAtRef.current = performance.now();
    setExiting(true);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') triggerClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [triggerClose]);

  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pend = pendulumRef.current;
    const strap = strapRef.current;
    const card = cardRef.current;
    if (!pend || !strap || !card) return;

    if (reduced) {
      pend.style.transform = 'translate3d(-50%, 0, 0)';
      card.style.transform = 'none';
      return;
    }

    // Alternate whip direction subtly on each open so consecutive badge inspections feel fresh & organic
    const dir = (Math.floor(performance.now()) & 1) ? 1 : -1;

    // Spring-pendulum state: drop (px), strap swing (deg), card secondary whip (deg), 3D twistY/tiltX (deg)
    const s = {
      y: -Math.min(440, window.innerHeight * 0.52), vy: 1550,
      sa: -11 * dir, vsa: 155 * dir,
      ca: -18 * dir, vca: 265 * dir,
      ry: -34 * dir, vry: 380 * dir,
      rx: 18, vrx: -150,
      tx: 0, ty: 0, // subtle hover tilt targets
    };

    let dragging = false;
    let dragId = -1;
    let lastX = 0;
    let lastY = 0;
    let dragOffX = 0;
    let dragOffY = 0;
    let raf = 0;
    let last = performance.now();
    let exitKickApplied = false;
    let exitDone = false;

    const onDown = (e: PointerEvent) => {
      if (exitAtRef.current !== null) return;
      if (e.button && e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button, a, input, textarea, select')) return;
      dragging = true;
      dragId = e.pointerId;
      lastX = e.clientX;
      lastY = e.clientY;
      dragOffX = 0;
      dragOffY = 0;
      card.setPointerCapture(e.pointerId);
      card.dataset.drag = 'true';
    };

    const onMove = (e: PointerEvent) => {
      if (exitAtRef.current !== null) return;
      if (dragging && e.pointerId === dragId) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        dragOffX = Math.max(-140, Math.min(140, dragOffX + dx));
        dragOffY = Math.max(-36, Math.min(64, dragOffY + dy));
        // Pulling badge sideways rotates strap & tilts card physically
        s.sa = -dragOffX * 0.14;
        s.ca = -dragOffX * 0.11;
        s.y = dragOffY * 0.42;
        s.ry = Math.max(-28, Math.min(28, dragOffX * 0.24));
        s.rx = Math.max(-16, Math.min(18, -dragOffY * 0.22));
        // Store flick velocity for juicy release swing!
        s.vsa = Math.max(-260, Math.min(260, -dx * 14));
        s.vca = Math.max(-340, Math.min(340, -dx * 20));
        s.vry = Math.max(-420, Math.min(420, dx * 22));
        s.vy = Math.max(-600, Math.min(600, dy * 12));
        return;
      }
      // Subtle desktop hover 3D tilt + holographic foil tracking
      if (e.pointerType === 'mouse') {
        const r = card.getBoundingClientRect();
        const nx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2;
        const ny = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 2;
        s.tx = Math.max(-1, Math.min(1, nx));
        s.ty = Math.max(-1, Math.min(1, ny));
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== dragId) return;
      dragging = false;
      dragId = -1;
      delete card.dataset.drag;
    };

    const onLeave = () => { s.tx = 0; s.ty = 0; };

    card.addEventListener('pointerdown', onDown);
    card.addEventListener('pointermove', onMove);
    card.addEventListener('pointerup', onUp);
    card.addEventListener('pointercancel', onUp);
    card.addEventListener('pointerleave', onLeave);

    const tick = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;

      const exitAt = exitAtRef.current;
      if (exitAt !== null) {
        // ─── Retracting Exit: Yank lanyard upward & whip the badge cleanly off the top edge ───
        dragging = false;
        const elapsed = Math.max(0, (now - exitAt) / 1000);
        if (!exitKickApplied) {
          exitKickApplied = true;
          const kickDir = s.sa >= 0 ? 1 : -1;
          // Crisp tactile pre-tug & trailing pendulum whip as someone yanks the top of the strap
          s.vy = 280;
          s.vsa += 80 * kickDir;
          s.vca -= 240 * kickDir;
          s.vry += 280 * kickDir;
          s.vrx += 260;
        }

        // First 85ms: brief taut pre-tug; then brisk smooth upward retraction off the top edge!
        const ay = elapsed < 0.085 ? 1800 : -11800;
        s.vy += ay * dt;
        s.y += s.vy * dt;

        // Trailing angular inertia while flying upward
        s.vsa += (-52 * s.sa - 4.8 * s.vsa) * dt;
        s.sa += s.vsa * dt;
        s.vca += (-65 * s.ca - 4.2 * s.vca) * dt;
        s.ca += s.vca * dt;
        s.vry += (-36 * s.ry - 4.0 * s.vry) * dt;
        s.ry += s.vry * dt;
        s.vrx += (-52 * (s.rx - 26) - 5.0 * s.vrx) * dt;
        s.rx += s.vrx * dt;

        const stretch = elapsed < 0.095 ? 1 + Math.min(0.16, elapsed * 1.9) : 0.92;
        pend.style.transform = `translate3d(-50%, ${s.y.toFixed(2)}px, 0) rotate(${s.sa.toFixed(2)}deg)`;
        strap.style.transform = `scaleY(${stretch.toFixed(3)})`;
        card.style.transform = `rotateZ(${s.ca.toFixed(2)}deg) rotateY(${s.ry.toFixed(2)}deg) rotateX(${s.rx.toFixed(2)}deg)`;

        const gx = 50 + s.ry * 1.9 + s.ca * 0.8;
        const gy = 45 - s.rx * 2.1;
        card.style.setProperty('--gx', `${gx.toFixed(1)}%`);
        card.style.setProperty('--gy', `${gy.toFixed(1)}%`);
        card.style.setProperty('--sheen', '0.72');

        const exitLimit = -(window.innerHeight + 240);
        if ((s.y <= exitLimit || elapsed >= 0.48) && !exitDone) {
          exitDone = true;
          onCloseRef.current();
          return;
        }
        raf = requestAnimationFrame(tick);
        return;
      }

      if (!dragging) {
        // 1. Vertical drop spring (taut lanyard snap with crisp slight bounce)
        const ay = -195 * s.y - 16.5 * s.vy;
        s.vy += ay * dt;
        s.y += s.vy * dt;

        // 2. Primary pendulum (strap angle)
        const asa = -92 * s.sa - 7.8 * s.vsa;
        s.vsa += asa * dt;
        s.sa += s.vsa * dt;

        // 3. Secondary pendulum (card whip coupled to strap angular acceleration!)
        const aca = -118 * s.ca - 8.4 * s.vca - asa * 0.28;
        s.vca += aca * dt;
        s.ca += s.vca * dt;

        // 4. 3D twistY & tiltX springs (with subtle hover tracking once settled)
        const tgtRy = s.tx * 9.5;
        const tgtRx = -s.ty * 7.5;
        const ary = -108 * (s.ry - tgtRy) - 8.6 * s.vry;
        const arx = -112 * (s.rx - tgtRx) - 9.2 * s.vrx;
        s.vry += ary * dt;
        s.ry += s.vry * dt;
        s.vrx += arx * dt;
        s.rx += s.vrx * dt;
      }

      // Elastic strap stretch when y dips below rest (positive y = pulled down taut)
      const stretch = 1 + Math.max(-0.18, Math.min(0.24, s.y / 220));
      pend.style.transform = `translate3d(-50%, ${s.y.toFixed(2)}px, 0) rotate(${s.sa.toFixed(2)}deg)`;
      strap.style.transform = `scaleY(${stretch.toFixed(3)})`;
      card.style.transform = `rotateZ(${s.ca.toFixed(2)}deg) rotateY(${s.ry.toFixed(2)}deg) rotateX(${s.rx.toFixed(2)}deg)`;

      // Drive live holographic foil sheen from instantaneous 3D angles (zero React renders)
      const gx = 50 + s.ry * 1.9 + s.ca * 0.8;
      const gy = 45 - s.rx * 2.1;
      const motionEnergy = Math.min(1, (Math.abs(s.ry) + Math.abs(s.ca) + Math.abs(s.rx)) / 22);
      card.style.setProperty('--gx', `${gx.toFixed(1)}%`);
      card.style.setProperty('--gy', `${gy.toFixed(1)}%`);
      card.style.setProperty('--sheen', (0.18 + motionEnergy * 0.62).toFixed(3));

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      card.removeEventListener('pointerdown', onDown);
      card.removeEventListener('pointermove', onMove);
      card.removeEventListener('pointerup', onUp);
      card.removeEventListener('pointercancel', onUp);
      card.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <div className="lanyard-root" data-out={exiting || undefined}>
      {/* Separate backdrop sibling so fading the blur/scrim never makes the ascending badge invisible */}
      <div
        ref={backdropRef}
        className="lanyard-backdrop"
        data-out={exiting || undefined}
        onPointerDown={triggerClose}
      />

      <div className="lanyard-pendulum" ref={pendulumRef}>
        {/* Woven TRAE nylon lanyard strap anchored to top of screen */}
        <div className="lanyard-strap" ref={strapRef} aria-hidden="true">
          <span className="lanyard-strap-txt mono">TRAE · NTU</span>
        </div>

        {/* Machined brushed-gunmetal swivel buckle + tongue hooking into card slot */}
        <div className="lanyard-clasp" aria-hidden="true">
          <span className="lanyard-clasp-bar" />
          <span className="lanyard-clasp-neck" />
          <span className="lanyard-clasp-hook" />
        </div>

        {/* Laminated 3D Builder Pass Card */}
        <div
          className="lanyard-card"
          ref={cardRef}
          role="dialog"
          aria-modal="true"
          data-accent={accent || undefined}
        >
          <div className="lanyard-foil" aria-hidden="true" />

          {/* Top punched lanyard slot + badge header */}
          <div className="lanyard-top">
            <span className="lanyard-tag mono">{tag}</span>
            <div className="lanyard-slot" aria-hidden="true" />
            <div className="lanyard-top-r">
              {badgeStatus && <span className="lanyard-pill mono" data-accent={accent || undefined}>{badgeStatus}</span>}
              <button type="button" className="lanyard-close" onClick={triggerClose} aria-label={t('common.close')}>
                <Icon name="close" size={16} />
              </button>
            </div>
          </div>

          <div className="lanyard-body">
            {children}
          </div>

          {serial && (
            <footer className="lanyard-foot mono" aria-hidden="true">
              <span className="lanyard-serial">{serial}</span>
              <span className="lanyard-barcode" />
            </footer>
          )}
        </div>
      </div>
    </div>
  );
}
