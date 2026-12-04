/**
 * 7-bit ASCII bit packing for POCSAG message payloads.
 *
 * Pure functions, no I/O, no React. Character codes are masked to their
 * low 7 bits (deterministic collapse of non-ASCII / non-printable input),
 * concatenated MSB-first into a bit stream, and chopped into 20-bit
 * chunks — one per message-codeword data field. The final chunk is
 * zero-padded on the right.
 */

/** Bits per chunk (= data-field width of a message codeword). */
const CHUNK_BITS = 20 as const;

/** Mask for the 20 chunk bits. */
const CHUNK_MASK = 0xfffff as const;

/** ASCII bits per character. */
const CHAR_BITS = 7 as const;

/**
 * Pack `message` into 20-bit chunks.
 *
 * A non-empty message always yields at least one chunk (a single
 * character contributes 7 bits). An empty string yields zero chunks.
 */
export function packMessageChunks(message: string): number[] {
  const chunks: number[] = [];
  let buffer = 0;
  let bufferBits = 0;
  for (let i = 0; i < message.length; i += 1) {
    const code = message.charCodeAt(i) & 0x7f;
    buffer = (buffer << CHAR_BITS) | code;
    bufferBits += CHAR_BITS;
    while (bufferBits >= CHUNK_BITS) {
      bufferBits -= CHUNK_BITS;
      chunks.push((buffer >>> bufferBits) & CHUNK_MASK);
    }
    buffer &= (1 << bufferBits) - 1;
  }
  if (bufferBits > 0) {
    chunks.push((buffer << (CHUNK_BITS - bufferBits)) & CHUNK_MASK);
  }
  return chunks;
}
