/**
 * Feature: pocsag-pager-resurrection, Property 3: Two-bit corruption rejection
 *
 * For any valid encoded codeword and any two distinct bit indices 0..31,
 * flipping both bits causes decoding to report `corrupted: true` with no
 * correction attempted.
 *
 * Why this holds for ALL pairs (verified against `checkCodeword` in
 * src/protocol/decode.ts):
 *  - Both flipped bits in the BCH area (bits 1..31): the syndrome of
 *    e_i ^ e_j equals a single-bit syndrome e_k only if e_i ^ e_j ^ e_k
 *    is a codeword of weight <= 3, impossible below the distance-5
 *    minimum of BCH(31,21); it also cannot be zero (that needs a
 *    weight-2 codeword). So the syndrome is nonzero and missing from the
 *    table -> corrupted, no repair.
 *  - One flipped bit is the parity bit (0), the other a BCH bit: the
 *    syndrome matches the single-bit table entry, but the repair flip
 *    yields the original word ^ 1, whose population count is odd, so
 *    `checkCodeword` rejects it -> corrupted, no repair.
 * Flipping bit 31 (the flag) on a message word is irrelevant to the
 * verdict because the decoder checks/repairs each word BEFORE reading
 * its flag, and the corrupted flag still propagates to the frame result.
 *
 * **Validates: Requirements 2.2, 11.4**
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  checkCodeword,
  codewordFlag,
  decodeFrame,
  encodeMessage,
} from '../protocol/pocsag';

/** 18 preamble words + 1 sync + 1 address precede the message body. */
const FIRST_MESSAGE_WORD = 20;

/** Printable-ASCII message generator (1..40 chars). All-whitespace
 * messages are excluded: encodeMessage rejects them. */
const printableMessage = fc
  .array(fc.integer({ min: 0x20, max: 0x7e }), { minLength: 1, maxLength: 40 })
  .map((codes) => codes.map((c) => String.fromCharCode(c)).join(''))
  .filter((m) => m.trim().length > 0);

/** 21-bit pager address generator. */
const addressArb = fc.integer({ min: 0, max: 0x1fffff });

/** Two distinct bit positions within a 32-bit codeword. */
const twoBitIndices = fc.uniqueArray(fc.integer({ min: 0, max: 31 }), {
  minLength: 2,
  maxLength: 2,
});

describe('Property 3: Two-bit corruption rejection', () => {
  it('any two distinct flipped bits mark the codeword and frame corrupted', () => {
    const prop = fc.property(
      printableMessage,
      addressArb,
      twoBitIndices,
      (message, address, [bitA, bitB]) => {
        const frame = encodeMessage(message, address);

        // Locate the first message (flag-1) codeword after preamble,
        // sync, and the address word.
        let wordIndex = FIRST_MESSAGE_WORD;
        while (
          wordIndex < frame.codewords.length &&
          codewordFlag(frame.codewords[wordIndex]) !== 1
        ) {
          wordIndex += 1;
        }
        expect(wordIndex).toBeLessThan(frame.codewords.length);

        const original = frame.codewords[wordIndex];
        const damaged =
          (original ^ (1 << bitA) ^ (1 << bitB)) >>> 0;
        expect(damaged).not.toBe(original);

        // Codeword-level verdict: rejected, nothing repaired.
        const check = checkCodeword(damaged);
        expect(check.corrupted).toBe(true);
        expect(check.repairedBitIndex).toBeNull();

        // Frame-level verdict: the doubly-corrupted word poisons the
        // decode regardless of which bits were flipped (including the
        // flag bit, checked before the flag is ever read).
        const corruptedWords = [...frame.codewords];
        corruptedWords[wordIndex] = damaged;
        const decoded = decodeFrame(corruptedWords, frame.messageId);
        expect(decoded.corrupted).toBe(true);
      },
    );

    fc.assert(prop, { numRuns: 100 });
  });
});
