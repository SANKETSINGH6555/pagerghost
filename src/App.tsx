/**
 * PagerGhost — app shell.
 *
 * Provides:
 *   - PagerErrorBoundary: class-based error boundary showing a pager-style
 *     "SYS ERROR" fallback when any child throws during render.
 *   - PagerApp: the fully-wired inner component that composes all UI pieces.
 *   - App (default export): wraps PagerApp in PagerProvider.
 *
 * Layout:
 *   The page is split into two columns:
 *     Left  — PagerBody chassis (LCD + hardware buttons)
 *     Right — ScenarioLibrary, CustomInput, RfToggle side panel
 *
 * Buttons wired:
 *   READ     → dispatch READ        (opens detail screen)
 *   ACK      → dispatch ACK
 *   NEXT     → dispatch NEXT        (cycles messages)
 *   ESCALATE → dispatch ESCALATE + playChirp P1-STAT (when not muted)
 *   INSPECT  → dispatch SET_SCREEN inspector ↔ list toggle
 *   MUTE     → dispatch TOGGLE_MUTE; active={state.muted}
 */

import React, { useCallback } from 'react';
import { PagerProvider, usePager } from './store/pagerStore';
import { PagerBody } from './components/PagerBody';
import { DotMatrixLcd } from './components/DotMatrixLcd';
import { PagerButton } from './components/PagerButton';
import { ScenarioLibrary } from './components/ScenarioLibrary';
import { CustomInput } from './components/CustomInput';
import { RfToggle } from './components/RfToggle';
import { playChirp } from './audio/piezoSynth';

// ---------------------------------------------------------------------------
// Error boundary
// ---------------------------------------------------------------------------

interface ErrorBoundaryState {
  readonly hasError: boolean;
}

/**
 * Catches render errors inside the LCD/inspector area and shows a
 * pager-style "SYS ERROR" fallback screen.
 */
export class PagerErrorBoundary extends React.Component<
  { readonly children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { readonly children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('[PagerGhost] render error', error, info);
    }
  }

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="lcd-error-screen" role="alert" aria-live="assertive">
          <span className="lcd-text">** SYS ERROR **</span>
          <span className="lcd-text">RESTART REQUIRED</span>
        </div>
      );
    }
    return this.props.children;
  }
}

// ---------------------------------------------------------------------------
// Inner app (uses context)
// ---------------------------------------------------------------------------

function PagerApp(): React.JSX.Element {
  const { state, dispatch } = usePager();

  // ── Button handlers ────────────────────────────────────────────────────

  const handleRead = useCallback((): void => {
    dispatch({ type: 'READ' });
  }, [dispatch]);

  const handleAck = useCallback((): void => {
    dispatch({ type: 'ACK' });
  }, [dispatch]);

  const handleNext = useCallback((): void => {
    dispatch({ type: 'NEXT' });
  }, [dispatch]);

  const handleEscalate = useCallback((): void => {
    dispatch({ type: 'ESCALATE' });
    // Re-trigger P1 chirp to signal the escalation — only when not muted.
    if (!state.muted) {
      playChirp('P1-STAT');
    }
  }, [dispatch, state.muted]);

  const handleInspect = useCallback((): void => {
    // Toggle between inspector and list screen.
    const next = state.currentScreen === 'inspector' ? 'list' : 'inspector';
    dispatch({ type: 'SET_SCREEN', payload: next });
  }, [dispatch, state.currentScreen]);

  const handleMute = useCallback((): void => {
    dispatch({ type: 'TOGGLE_MUTE' });
  }, [dispatch]);

  // ── Button grid content ────────────────────────────────────────────────
  //
  // Layout inside PagerBody's .pager-body__button-grid (2-column grid):
  //   Row 1: READ    | ACK
  //   Row 2: NEXT    | ESCALATE
  //   Row 3: INSPECT | (gap)
  //   Row 4: MUTE    (full-width span)

  const buttonContent = (
    <>
      <PagerButton
        label="READ"
        onClick={handleRead}
        disabled={state.messages.length === 0}
        ariaLabel="Read active message"
      />
      <PagerButton
        label="ACK"
        onClick={handleAck}
        disabled={state.messages.length === 0}
        ariaLabel="Acknowledge active message"
      />
      <PagerButton
        label="NEXT"
        onClick={handleNext}
        disabled={state.messages.length === 0}
        ariaLabel="Cycle to next message"
      />
      <PagerButton
        label="ESCALATE"
        onClick={handleEscalate}
        disabled={state.messages.length === 0}
        variant="danger"
        ariaLabel="Escalate active message"
      />
      <PagerButton
        label="INSPECT"
        onClick={handleInspect}
        active={state.currentScreen === 'inspector'}
        ariaLabel={
          state.currentScreen === 'inspector'
            ? 'Close bitstream inspector'
            : 'Open bitstream inspector'
        }
      />
      {/* Spacer — keeps MUTE below on its own full-width row */}
      <span aria-hidden="true" />
      <PagerButton
        label="MUTE"
        onClick={handleMute}
        active={state.muted}
        variant="mute"
        ariaLabel={state.muted ? 'Unmute alerts' : 'Mute alerts'}
      />
    </>
  );

  // ── LCD content ────────────────────────────────────────────────────────
  const lcdContent = (
    <PagerErrorBoundary>
      <DotMatrixLcd />
    </PagerErrorBoundary>
  );

  return (
    <div className="pager-app">
      {/* Hidden title for screen-readers */}
      <h1 className="visually-hidden">PagerGhost — 1990s Hospital Pager</h1>

      {/* ── Main layout: pager body left, side panel right ──────────── */}
      <div className="pager-layout">
        {/* Left column: the physical pager chassis */}
        <PagerBody
          lcdContent={lcdContent}
          buttonContent={buttonContent}
          className="pager-layout__body"
        />

        {/* Right column: scenario / input / RF controls */}
        <aside
          className="pager-layout__panel"
          aria-label="Message controls"
        >
          <ScenarioLibrary />
          <CustomInput />
          <RfToggle />
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Default export — provider + shell
// ---------------------------------------------------------------------------

export default function App(): React.JSX.Element {
  return (
    <PagerProvider>
      <PagerApp />
    </PagerProvider>
  );
}
