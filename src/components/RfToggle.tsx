/**
 * RfToggle — "Basement RF Dead-Zone" toggle.
 *
 * Controls `rfOnline` in the pager store. Dispatching TOGGLE_RF is all
 * this component does; the PagerProvider's useEffect owns queue drain logic
 * and fires automatically on the false → true transition.
 *
 * Visual design:
 *   - Physical-looking toggle switch with pressed/raised tactile feel.
 *   - "RF LIVE" (online): LCD-green indicator + 3-bar signal animation.
 *   - "BSMT RF DEAD ZONE" (offline): amber/red indicator + queued count.
 *   - All styling via CSS custom properties from pager.css + rf-toggle block.
 */

import React, { useCallback, useState } from 'react';
import { usePager, queue } from '../store/pagerStore';
import './pager.css';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface RfToggleProps {
  /** Optional extra class on the outer wrapper. */
  readonly className?: string;
}

// ---------------------------------------------------------------------------
// Signal bars sub-component (pure visual, animated via CSS)
// ---------------------------------------------------------------------------

/** Three animated signal bars shown when RF is online. */
function SignalBars({ active }: { readonly active: boolean }): React.JSX.Element {
  return (
    <span
      className={`rf-signal-bars${active ? ' rf-signal-bars--active' : ''}`}
      aria-hidden="true"
    >
      <span className="rf-signal-bars__bar rf-signal-bars__bar--1" />
      <span className="rf-signal-bars__bar rf-signal-bars__bar--2" />
      <span className="rf-signal-bars__bar rf-signal-bars__bar--3" />
    </span>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * Hardware-style RF toggle. Reading and writing `rfOnline` state only.
 *
 * The component intentionally does NOT call `queue.drain()` — the
 * PagerProvider's useEffect detects the false → true transition and drains
 * automatically. We import `queue` solely to read `queue.size` for the
 * "QUEUED: N" display when offline.
 */
export function RfToggle({ className }: RfToggleProps): React.JSX.Element {
  const { state, dispatch } = usePager();
  const { rfOnline } = state;

  // Visual pressed state for the toggle lever
  const [pressed, setPressed] = useState(false);

  const handleToggle = useCallback((): void => {
    dispatch({ type: 'TOGGLE_RF' });
  }, [dispatch]);

  const handlePointerDown = useCallback((): void => {
    setPressed(true);
  }, []);

  const handlePointerUp = useCallback((): void => {
    setPressed(false);
  }, []);

  const handlePointerCancel = useCallback((): void => {
    setPressed(false);
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>): void => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setPressed(true);
      }
    },
    [],
  );

  const handleKeyUp = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>): void => {
      if (e.key === 'Enter' || e.key === ' ') {
        setPressed(false);
        handleToggle();
      }
    },
    [handleToggle],
  );

  // Queue size snapshot — only relevant when offline
  const queuedCount = rfOnline ? 0 : queue.size;

  // Firmware-terse status label
  const statusLabel = rfOnline ? 'RF LIVE' : 'BSMT RF DEAD ZONE';

  // Accessibility: describe the current state and what the button will do
  const ariaLabel = rfOnline
    ? 'RF online — activate to simulate basement dead zone'
    : 'RF dead zone active — activate to restore RF connection';

  const outerClass = [
    'rf-toggle',
    rfOnline ? 'rf-toggle--online' : 'rf-toggle--offline',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const leverClass = [
    'rf-toggle__lever',
    rfOnline ? 'rf-toggle__lever--on' : 'rf-toggle__lever--off',
    pressed ? 'rf-toggle__lever--pressed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={outerClass}>
      {/* Top status row: indicator dot + signal bars + label */}
      <div className="rf-toggle__status" aria-live="polite" aria-atomic="true">
        {/* Indicator dot: green (online) or amber (offline) */}
        <span
          className={`rf-toggle__indicator${rfOnline ? ' rf-toggle__indicator--live' : ' rf-toggle__indicator--dead'}`}
          aria-hidden="true"
        />

        <SignalBars active={rfOnline} />

        <span className="rf-toggle__label">{statusLabel}</span>
      </div>

      {/* Queued count — appears only when offline and queue non-empty */}
      {!rfOnline && queuedCount > 0 && (
        <div className="rf-toggle__queue-count" aria-live="polite">
          {`QUEUED: ${queuedCount}`}
        </div>
      )}

      {/* Physical toggle lever button */}
      <button
        type="button"
        className={leverClass}
        onClick={handleToggle}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        aria-label={ariaLabel}
        aria-pressed={!rfOnline}
      >
        <span className="rf-toggle__lever-track" aria-hidden="true">
          <span className="rf-toggle__lever-thumb" aria-hidden="true" />
        </span>
        <span className="rf-toggle__lever-label" aria-hidden="true">
          {rfOnline ? 'ON' : 'OFF'}
        </span>
      </button>
    </div>
  );
}

export default RfToggle;
