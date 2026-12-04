/**
 * POCSAG codeword encoding — pure functions only.
 *
 * Codeword layout (32 bits, MSB first):
 *   bit 31      : message flag (1 = message, 0 = address/idle)
 *   bits 30..11 : 20 data bits
 *   bits 10..1  : 10 BCH(31,21) check bits (remainder of the 21-bit
 *                 info value divided by the generator 0x769)
 *   bit 0       : even parity over the full 31 preceding bits
 *
 * 7-bit packing, message encoding, frame decoding and repair live in the
 * sibling modules constants.ts / packing.ts / encode.ts / decode.ts,
 * re-exported below. Shared constants live in constants.ts (a pure
 * leaf module) so no import cycle can hit a TDZ at module scope.
 */

// ---------------------------------------------------------------------------
// Constants (re-exported from the leaf module for the public surface)
// ---------------------------------------------------------------------------

export {
  PREAMBLE_BITS,
  PREAMBLE_PATTERN,
  SYNC_CODEWORD,
  BCH_GENERATOR,
  DATA_BITS,
  CHECK_BITS,
  INFO_BITS,
  CODEWORD_BITS,
  DATA_MASK,
} from './constants';

import {
  BCH_GENERATOR,
  CHECK_BITS,
  DATA_BITS,
  DATA_MASK,
  INFO_BITS,
} from './constants';

// ---------------------------------------------------------------------------
// Shared interfaces (see design.md — Protocol Codec data models)
// ---------------------------------------------------------------------------

export interface EncodedFrame {
  codewords: number[]; // 576-bit preamble + sync + codewords, as 32-bit words
  messageId: string;
  address: number;
  message: string;
}

export interface DecodedFrame {
  message: string;
  messageId: string;
  corrupted: boolean;
  repairedBitIndex: number | null;
  /** Low 20 address bits, extracted from the address codeword. */
  address: number;
}

// ---------------------------------------------------------------------------
// Bit helpers
// ---------------------------------------------------------------------------

/** Population count (number of set bits) of a 32-bit value. */
export function popcount32(value: number): number {
  let v = value >>> 0;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  v = (v + (v >>> 4)) & 0x0f0f0f0f;
  v = v + (v >>> 8);
  v = v + (v >>> 16);
  return v & 0x3f;
}

/**
 * Even-parity bit: returns the bit value (0 or 1) to append so that the
 * total population count of the resulting 32-bit word is even.
 *
 * `codeword31` is the 31-bit word before the parity bit is attached.
 */
export function evenParity(codeword31: number): number {
  return popcount32(codeword31) & 1;
}

// ---------------------------------------------------------------------------
// BCH(31,21) check bits
// ---------------------------------------------------------------------------

/**
 * Polynomial long division over GF(2): remainder of `dividend` divided by
 * the BCH generator. `dividend` must be a non-negative integer in the
 * 32-bit safe range.
 */
function gf2Remainder(dividend: number): number {
  const generator = BCH_GENERATOR; // degree 10 (11-bit value)
  const generatorDegree = 10;
  let remainder = dividend >>> 0;
  // Clear every bit at or above the generator's degree.
  for (let bit = 31; bit >= generatorDegree; bit -= 1) {
    if ((remainder >>> bit) & 1) {
      remainder ^= generator << (bit - generatorDegree);
    }
  }
  return remainder; // < 2^10, fits the 10 check bits
}

/**
 * BCH(31,21) check bits for a message codeword carrying `data20`.
 *
 * The 21-bit info value is the message flag (1, MSB) followed by the 20
 * data bits; the check bits are the remainder of that value divided by
 * the generator 0x769, occupying bits 10..1 of the final codeword.
 */
export function computeBchCheckBits(data20: number): number {
  const data = data20 & DATA_MASK;
  const info21 = (1 << DATA_BITS) | data; // flag = 1 (message codeword)
  return gf2Remainder(info21 << CHECK_BITS);
}

// ---------------------------------------------------------------------------
// Codeword assembly
// ---------------------------------------------------------------------------

/**
 * Assemble a 32-bit POCSAG codeword.
 *
 * @param flag    bit 31 — 1 for a message codeword, 0 for address/idle
 * @param data20  the 20 data bits (bits 30..11)
 * @returns the complete 32-bit codeword, unsigned
 */
export function assembleCodeword(flag: 0 | 1, data20: number): number {
  const data = data20 & DATA_MASK;
  const info21 = ((flag << DATA_BITS) | data) & ((1 << INFO_BITS) - 1);
  const check = gf2Remainder(info21 << CHECK_BITS);
  // info21 occupies bits 31..11 (flag lands on bit 31), check occupies
  // bits 10..1, leaving bit 0 for parity.
  const codeword31 = (info21 << 11) | (check << 1);
  const parity = evenParity(codeword31);
  return (codeword31 | parity) >>> 0;
}

// ---------------------------------------------------------------------------
// Codeword field extraction
// ---------------------------------------------------------------------------

/** Extract the message flag (bit 31). */
export function codewordFlag(codeword: number): 0 | 1 {
  return ((codeword >>> 31) & 1) as 0 | 1;
}

/** Extract the 20 data bits (bits 30..11). */
export function codewordData(codeword: number): number {
  return (codeword >>> 11) & DATA_MASK;
}

/** Extract the 10 BCH check bits (bits 10..1). */
export function codewordCheckBits(codeword: number): number {
  return (codeword >>> 1) & 0x3ff;
}

/**
 * BCH syndrome of a received codeword: the remainder of the 31 bits
 * covered by BCH(31,21) (bits 31..1) divided by the generator.
 * Zero means the codeword passes the BCH check. (Used in task 2.3.)
 */
export function codewordSyndrome(codeword: number): number {
  return gf2Remainder(codeword >>> 1);
}

// ---------------------------------------------------------------------------
// Higher-level encoding (split into sibling modules to keep this file
// focused on codeword math; both are pure, React-free logic)
// ---------------------------------------------------------------------------

export { packMessageChunks } from './packing';
export { encodeMessage } from './encode';
export {
  checkCodeword,
  decodeFrame,
  getSyndromeTable,
  repairCodeword,
  unpackChunks,
} from './decode';
export type { CodewordCheck } from './decode';
