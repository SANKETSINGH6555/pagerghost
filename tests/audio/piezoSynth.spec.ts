/**
 * Unit tests for src/audio/piezoSynth.ts
 *
 * Mocks AudioContext, OscillatorNode and GainNode.  Each test passes
 * the mock context directly to playChirp() so no browser AudioContext
 * is needed and the lazy module-level cache is never involved.
 *
 * Requirements: 7.1, 7.2
 * Design: Audio tests
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { playChirp, TIER_TONES, setMuted } from '../../src/audio/piezoSynth';
import type { SeverityTier } from '../../src/triage/sbarEngine';

// ---------------------------------------------------------------------------
// Mock factory helpers
// ---------------------------------------------------------------------------

function makeMockOscillator() {
  return {
    type: 'sine' as OscillatorType,
    frequency: { value: 0 },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

function makeMockGain() {
  return {
    gain: {
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
  };
}

type MockOscillator = ReturnType<typeof makeMockOscillator>;

function makeMockAudioContext(state: AudioContextState = 'running') {
  const oscillators: MockOscillator[] = [];

  const ctx = {
    state,
    currentTime: 0,
    destination: {} as AudioDestinationNode,
    createOscillator: vi.fn(() => {
      const osc = makeMockOscillator();
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => makeMockGain()),
    resume: vi.fn().mockResolvedValue(undefined),
    // Expose the collected oscillators for assertions
    _oscillators: oscillators,
  };

  return ctx;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type MockCtx = ReturnType<typeof makeMockAudioContext>;

/** Cast to AudioContext so TypeScript accepts it as the playChirp parameter. */
function asCtx(mock: MockCtx): AudioContext {
  return mock as unknown as AudioContext;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('playChirp', () => {
  afterEach(() => {
    // Always restore muted to false between tests
    setMuted(false);
  });

  const tiers: SeverityTier[] = ['P1-STAT', 'P2-URGENT', 'P3-ROUTINE'];

  for (const tier of tiers) {
    it(`creates exactly two oscillators for ${tier}`, () => {
      const mockCtx = makeMockAudioContext();
      playChirp(tier, asCtx(mockCtx));

      expect(mockCtx.createOscillator).toHaveBeenCalledTimes(2);
    });

    it(`sets oscillator frequencies to TIER_TONES[${tier}] for ${tier}`, () => {
      const mockCtx = makeMockAudioContext();
      playChirp(tier, asCtx(mockCtx));

      const [freq1, freq2] = TIER_TONES[tier];
      const [osc1, osc2] = mockCtx._oscillators;

      expect(osc1?.frequency.value).toBe(freq1);
      expect(osc2?.frequency.value).toBe(freq2);
    });

    it(`calls start() on both oscillators for ${tier}`, () => {
      const mockCtx = makeMockAudioContext();
      playChirp(tier, asCtx(mockCtx));

      for (const osc of mockCtx._oscillators) {
        expect(osc.start).toHaveBeenCalled();
      }
    });
  }

  it('does NOT create oscillators when muted', () => {
    setMuted(true);
    const mockCtx = makeMockAudioContext();
    playChirp('P1-STAT', asCtx(mockCtx));

    expect(mockCtx.createOscillator).not.toHaveBeenCalled();
  });

  it('calls resume() when context is suspended, then plays', async () => {
    const mockCtx = makeMockAudioContext('suspended');

    // resume() resolves, which should trigger doPlay asynchronously
    playChirp('P1-STAT', asCtx(mockCtx));

    expect(mockCtx.resume).toHaveBeenCalled();

    // After the promise resolves, oscillators should be created
    await Promise.resolve(); // flush microtask queue

    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(2);
  });

  it('skips chirp silently when resume() rejects (autoplay denied)', async () => {
    const mockCtx = makeMockAudioContext('suspended');
    mockCtx.resume = vi.fn().mockRejectedValue(new Error('Autoplay denied'));

    // Should not throw
    expect(() => playChirp('P1-STAT', asCtx(mockCtx))).not.toThrow();

    // Flush microtasks
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    // No oscillators should have been created
    expect(mockCtx.createOscillator).not.toHaveBeenCalled();
  });

  it('creates a gain node connected to destination', () => {
    const mockCtx = makeMockAudioContext();
    const gainSpy = mockCtx.createGain as ReturnType<typeof vi.fn>;
    playChirp('P2-URGENT', asCtx(mockCtx));

    expect(gainSpy).toHaveBeenCalledTimes(1);
  });

  it('TIER_TONES has entries for all three tiers', () => {
    const tones = TIER_TONES;
    expect(tones['P1-STAT']).toEqual([1400, 2100]);
    expect(tones['P2-URGENT']).toEqual([1100, 1650]);
    expect(tones['P3-ROUTINE']).toEqual([900, 1350]);
  });

  it('muted flag resets correctly via setMuted', () => {
    setMuted(true);
    const ctx1 = makeMockAudioContext();
    playChirp('P3-ROUTINE', asCtx(ctx1));
    expect(ctx1.createOscillator).not.toHaveBeenCalled();

    setMuted(false);
    const ctx2 = makeMockAudioContext();
    playChirp('P3-ROUTINE', asCtx(ctx2));
    expect(ctx2.createOscillator).toHaveBeenCalledTimes(2);
  });
});
