/**
 * POCSAG frame decoding, single-bit BCH repair, and 7-bit unpacking.
 *
 * Pure functions, no I/O, no React. Nothing here mutates its inputs.
 *
 * Repair strategy (see design.md — BCH repair):
 *
 * BCH(31,21) has minimum distance 5, so every single-bit error in the
 * BCH-covered bits (31..1) produces a DISTINCT nonzero syndrome, and no
 * two-bit error can masquerade as a single-bit one (that would imply a
 * weight-3 codeword, impossible below distance 5). The syndrome of a
 * single-bit error at word position `p` (1..31) is, by linearity of the
 * GF(2) remainder, exactly the syndrome of the word `1 << p` — so the
 * table is built from those pure single-bit words.
 *
 * The parity bit (position 0) is NOT covered by BCH: flipping it leaves
 * the syndrome at zero while breaking even parity. A zero syndrome with
 * broken parity is therefore a lone parity-bit error (any BCH-area
 * error that keeps the syndrome zero needs >= 5 flips) and is repaired
 * by flipping bit 0.
 *
 * The syndrome table is built LAZILY on first use (memoized) — nothing
 * in this module executes protocol logic at module-evaluation time,
 * which keeps the pocsag.ts ⇄ decode.ts import cycle free of TDZ
 * access errors.
 */

import type { DecodedFrame } from './pocsag';
import {
  codewordData,
  codewordFlag,
  codewordSyndrome,
  popcount32,
} from './pocsag';
import { DATA_MASK, SYNC_CODEWORD } from './constants';

/** Repeated 1010... preamble word (must match encode.ts). */
const PREAMBLE_WORD = 0xaaaaaaaa as const;

// ---------------------------------------------------------------------------
// Syndrome -> bit-index table (lazy, memoized)
// ---------------------------------------------------------------------------

/**
 * Maps the BCH syndrome of a single-bit error to the flipped bit's
 * position (1..31) in the 32-bit codeword. Bit 0 (parity) is handled
 * separately: its syndrome is always zero.
 *
 * Built lazily on first access; null until then.
 */
let table: ReadonlyMap<number, number> | null = null;

/**
 * Build (and verify) the syndrome -> bit-position table. Runs at most
 * once per process, on the first call to `getSyndromeTable`.
 */
function buildSyndromeTable(): ReadonlyMap<number, number> {
  const table = new Map<number, number>();
  for (let bit = 1; bit <= 31; bit += 1) {
    const syndrome = codewordSyndrome((1 << bit) >>> 0);
    // g is odd, so g never divides a single power of two: syndrome != 0.
    // Distinctness follows from d_min 5 (see module doc). Both properties
    // are verified here so a bad generator fails loudly.
    if (syndrome === 0) {
      throw new Error(`BCH syndrome table: zero syndrome at bit ${bit}`);
    }
    if (table.has(syndrome)) {
      throw new Error(`BCH syndrome table: duplicate syndrome at bit ${bit}`);
    }
    table.set(syndrome, bit);
  }
  if (table.size !== 31) {
    throw new Error(`BCH syndrome table: expected 31 entries, got ${table.size}`);
  }
  return table;
}

/**
 * The syndrome -> bit-position table, built on first use and cached.
 * Zero protocol logic runs at module-evaluation time (TDZ-safe against
 * the pocsag.ts ⇄ decode.ts import cycle).
 */
export function getSyndromeTable(): ReadonlyMap<number, number> {
  if (table === null) {
    table = buildSyndromeTable();
  }
  return table;
}

// ---------------------------------------------------------------------------
// Codeword status check + repair
// ---------------------------------------------------------------------------

/** Verdict of the clean/repair/corrupt decision on one codeword. */
export interface CodewordCheck {
  /** True when the word arrived flawless (zero syndrome, even parity). */
  clean: boolean;
  /** True when the word is unrecoverable (multi-bit corruption). */
  corrupted: boolean;
  /** Position of the single flipped bit that was repaired, if any. */
  repairedBitIndex: number | null;
  /**
   * The effective codeword: the repaired word when a single-bit repair
   * succeeded, otherwise the original word as received.
   */
  codeword: number;
}

/**
 * Classify a received codeword and repair it when exactly one bit is
 * flipped. Decision rules:
 *
 * - zero syndrome + even parity            -> clean, untouched
 * - zero syndrome + odd parity             -> lone parity-bit error, flip 0
 * - nonzero syndrome, in table, parity OK
 *   after the flip                          -> single-bit repair
 * - nonzero syndrome NOT in table, or parity
 *   fails after the repair flip             -> multi-bit corrupted
 */
