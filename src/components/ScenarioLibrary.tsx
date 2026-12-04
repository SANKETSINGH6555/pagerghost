/**
 * ScenarioLibrary — one-click clinical scenario buttons.
 *
 * Four preset scenarios map to exact POCSAG shorthand strings. Each click:
 *   1. Encodes the shorthand into a transmission frame via `encodeMessage`.
 *   2. Runs `triage` and `parseShorthand` to build the SBAR/parsed payload.
 *   3. If RF is online: dispatches DELIVER_MESSAGE directly to the store.
 *      If RF is offline: enqueues the frame in the OfflineQueue for
 *      priority-drain on reconnect.
 *
 * The component is self-contained — it needs no external props.
 */

import React, { useCallback } from 'react';
import { PagerButton } from './PagerButton';
import { usePager, queue } from '../store/pagerStore';
import { encodeMessage } from '../protocol/pocsag';
import { triage, parseShorthand } from '../triage/sbarEngine';
import './pager.css';

// ---------------------------------------------------------------------------
// Scenario definitions
// ---------------------------------------------------------------------------

interface Scenario {
  readonly label: string;
  readonly shorthand: string;
  readonly variant: 'default' | 'danger' | 'mute';
}

const SCENARIOS: readonly Scenario[] = [
  {
    label: 'CODE STROKE',
    shorthand: 'STAT BED 4B BP 165/95 HR 88 SPO2 96% NIHSS 14',
    variant: 'danger',
  },
  {
    label: 'HYPERKALEMIA',
    shorthand: 'STAT BED 2C K+ 6.8 HR 52 BP 100/70',
    variant: 'danger',
  },
  {
    label: 'SEPTIC SHOCK',
    shorthand: 'CODE BED 7A BP 78/42 HR 142 SPO2 88% LACTATE 5.2',
    variant: 'danger',
  },
  {
    label: 'ROUTINE LAB',
    shorthand: 'BED 3D K+ 4.1 BP 128/82 HR 72 SPO2 98%',
    variant: 'default',
  },
] as const;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/** No external props required — the component is self-contained. */
export interface ScenarioLibraryProps {}

export function ScenarioLibrary(_props: ScenarioLibraryProps): React.JSX.Element {
  const { state, dispatch } = usePager();

  const handleScenario = useCallback(
    (shorthand: string): void => {
      const frame = encodeMessage(shorthand, 1234);
      const brief = triage(shorthand);
      const parsed = parseShorthand(shorthand);

      if (state.rfOnline) {
        dispatch({
          type: 'DELIVER_MESSAGE',
          payload: { frame, rawShorthand: shorthand, parsed, brief },
        });
      } else {
        queue.enqueue(frame, brief.severity);
      }
    },
    [state.rfOnline, dispatch],
  );

  return (
    <section
      className="scenario-library"
      aria-label="Clinical scenario library"
    >
      <div className="scenario-library__label lcd-line lcd-line--label">
        SCENARIOS
      </div>
      <div className="scenario-library__grid">
        {SCENARIOS.map((scenario) => (
          <PagerButton
            key={scenario.label}
            label={scenario.label}
            variant={scenario.variant}
            onClick={() => { handleScenario(scenario.shorthand); }}
            ariaLabel={`Send scenario: ${scenario.label}`}
          />
        ))}
      </div>
    </section>
  );
}

export default ScenarioLibrary;
