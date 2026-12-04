/**
 * POCSAG protocol constants — pure leaf module.
 *
 * This file imports NOTHING from within src/protocol. It exists so that
 * decode.ts, encode.ts, and pocsag.ts can all import constants without
 * creating a circular dependency.
 */

// ---------------------------------------------------------------------------
// Transmission constants
// ---------------------------------------------------------------------------

/** Length in bits of the 1010... transmission preamble. */
export const PREAMBLE_BITS = 576 as const;

/** The alternating 1/0 pattern repeated to fill the preamble. */
export const PREAMBLE_PATTERN = 0b10101010 as const;

/** POCSAG frame-synchronization codeword. */
export const SYNC_CODEWORD = 0x7cd215d8 as const;

// ---------------------------------------------------------------------------
// BCH / codeword geometry
// ---------------------------------------------------------------------------

/** BCH(31,21) generator polynomial. */
export const BCH_GENERATOR = 0x769 as const;

/** Bit widths of the codeword fields. */
export const DATA_BITS = 20 as const;
export const CHECK_BITS = 10 as const;
export const INFO_BITS = 21 as const; // flag (1) + data (20)
export const CODEWORD_BITS = 32 as const;

/** Mask for the 20 data bits. */
export const DATA_MASK = 0xfffff as const;
