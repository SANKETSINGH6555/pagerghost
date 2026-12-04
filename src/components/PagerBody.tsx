/**
 * PagerBody — translucent-slate pager chassis.
 *
 * Renders the outer hardware shell: rounded bezel, top header with the
 * fictional brand "PagerGhost" and model "PG-2600", the recessed LCD
 * screen area with LCD-artifact overlays (1 px pixel grid + backlight
 * bleed), a rubber-texture divider strip, and the button-grid slot.
 *
 * Children are split into two slots via named props:
 *   lcdContent    — rendered inside the recessed LCD panel
 *   buttonContent — rendered inside the button grid area
 *
 * Both slots are optional so the component can be rendered incrementally
 * as other sub-tasks complete.
 */

import React from 'react';
import './pager.css';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface PagerBodyProps {
  /** Content rendered inside the recessed LCD screen panel. */
  readonly lcdContent?: React.ReactNode;
  /** Content rendered inside the button grid area below the LCD. */
  readonly buttonContent?: React.ReactNode;
  /** Optional extra CSS class added to the outermost chassis element. */
  readonly className?: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * Outer pager chassis. Provides the hardware aesthetic: translucent-slate
 * body, bezel, 1 px LCD pixel-grid artifact, faint green backlight bleed.
 *
 * Brand: "PAGERGHOST" (fictional), model: "PG-2600" (fictional).
 * Zero third-party trademarks.
 */
export function PagerBody({
  lcdContent,
  buttonContent,
  className,
}: PagerBodyProps): React.JSX.Element {
  const chassisClass = className !== undefined
    ? `pager-body ${className}`
    : 'pager-body';

  return (
    <div className={chassisClass} role="main" aria-label="PagerGhost device">
      {/* ── Header: brand + model ──────────────────────────────────────── */}
      <header className="pager-body__header" aria-hidden="true">
        <span className="pager-body__brand">PagerGhost</span>
        <span className="pager-body__model">PG-2600</span>
      </header>

      {/* ── Recessed LCD screen panel ─────────────────────────────────── */}
      {/*
       * The .pager-body__lcd-area has two CSS pseudo-elements:
       *   ::before — 1 px pixel-grid lines (LCD dot-matrix artifact)
       *   ::after  — radial green backlight bleed (always subtle)
       * .pager-body__lcd-content sits above both (z-index 3).
       */}
      <div
        className="pager-body__lcd-area"
        role="region"
        aria-label="LCD display"
      >
        <div className="pager-body__lcd-content">
          {lcdContent}
        </div>
      </div>

      {/* ── Rubber-texture divider strip ──────────────────────────────── */}
      <div className="pager-body__divider" aria-hidden="true" />

      {/* ── Button grid ───────────────────────────────────────────────── */}
      <div
        className="pager-body__button-grid"
        role="toolbar"
        aria-label="Pager controls"
      >
        {buttonContent}
      </div>

      {/* ── Footer label ──────────────────────────────────────────────── */}
      <footer className="pager-body__footer" aria-hidden="true">
        ALPHANUMERIC PAGER · GHOST EDITION
      </footer>
    </div>
  );
}

export default PagerBody;
