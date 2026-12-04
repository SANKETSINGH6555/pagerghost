/**
 * Backlight — EL-green backlight overlay for the LCD panel.
 *
 * Wraps its children in a relative container and overlays a radial
 * EL-green tint when the pager's backlight is active. The overlay uses
 * CSS transitions so toggling is smooth.
 *
 * The component reads `state.backlight` from the pager store; it does not
 * accept a boolean prop so the backlight state is always in sync with the
 * rest of the UI.
 *
 * Usage:
 *   <Backlight>
 *     <DotMatrixLcd ... />
 *   </Backlight>
 */

import React from 'react';
import { usePager } from '../store/pagerStore';
import './pager.css';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface BacklightProps {
  /** The LCD content to render beneath the backlight overlay. */
  readonly children: React.ReactNode;
  /** Optional extra CSS class added to the wrapper element. */
  readonly className?: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * Renders an EL-green backlight overlay over its children.
 * When `state.backlight` is true the overlay fades in; when false it
 * fades out. The overlay is a pointer-events-none pseudo-layer so it
 * never blocks interaction with the LCD content below it.
 */
export function Backlight({
  children,
  className,
}: BacklightProps): React.JSX.Element {
  const { state } = usePager();
  const isOn = state.backlight;

  const wrapperClass = className !== undefined
    ? `backlight ${className}`
    : 'backlight';

  const overlayClass = isOn
    ? 'backlight__overlay backlight__overlay--on'
    : 'backlight__overlay backlight__overlay--off';

  return (
    <div className={wrapperClass}>
      {/* Content layer */}
      {children}

      {/* EL-green tint overlay — pointer-events-none, fades in/out */}
      <div
        className={overlayClass}
        aria-hidden="true"
        data-backlight={isOn ? 'on' : 'off'}
      />
    </div>
  );
}

export default Backlight;