export function checkCodeword(codeword: number): CodewordCheck {
  const word = codeword >>> 0;
  const parityOk = (popcount32(word) & 1) === 0;
  const syndrome = codewordSyndrome(word);

  if (syndrome === 0) {
    if (parityOk) {
      return { clean: true, corrupted: false, repairedBitIndex: null, codeword: word };
    }
    // BCH layer clean, parity torn: lone bit-0 error (see module doc).
    return { clean: false, corrupted: false, repairedBitIndex: 0, codeword: (word ^ 1) >>> 0 };
  }

  const bit = getSyndromeTable().get(syndrome);
  if (bit === undefined) {
    return { clean: false, corrupted: true, repairedBitIndex: null, codeword: word };
  }
  const repaired = (word ^ (1 << bit)) >>> 0;
  if ((popcount32(repaired) & 1) === 0) {
    return { clean: false, corrupted: false, repairedBitIndex: bit, codeword: repaired };
  }
  return { clean: false, corrupted: true, repairedBitIndex: null, codeword: word };
}

/**
 * Repair a codeword suffering at most one flipped bit. Returns the
 * repaired word when a single-bit repair succeeds (including the
 * parity-bit-only case); returns the ORIGINAL word when it cannot be
 * repaired (multi-bit corruption) — callers detect that case via
 * `checkCodeword`.
 */
export function repairCodeword(codeword: number): number {
  return checkCodeword(codeword).codeword;
}

// ---------------------------------------------------------------------------
// 7-bit unpacking (inverse of packMessageChunks)
// ---------------------------------------------------------------------------

/**
 * Regroup 20-bit message-codeword payloads into 7-bit characters,
 * MSB-first, and trim the trailing NUL padding produced by the encoder's
 * zero-padded final chunk (padding bits are < 7 wide but can spill into
 * whole zero characters, e.g. a 1-char message pads 13 bits -> one
 * trailing 0x00).
 */
export function unpackChunks(chunks: readonly number[]): string {
  let buffer = 0;
  let bufferBits = 0;
  const codes: number[] = [];
  for (const chunk of chunks) {
    buffer = (buffer << 20) | (chunk & DATA_MASK);
    bufferBits += 20;
    while (bufferBits >= 7) {
      bufferBits -= 7;
      codes.push((buffer >>> bufferBits) & 0x7f);
    }
    buffer &= (1 << bufferBits) - 1;
  }
  while (codes.length > 0 && codes[codes.length - 1] === 0) {
    codes.pop();
  }
  return codes.map((code) => String.fromCharCode(code)).join('');
}

// ---------------------------------------------------------------------------
// Frame decoding
// ---------------------------------------------------------------------------

/**
 * Decode a transmission frame back into a message.
 *
 * The codeword stream carries no Message-ID (it lives on EncodedFrame
 * as metadata), so callers pair the ID via the optional second
 * parameter, which defaults to ''.
 *
 * Corrupted message codewords are discarded (their 20-bit payload is
 * dropped, possibly punching a hole in the reassembled bit stream);
 * the frame still decodes whatever remains. `repairedBitIndex` is the
 * first repaired bit position across the checked codewords, or null.
 */
export function decodeFrame(
  codewords: readonly number[],
  messageId = '',
): DecodedFrame {
  const words = codewords;

  // Skip the 1010... preamble run, then the sync word if present.
  let i = 0;
  while (i < words.length && words[i] === PREAMBLE_WORD) {
    i += 1;
  }
  if (i < words.length && words[i] === SYNC_CODEWORD) {
    i += 1;
  }

  let corrupted = false;
  let repairedBitIndex: number | null = null;
  const note = (check: CodewordCheck): void => {
    if (check.corrupted) {
      corrupted = true;
    }
    if (check.repairedBitIndex !== null && repairedBitIndex === null) {
      repairedBitIndex = check.repairedBitIndex;
    }
  };

  // First word after sync: the address codeword (flag 0, low 20 address
  // bits in the data field — see the encoder's documented simplification).
  let address = 0;
  if (i < words.length) {
    const check = checkCodeword(words[i]);
    note(check);
    address = codewordData(check.codeword);
    i += 1;
  }

  // Message body: flag-1 codewords until the flag-0 idle terminator.
  // Each word is checked/repaired BEFORE its flag is read, so a flipped
  // bit 31 on a message word is healed instead of being mistaken for
  // the terminator.
  const chunks: number[] = [];
  while (i < words.length) {
    const check = checkCodeword(words[i]);
    note(check);
    if (codewordFlag(check.codeword) === 0) {
      // Idle terminator: end of the message body.
      i += 1;
      break;
    }
    if (!check.corrupted) {
      chunks.push(codewordData(check.codeword));
    }
    i += 1;
  }

  return {
    message: unpackChunks(chunks),
    messageId,
    corrupted,
    repairedBitIndex,
    address,
  };
}
