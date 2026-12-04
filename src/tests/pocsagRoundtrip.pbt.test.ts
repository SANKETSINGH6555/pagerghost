/**
 * Feature: pocsag-pager-resurrection, Property 1: Encoding round trip
 *
 * Property text: For any ASCII message (printable characters 0x20..0x7e,
 * non-blank) and any valid 21-bit pager address, decoding the frame
 * produced by encodeMessage(message, address) yields the original
 * message, with no corruption, no bit repairs, and the low 20 address
 * bits recovered from the address codeword.
 *
 * Validating: Requirements 1.1 (decode(encode(m)) === m), 1.2
 * (corrupted === false, repairedBitIndex === null on a clean channel),
 * and 1.3 (address codeword carries the low 20 address bits).
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { encodeMessage, decodeFrame } from '../protocol/pocsag';

/** Printable-ASCII, non-blank message generator (1..80 chars). */
const messageArb = fc
  .string({ minLength: 1, maxLength: 80 })
  .filter(
    (s) =>
      s.trim().length > 0 &&
      [...s].every((c) => c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) <= 0x7e),
  );

/** Valid 21-bit pager address generator. */
const addressArb = fc.integer({ min: 0, max: 0x1fffff });

describe('Property 1: Encoding round trip', () => {
  it('decode(encode(m, a)) recovers the message cleanly', () => {
    const prop = fc.property(messageArb, addressArb, (msg, address) => {
      const frame = encodeMessage(msg, address);
      const decoded = decodeFrame(frame.codewords, frame.messageId);

      expect(decoded.message).toBe(msg);
      expect(decoded.corrupted).toBe(false);
      expect(decoded.repairedBitIndex).toBeNull();
      // The address codeword carries the low 20 bits of the 21-bit
      // address (documented simulation simplification in encode.ts).
      expect(decoded.address).toBe(frame.address & 0xfffff);
      expect(decoded.messageId).toBe(frame.messageId);
    });

    fc.assert(prop, { numRuns: 100 });
  });
});
