/**
 * PagerGhost — central state store.
 *
 * A useReducer-based store in a React context. All correctness-critical
 * logic (encoding, triage, queue) stays in the pure modules; this module
 * is the only React-aware coordinator.
 *
 * Module-level singletons (outside React, shared across the whole session):
 *   queue        — the OfflineQueue instance
 *   deliveredIds — set of Message IDs already delivered to state
 *
 * Side effects (audio chirps) are NOT called inside the reducer. The
 * PagerProvider fires them in a useEffect that watches the last delivered
 * message, so they execute after state has settled.
 */

import React, {
  createContext,
  useContext,
  useReducer,
  useEffect,
  useRef,
} from 'react';
import type { EncodedFrame, DecodedFrame } from '../protocol/pocsag';
import { decodeFrame } from '../protocol/pocsag';
import type { ParsedShorthand, SbarBrief, SeverityTier } from '../triage/sbarEngine';
import { parseShorthand, triage } from '../triage/sbarEngine';
import { OfflineQueue } from '../storage/offlineQueue';
import { playChirp } from '../audio/piezoSynth';

// ---------------------------------------------------------------------------
// Module-level singletons
// ---------------------------------------------------------------------------

export const queue = new OfflineQueue();
export const deliveredIds = new Set<string>();

// ---------------------------------------------------------------------------
// UiMessage
// ---------------------------------------------------------------------------

export interface UiMessage {
  readonly messageId: string;
  readonly rawShorthand: string;
  readonly parsed: ParsedShorthand;
  readonly brief: SbarBrief;
  readonly frame: EncodedFrame;
  readonly decoded: DecodedFrame;
  readonly read: boolean;
  readonly acknowledged: boolean;
  readonly escalated: boolean;
  readonly receivedAt: number;
}

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------

export interface PagerState {
  readonly messages: readonly UiMessage[];
  readonly rfOnline: boolean;
  readonly backlight: boolean;
  readonly muted: boolean;
  readonly currentScreen: 'list' | 'detail' | 'inspector';
  readonly activeMessageIndex: number;
}

const initialState: PagerState = {
  messages: [],
  rfOnline: true,
  backlight: true,
  muted: false,
  currentScreen: 'list',
  activeMessageIndex: 0,
};

// ---------------------------------------------------------------------------
// Action discriminated union
// ---------------------------------------------------------------------------

export type PagerAction =
  | {
      type: 'DELIVER_MESSAGE';
      payload: {
        frame: EncodedFrame;
        rawShorthand: string;
        parsed: ParsedShorthand;
        brief: SbarBrief;
      };
    }
  | { type: 'READ' }
  | { type: 'ACK' }
  | { type: 'NEXT' }
  | { type: 'ESCALATE' }
  | { type: 'TOGGLE_RF' }
  | { type: 'TOGGLE_BACKLIGHT' }
  | { type: 'TOGGLE_MUTE' }
  | { type: 'SET_SCREEN'; payload: PagerState['currentScreen'] };

// ---------------------------------------------------------------------------
// Reducer (pure — no side effects)
// ---------------------------------------------------------------------------

