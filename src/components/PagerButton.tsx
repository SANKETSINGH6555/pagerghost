/**
 * PagerButton — reusable tactile hardware button.
 *
 * Renders a single rubberized pager button with:
 *   - Pressed / released visual states via CSS (translateY + box-shadow),
 *     driven by pointer and keyboard events — no JavaScript animation.
 *   - Keyboard operability: Enter and Space both trigger the action.
 *   - Visible focus state using the LCD green (#9BBC0F outline).
 *   - Optional "active" indicator (e.g. MUTE button when muted).
 *   - Optional disabled state (opacity 0.4, no interaction).
 *   - Brief click feedback via a micro-noise generated with Web Audio
 *     (a 2 ms gain-node click through the same AudioContext as piezoSynth).
 *   - Dot-matrix uppercase label.
 *
 * The component is intentionally store-agnostic: callers supply `onClick`
 * and read whatever store state they need externally. This keeps the
 * component reusable and easily testable.
 */

import React, { useCallback, useRef, useState } from 'react';
import './pager.css';

// ---------------------------------------------------------------------------
// Click-tick — a 2 ms noise burst for tactile feedback
// ---------------------------------------------------------------------------

/**
 * Plays an extremely short (2 ms) white-noise burst through the Web Audio
 * API to simulate the tactile click of a rubber button.
 *
 * Uses the same lazy-cached AudioContext strategy as piezoSynth. If the
 * context is suspended (autoplay policy) or playback fails for any reason
 * the click is silently skipped — it is cosmetic, not functional.
 */
let cachedClickCtx: AudioContext | null = null;

function getClickContext(): AudioContext {
  if (cachedClickCtx === null) {
    cachedClickCtx = new AudioContext();
  }
  return cachedClickCtx;
}

function playClickTick(): void {
  try {
    const ctx = getClickContext();

    const doClick = (): void => {
      const now = ctx.currentTime;
      const duration = 0.002; // 2 ms burst

      // 1-frame noise buffer at the native sample rate
      const bufferLength = Math.max(1, Math.round(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, bufferLength, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferLength; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.3;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.3, now);
      gain.gain.linearRampToValueAtTime(0, now + duration);

      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(now);
    };

    if (ctx.state === 'suspended') {
      ctx.resume().then(doClick).catch(() => {
        // Autoplay denied — skip click silently.
      });
    } else {
      doClick();
    }
  } catch {
    // Any Web Audio error (e.g. in test environments) — skip silently.
  }
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

/** Visual style variant for the button surface. */
export type PagerButtonVariant = 'default' | 'danger' | 'mute';

export interface PagerButtonProps {
  /** Uppercase label shown on the button face. */
  readonly label: string;
  /** Called when the button is activated (click, Enter, or Space). */
  readonly onClick: () => void;
  /**
   * When true the button is inert: no click, no focus, opacity 0.4.
   * Defaults to false.
   */
  readonly disabled?: boolean;
  /**
   * When true the button shows an "active" indicator (lit status dot).
   * Used for MUTE when muted, etc. Defaults to false.
   */
  readonly active?: boolean;
  /**
   * Style variant affecting the button surface colour.
   *   "default"  — dark slate (most buttons)
   *   "danger"   — dark red tint (ESCALATE)
   *   "mute"     — same as default but with an active-state indicator
   * Defaults to "default".
   */
  readonly variant?: PagerButtonVariant;
  /** Optional accessible label; defaults to the label text. */
  readonly ariaLabel?: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * Tactile pager button. Pressed/released states are CSS-only (translateY +
 * box-shadow transition), triggered by pointer and keyboard events.
 *
 * The `active` prop lights a small status dot above the label — used for
 * MUTE when audio is suppressed so the operator knows at a glance.
 */
export function PagerButton({
  label,
  onClick,
  disabled = false,
  active = false,
  variant = 'default',
  ariaLabel,
}: PagerButtonProps): React.JSX.Element {
  const [pressed, setPressed] = useState(false);
  const suppressNextClick = useRef(false);

  // ── Pressed-state helpers ─────────────────────────────────────────────

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>): void => {
      if (disabled) return;
      // Capture so we receive pointerup even if pointer leaves the button
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setPressed(true);
    },
    [disabled],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>): void => {
      if (!pressed) return;
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      setPressed(false);
    },
    [pressed],
  );

  const handlePointerCancel = useCallback((): void => {
    setPressed(false);
    suppressNextClick.current = true;
  }, []);

  // ── Click ─────────────────────────────────────────────────────────────

  const handleClick = useCallback((): void => {
    if (disabled) return;
    if (suppressNextClick.current) {
      suppressNextClick.current = false;
      return;
    }
    playClickTick();
    onClick();
  }, [disabled, onClick]);

  // ── Keyboard: Enter / Space trigger press animation + click ───────────

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>): void => {
      if (disabled) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); // prevent scroll on Space
        setPressed(true);
      }
    },
    [disabled],
  );

  const handleKeyUp = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>): void => {
      if (disabled) return;
      if (e.key === 'Enter' || e.key === ' ') {
        setPressed(false);
        playClickTick();
        onClick();
      }
    },
    [disabled, onClick],
  );

  // ── Class assembly ────────────────────────────────────────────────────

  const classes = [
    'pager-btn',
    `pager-btn--${variant}`,
    pressed ? 'pager-btn--pressed' : 'pager-btn--released',
    active ? 'pager-btn--active' : '',
    disabled ? 'pager-btn--disabled' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={classes}
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      disabled={disabled}
      aria-label={ariaLabel ?? label}
      aria-pressed={active}
    >
      {/* Active-state indicator dot (shown when active=true, e.g. MUTE) */}
      {active && (
        <span className="pager-btn__indicator" aria-hidden="true" />
      )}

      <span className="pager-btn__label">{label}</span>
    </button>
  );
}

export default PagerButton;
