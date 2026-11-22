import type { CSSProperties, ReactNode } from 'react';
import './glow-border.css';

/**
 * Apple Intelligence–style "wake" glow around a rounded control.
 * Idle: renders nothing visible (the child keeps its own hairline border).
 * Hover (pointer devices) / focus-within / `active`: a multicolour light runs
 * around the border with a soft bloom. Pure CSS, transform/opacity only.
 *
 * The wrapper is the layout box — give it the child's margins / max-width and
 * make the child fill it. `radius` must match the child's border-radius.
 */
export function GlowBorder({ children, className = '', radius = 999, width = 1.5, active, style }: {
  children: ReactNode;
  className?: string;
  /** border-radius of the wrapped control, px */
  radius?: number;
  /** ring thickness, px */
  width?: number;
  /** force the glow on (e.g. while a request is running) */
  active?: boolean;
  style?: CSSProperties;
}) {
  const vars = { '--glow-r': `${radius}px`, '--glow-w': `${width}px`, ...style } as CSSProperties;
  return (
    <div className={`glow ${className}`} data-active={active || undefined} style={vars}>
      <span className="glow-bloom" aria-hidden="true"><span className="glow-spin" /></span>
      {children}
      <span className="glow-ring" aria-hidden="true"><span className="glow-spin" /></span>
    </div>
  );
}
