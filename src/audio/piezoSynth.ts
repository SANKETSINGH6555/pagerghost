/**
 * Piezo Synth — dual-tone chirp synthesis via Web Audio API.
 *
 * This is the ONLY module in the project that may touch AudioContext.
 * No React imports. No I/O beyond the Web Audio API.
 */

import type { SeverityTier } from '../triage/sbarEngine';

// ---------------------------------------------------------------------------
// Tone map — [freq1, freq2] per tier
// ---------------------------------------------------------------------------

export const TIER_TONES: Record<SeverityTier, [number, number]> = {
  'P1-STAT': [1400, 2100],
  'P2-URGENT': [1100, 1650],
  'P3-ROUTINE': [900, 1350],
};

// ---------------------------------------------------------------------------
// Module-level mute flag
// ---------------------------------------------------------------------------

export let muted = false;

export function setMuted(value: boolean): void {
  muted = value;
}

// ---------------------------------------------------------------------------
// Lazily cached AudioContext
// ---------------------------------------------------------------------------

let cachedCtx: AudioContext | null = null;

function getOrCreateContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  if (cachedCtx === null) {
    cachedCtx = new AudioContext();
  }
  return cachedCtx;
}

// ---------------------------------------------------------------------------
// Chirp envelope constants
// ---------------------------------------------------------------------------

/** Total chirp duration in seconds (~180 ms). */
const CHIRP_DURATION = 0.18;
const ATTACK_TIME = 0.01;   // 10 ms attack
const DECAY_TIME = 0.17;    // 170 ms decay to silence
const PEAK_GAIN = 0.4;      // keep it polite

// ---------------------------------------------------------------------------
// playChirp
// ---------------------------------------------------------------------------

/**
 * Play a dual-tone piezo chirp for the given severity tier.
 *
 * @param tier - Severity tier determining the frequency pair.
 * @param ctx  - Optional AudioContext to use; falls back to the module-level
 *               cached context (created lazily on first call).
 */
export function playChirp(tier: SeverityTier, ctx?: AudioContext): void {
  if (muted) return;

  const audioCtx = ctx ?? getOrCreateContext();
  if (audioCtx === null) return;

  const doPlay = (): void => {
    const [freq1, freq2] = TIER_TONES[tier];
    const now = audioCtx.currentTime;

    // Shared gain node with attack/decay envelope
    const gainNode = audioCtx.createGain();
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(PEAK_GAIN, now + ATTACK_TIME);
    gainNode.gain.linearRampToValueAtTime(0, now + CHIRP_DURATION);
    gainNode.connect(audioCtx.destination);

    // Oscillator 1
    const osc1 = audioCtx.createOscillator();
    osc1.type = 'square';
    osc1.frequency.value = freq1;
    osc1.connect(gainNode);
    osc1.start(now);
    osc1.stop(now + CHIRP_DURATION + DECAY_TIME);

    // Oscillator 2
    const osc2 = audioCtx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.value = freq2;
    osc2.connect(gainNode);
    osc2.start(now);
    osc2.stop(now + CHIRP_DURATION + DECAY_TIME);
  };

  if (audioCtx.state === 'suspended') {
    // Try to resume; if it fails, skip silently with no unhandled rejection.
    audioCtx.resume().then(doPlay).catch(() => {
      // Autoplay denied — skip this chirp silently.
    });
  } else {
    doPlay();
  }
}
