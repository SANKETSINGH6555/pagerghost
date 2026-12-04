/**
 * Feature: pocsag-pager-resurrection, Property 2: Single-bit self-healing
 *
 * For any valid encoded codeword and any single bit index 0..31, flipping
 * that bit and calling `repairCodeword()` (or decoding) recovers the
 * original codeword exactly, reported with `repairedBitIndex` equal to the
 * flipped index.
 *
 * Validated: Requirements 2.1, 11.3
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  checkCodeword,
  codewordFlag,
  decodeFrame,
  encodeMessage,
  repairCodeword,
} from '../protocol/pocsag';

/** Index of the first message codeword in a full encoded frame:
 * 18 preamble words + 1 sync + 1 address. */
const FIRST_MESSAGE_WORD = 20;

/** Arbitrary printable-ASCII message, 1..40 chars, charCodes 0x20..0x7e.
 * All-whitespace messages are excluded: encodeMessage rejects them. */
const printableMessageArb = fc
  .array(fc.integer({ min: 0x20, max: 0x7e }), { minLength: 1, maxLength: 40 })
  .map((codes) => codes.map((c) => String.fromCharCode(c)).join(''))
  .filter((m) => m.trim().length > 0);

/** Arbitrary 21-bit pager address. */
const addressArb = fc.integer({ min: 0, max: 0x1fffff });

/** Arbitrary single bit index within a 32-bit codeword. */
const bitIndexArb = fc.integer({ min: 0, max: 31 });

describe('Property 2: Single-bit self-healing', () => {
  it('any single flipped bit in a message codeword is repaired exactly', () => {
    const prop = fc.property(
      printableMessageArb,
      addressArb,
      bitIndexArb,
      (message, address, bit) => {
        const frame = encodeMessage(message, address);

        // Pick a message (flag-1) codeword: the first one after the
        // address word. The decoder checks and repairs each word before
        // reading its flag, so a flipped bit 31 on this word is healed
        // rather than mistaken for the idle terminator.
        const wordIndex = FIRST_MESSAGE_WORD;
        const originalWord = frame.codewords[wordIndex];
        expect(codewordFlag(originalWord)).toBe(1);

        const corruptedWord = (originalWord ^ (1 << bit)) >>> 0;

        // Repair recovers the original codeword exactly...
        expect(repairCodeword(corruptedWord)).toBe(originalWord);

        // ...with the flipped bit reported and no corruption verdict.
        const check = checkCodeword(corruptedWord);
        expect(check.repairedBitIndex).toBe(bit);
        expect(check.corrupted).toBe(false);

        // Decoding the full frame with that one word corrupted recovers
        // the original message, uncorrupted, with the same repair report.
        const corruptedFrame = frame.codewords.slice();
        corruptedFrame[wordIndex] = corruptedWord;
        const decoded = decodeFrame(corruptedFrame, frame.messageId);
        expect(decoded.message).toBe(message);
        expect(decoded.corrupted).toBe(false);
        expect(decoded.repairedBitIndex).toBe(bit);
      },
    );

    fc.assert(prop, { numRuns: 100 });
  });
});
