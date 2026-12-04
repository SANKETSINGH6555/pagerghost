/**
 * Property 2: Single-bit self-healing
 *
 * For any valid encoded codeword and any single bit index 0..31, flipping
 * that bit and calling repairCodeword() recovers the original codeword
 * exactly. The checkCodeword() verdict reports the repaired bit index and
 * no corruption. Decoding the full frame with one damaged message codeword
 * also recovers the original message.
 *
 * **Validates: Requirements 2.1, 11.3**
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  assembleCodeword,
  checkCodeword,
  codewordFlag,
  decodeFrame,
  encodeMessage,
  repairCodeword,
} from '../../src/protocol/pocsag';

/** Index of the first message codeword in a full encoded frame:
 * 18 preamble words + 1 sync + 1 address. */
const FIRST_MESSAGE_WORD = 20;

/** Printable-ASCII, non-blank message generator (1..40 chars). */
const messageArb = fc
  .array(fc.integer({ min: 0x20, max: 0x7e }), { minLength: 1, maxLength: 40 })
  .map((codes) => codes.map((c) => String.fromCharCode(c)).join(''))
  .filter((m) => m.trim().length > 0);

/** Valid 21-bit pager address generator. */
const addressArb = fc.integer({ min: 0, max: 0x1fffff });

/** Single bit index within a 32-bit codeword. */
const bitIndexArb = fc.integer({ min: 0, max: 31 });

describe('Property 2: Single-bit self-healing', () => {
  it('repairCodeword repairs any single flipped bit in a message codeword', () => {
    fc.assert(
      fc.property(messageArb, addressArb, bitIndexArb, (message, address, bit) => {
        const frame = encodeMessage(message, address);
        const original = frame.codewords[FIRST_MESSAGE_WORD];

        // The first word after preamble+sync+address is always a message word.
        expect(codewordFlag(original)).toBe(1);

        const corrupted = (original ^ (1 << bit)) >>> 0;

        // repairCodeword must return the original word exactly.
        expect(repairCodeword(corrupted)).toBe(original);

        // checkCodeword reports the flipped bit position, not corruption.
        const check = checkCodeword(corrupted);
        expect(check.repairedBitIndex).toBe(bit);
        expect(check.corrupted).toBe(false);
        expect(check.codeword).toBe(original);
      }),
      { numRuns: 200 },
    );
  });

  it('decodeFrame recovers the message when one message codeword has a single flipped bit', () => {
    fc.assert(
      fc.property(messageArb, addressArb, bitIndexArb, (message, address, bit) => {
        const frame = encodeMessage(message, address);
        const words = [...frame.codewords];
        words[FIRST_MESSAGE_WORD] = (words[FIRST_MESSAGE_WORD] ^ (1 << bit)) >>> 0;

        const decoded = decodeFrame(words, frame.messageId);
        expect(decoded.message).toBe(message);
        expect(decoded.corrupted).toBe(false);
        expect(decoded.repairedBitIndex).toBe(bit);
      }),
      { numRuns: 200 },
    );
  });

  it('every bit position 0..31 in a fixed codeword is repaired correctly', () => {
    const word = assembleCodeword(1, 0x0abcd);
    for (let bit = 0; bit <= 31; bit += 1) {
      const damaged = (word ^ (1 << bit)) >>> 0;
      const check = checkCodeword(damaged);
      expect(check.corrupted).toBe(false);
      expect(check.repairedBitIndex).toBe(bit);
      expect(repairCodeword(damaged)).toBe(word);
    }
  });
});
