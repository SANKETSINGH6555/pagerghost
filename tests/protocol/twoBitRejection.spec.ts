/**
 * Property 3: Two-bit corruption rejection
 *
 * For any valid encoded codeword and any two distinct bit indices 0..31,
 * flipping both bits causes checkCodeword() to report corrupted: true with
 * no repair attempted. Decoding the full frame with one doubly-corrupted
 * message codeword also sets decoded.corrupted to true.
 *
 * **Validates: Requirements 2.2, 11.4**
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  assembleCodeword,
  checkCodeword,
  codewordFlag,
  decodeFrame,
  encodeMessage,
} from '../../src/protocol/pocsag';

/** Index of the first message codeword in a full encoded frame. */
const FIRST_MESSAGE_WORD = 20;

/** Printable-ASCII, non-blank message generator (1..40 chars). */
const messageArb = fc
  .array(fc.integer({ min: 0x20, max: 0x7e }), { minLength: 1, maxLength: 40 })
  .map((codes) => codes.map((c) => String.fromCharCode(c)).join(''))
  .filter((m) => m.trim().length > 0);

/** Valid 21-bit pager address generator. */
const addressArb = fc.integer({ min: 0, max: 0x1fffff });

/** Two distinct bit indices within a 32-bit codeword. */
const twoBitsArb = fc.uniqueArray(fc.integer({ min: 0, max: 31 }), {
  minLength: 2,
  maxLength: 2,
});

describe('Property 3: Two-bit corruption rejection', () => {
  it('any two distinct flipped bits in a message codeword are detected and rejected', () => {
    fc.assert(
      fc.property(messageArb, addressArb, twoBitsArb, (message, address, [bitA, bitB]) => {
        const frame = encodeMessage(message, address);

        // Find the first message (flag-1) codeword.
        let wordIndex = FIRST_MESSAGE_WORD;
        while (
          wordIndex < frame.codewords.length &&
          codewordFlag(frame.codewords[wordIndex]) !== 1
        ) {
          wordIndex += 1;
        }
        expect(wordIndex).toBeLessThan(frame.codewords.length);

        const original = frame.codewords[wordIndex];
        const damaged = (original ^ (1 << bitA) ^ (1 << bitB)) >>> 0;

        // The two flips must actually change the word.
        expect(damaged).not.toBe(original);

        // Codeword-level: corrupted, nothing repaired.
        const check = checkCodeword(damaged);
        expect(check.corrupted).toBe(true);
        expect(check.repairedBitIndex).toBeNull();

        // Frame-level: the doubly-corrupted word poisons the frame result.
        const words = [...frame.codewords];
        words[wordIndex] = damaged;
        const decoded = decodeFrame(words, frame.messageId);
        expect(decoded.corrupted).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it('a selection of fixed two-bit pairs on a fixed codeword are all rejected', () => {
    const word = assembleCodeword(1, 0x5a5a5);
    const pairs: [number, number][] = [
      [1, 2],
      [0, 5],
      [3, 31],
      [10, 20],
      [0, 31],
      [15, 16],
    ];
    for (const [a, b] of pairs) {
      const damaged = (word ^ (1 << a) ^ (1 << b)) >>> 0;
      const check = checkCodeword(damaged);
      expect(check.corrupted).toBe(true);
      expect(check.repairedBitIndex).toBeNull();
    }
  });
});
