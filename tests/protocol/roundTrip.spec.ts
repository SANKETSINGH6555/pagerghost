/**
 * Property 1: Encoding round trip
 *
 * For any printable-ASCII, non-blank message and any valid 21-bit pager
 * address, decoding the frame produced by encodeMessage() yields the
 * original message string with no corruption and no bit repairs, and the
 * low 20 bits of the address are recovered from the address codeword.
 *
 * **Validates: Requirements 1.1, 1.2, 1.3**
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { encodeMessage, decodeFrame } from '../../src/protocol/pocsag';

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
    fc.assert(
      fc.property(messageArb, addressArb, (message, address) => {
        const frame = encodeMessage(message, address);
        const decoded = decodeFrame(frame.codewords, frame.messageId);

        // The decoded message matches the original exactly.
        expect(decoded.message).toBe(message);

        // No corruption, no repairs on a clean channel.
        expect(decoded.corrupted).toBe(false);
        expect(decoded.repairedBitIndex).toBeNull();

        // The address codeword carries the low 20 bits of the address
        // (documented simulation simplification in encode.ts).
        expect(decoded.address).toBe(frame.address & 0xfffff);

        // Message ID is threaded through without mutation.
        expect(decoded.messageId).toBe(frame.messageId);
      }),
      { numRuns: 200 },
    );
  });

  it('encodeMessage rejects empty and whitespace-only messages', () => {
    expect(() => encodeMessage('', 1234)).toThrow('EMPTY MESSAGE');
    expect(() => encodeMessage('   ', 1234)).toThrow('EMPTY MESSAGE');
  });

  it('two encodes of the same message produce distinct message IDs', () => {
    const a = encodeMessage('STAT BED 4', 1234);
    const b = encodeMessage('STAT BED 4', 1234);
    expect(a.messageId).not.toBe(b.messageId);
  });
});
