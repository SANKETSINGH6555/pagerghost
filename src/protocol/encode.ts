/**
 * Message encoding: turns a text message + pager address into a full
 * POCSAG transmission frame (preamble, sync, address, message codewords,
 * trailing idle).
 *
 * Pure bit math only — no I/O, no React. The single documented piece of
 * mutable module state is the Message-ID counter, which feeds ID
 * metadata only, never the codeword math.
 */

import { packMessageChunks } from './packing';
import { assembleCodeword } from './pocsag';
import { DATA_MASK, SYNC_CODEWORD } from './constants';
import type { EncodedFrame } from './pocsag';

/** Preamble word count: 18 words x 32 bits = the 576-bit preamble. */
const PREAMBLE_WORDS = 18 as const;

/** Repeated 1010... preamble word (32 bits). */
const PREAMBLE_WORD = 0xaaaaaaaa as const;

/** Mask for the 21-bit pager address. */
const ADDRESS_MASK_21 = 0x1fffff as const;

/**
 * Idle-codeword data (flag 0). One idle codeword is emitted after the
 * last message codeword: a flag-0 word terminates the message body and
 * pads the frame, mirroring real POCSAG batch tails.
 */
const IDLE_DATA = 0x1a as const;

/**
 * Monotonic counter for Message IDs. This is the ONE piece of mutable
 * module state permitted in the protocol layer (documented exception):
 * it only feeds the `msg-<counter>-<hex>` ID metadata, never the
 * codeword math, so encoding itself stays deterministic.
 */
let messageCounter = 0;

/** Random 6-hex-digit suffix for Message IDs (ID metadata, not content). */
function generateMessageId(): string {
  messageCounter += 1;
  const hex = Math.random().toString(16).slice(2, 8).padEnd(6, '0');
  return `msg-${messageCounter}-${hex}`;
}

/**
 * Encode a text message to a full transmission frame.
 *
 * Address handling (documented simulation simplification): POCSAG gives
 * every pager a 21-bit address whose bits are spread across two frame
 * phases; this simulation instead emits a SINGLE address codeword
 * (flag 0) carrying the low 20 address bits in the data field, and
 * stores the address masked to 21 bits on the frame.
 *
 * Rejection mechanism (stated choice): empty or whitespace-only input
 * throws `Error('EMPTY MESSAGE')`. Rejection is a cold path (input
 * validation at the UI boundary); a Result union would force every
 * caller to unwrap on the hot path. The UI layer catches this and
 * renders the pager-style "NO MSG" state.
 *
 * Non-ASCII / non-printable characters are masked to their low 7 bits
 * (`& 0x7F`) by the packer, deterministically.
 */
export function encodeMessage(message: string, address: number): EncodedFrame {
  if (message.trim().length === 0) {
    throw new Error('EMPTY MESSAGE');
  }
  const maskedAddress = address & ADDRESS_MASK_21;
  const chunks = packMessageChunks(message);

  const codewords: number[] = [];
  for (let i = 0; i < PREAMBLE_WORDS; i += 1) {
    codewords.push(PREAMBLE_WORD);
  }
  codewords.push(SYNC_CODEWORD);
  // Low 20 bits of the 21-bit address go in the data field (see doc above).
  codewords.push(assembleCodeword(0, maskedAddress & DATA_MASK));
  for (const chunk of chunks) {
    codewords.push(assembleCodeword(1, chunk));
  }
  codewords.push(assembleCodeword(0, IDLE_DATA));

  return {
    codewords,
    messageId: generateMessageId(),
    address: maskedAddress,
    message,
  };
}