function pagerReducer(state: PagerState, action: PagerAction): PagerState {
  switch (action.type) {
    case 'DELIVER_MESSAGE': {
      const { frame, rawShorthand, parsed, brief } = action.payload;
      const decoded = decodeFrame(frame.codewords, frame.messageId);
      const msg: UiMessage = {
        messageId: frame.messageId,
        rawShorthand,
        parsed,
        brief,
        frame,
        decoded,
        read: false,
        acknowledged: false,
        escalated: false,
        receivedAt: state.messages.length, // monotonic within session
      };
      // Track in the delivered set so the queue can deduplicate
      deliveredIds.add(frame.messageId);
      return {
        ...state,
        messages: [...state.messages, msg],
        // If this is the first message, make it active
        activeMessageIndex:
          state.messages.length === 0 ? 0 : state.activeMessageIndex,
      };
    }

    case 'READ': {
      const { messages, activeMessageIndex, currentScreen } = state;
      if (messages.length === 0) return state;
      // Toggle between list and detail; mark the active message read when opening detail.
      if (currentScreen === 'detail') {
        return { ...state, currentScreen: 'list' };
      }
      const updated = messages.map((m, i) =>
        i === activeMessageIndex ? { ...m, read: true } : m,
      );
      return { ...state, messages: updated, currentScreen: 'detail' };
    }

    case 'ACK': {
      const { messages, activeMessageIndex } = state;
      if (messages.length === 0) return state;
      const updated = messages.map((m, i) =>
        i === activeMessageIndex ? { ...m, acknowledged: true } : m,
      );
      return { ...state, messages: updated };
    }

    case 'NEXT': {
      const { messages, activeMessageIndex } = state;
      if (messages.length === 0) return state;
      const next = (activeMessageIndex + 1) % messages.length;
      return { ...state, activeMessageIndex: next };
    }

    case 'ESCALATE': {
      const { messages, activeMessageIndex } = state;
      if (messages.length === 0) return state;
      const updated = messages.map((m, i) =>
        i === activeMessageIndex ? { ...m, escalated: true } : m,
      );
      return { ...state, messages: updated };
    }

    case 'TOGGLE_RF': {
      // Drain side effect happens in PagerProvider useEffect
      return { ...state, rfOnline: !state.rfOnline };
    }

    case 'TOGGLE_BACKLIGHT':
      return { ...state, backlight: !state.backlight };

    case 'TOGGLE_MUTE':
      return { ...state, muted: !state.muted };

    case 'SET_SCREEN':
      return { ...state, currentScreen: action.payload };

    default: {
      // Exhaustive check: TypeScript narrows `action` to `never` here
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

// ---------------------------------------------------------------------------
// Helper: build a DELIVER_MESSAGE payload from a drained EncodedFrame
// ---------------------------------------------------------------------------

/**
 * When a frame is drained from the queue, we re-triage its message text
 * to reconstruct the full DELIVER_MESSAGE payload. The original shorthand
 * is the frame's `message` field (set by encodeMessage).
 */
function drainedFramePayload(frame: EncodedFrame): {
  type: 'DELIVER_MESSAGE';
  payload: { frame: EncodedFrame; rawShorthand: string; parsed: ParsedShorthand; brief: SbarBrief };
} {
  const rawShorthand = frame.message;
  const parsed = parseShorthand(rawShorthand);
  const brief = triage(rawShorthand);
  return {
    type: 'DELIVER_MESSAGE',
    payload: { frame, rawShorthand, parsed, brief },
  };
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

interface PagerContextValue {
  state: PagerState;
  dispatch: React.Dispatch<PagerAction>;
}

export const PagerContext = createContext<PagerContextValue | null>(null);

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

interface PagerProviderProps {
  readonly children: React.ReactNode;
}

/**
 * Wraps the app and owns the reducer store. Side effects that must NOT
 * live inside the reducer (audio chirps, queue draining) are fired here
 * via useEffect after each relevant state change.
 */
export function PagerProvider({ children }: PagerProviderProps): React.JSX.Element {
  const [state, dispatch] = useReducer(pagerReducer, initialState);

  // Track the previous message count so we know when a new message arrives
  const prevMessageCount = useRef(state.messages.length);

  // Play chirp when a new message is delivered
  useEffect(() => {
    const current = state.messages.length;
    const prev = prevMessageCount.current;
    if (current > prev) {
      const newest = state.messages[current - 1];
      if (newest !== undefined && !state.muted) {
        const tier: SeverityTier = newest.brief.severity;
        playChirp(tier);
      }
    }
    prevMessageCount.current = current;
  }, [state.messages, state.muted]);

  // Track whether rfOnline was previously false to detect restore events
  const prevRfOnline = useRef(state.rfOnline);

  // When RF restores (false → true), drain the queue and deliver frames
  useEffect(() => {
    const wasOffline = !prevRfOnline.current;
    const nowOnline = state.rfOnline;
    prevRfOnline.current = nowOnline;

    if (wasOffline && nowOnline) {
      const drained = queue.drain(deliveredIds);
      for (const frame of drained) {
        // Frames drained from the queue already went through triage when
        // they were originally enqueued. At the store level we don't
        // re-triage; callers that enqueue also pass triage results via
        // DELIVER_MESSAGE. For drained frames without attached triage
        // metadata we re-decode from the frame message field.
        // This path is used when draining frames enqueued via
        // the lower-level enqueueFrame helper exported below.
        dispatch(drainedFramePayload(frame));
      }
    }
  }, [state.rfOnline]);

  const value: PagerContextValue = { state, dispatch };

  return (
    <PagerContext.Provider value={value}>{children}</PagerContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/** Consume the pager store. Must be called inside PagerProvider. */
export function usePager(): PagerContextValue {
  const ctx = useContext(PagerContext);
  if (ctx === null) {
    throw new Error('usePager must be used inside PagerProvider');
  }
  return ctx;
}
