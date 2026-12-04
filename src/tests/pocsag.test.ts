import { describe, expect, it } from 'vitest';
import {
  assembleCodeword,
  BCH_GENERATOR,
  codewordCheckBits,
  codewordData,
  codewordFlag,
  codewordSyndrome,
  computeBchCheckBits,
  evenParity,
  popcount32,
} from '../protocol/pocsag';

/** GF(2) polynomial remainder by the BCH generator (reference implementation). */
function gf2Remainder(dividend: number): number {
  let r = dividend >>> 0;
  for (let bit = 31; bit >= 10; bit -= 1) {
    if ((r >>> bit) & 1) r ^= BCH_GENERATOR << (bit - 10);
  }
  return r;
}

describe('codeword sanity', () => {
  it('message codewords (flag 1): BCH syndrome 0, even parity, round-trip fields', () => {
    for (let data = 0; data < 4096; data += 7) {
      const w = assembleCodeword(1, data);
      expect(codewordSyndrome(w)).toBe(0);
      expect(popcount32(w) % 2).toBe(0);
      expect(codewordFlag(w)).toBe(1);
      expect(codewordData(w)).toBe(data);
      expect(codewordCheckBits(w)).toBe(computeBchCheckBits(data));
    }
  });

  it('address/idle codewords (flag 0): BCH syndrome 0, even parity, check bits = remainder of data', () => {
    for (let data = 0; data < 4096; data += 11) {
      const w = assembleCodeword(0, data);
      expect(codewordSyndrome(w)).toBe(0);
      expect(popcount32(w) % 2).toBe(0);
      expect(codewordFlag(w)).toBe(0);
      expect(codewordData(w)).toBe(data);
      // info21 = 0 << 20 | data, so check = gf2Remainder(data << 10)
      expect(codewordCheckBits(w)).toBe(gf2Remainder(data << 10));
    }
  });

  it('bit 0 (parity) never collides with check bits: check bits fit bits 10..1', () => {
    for (let data = 0; data < 512; data += 1) {
      for (const flag of [0, 1] as const) {
        const w = assembleCodeword(flag, data);
        // even parity alone determines bit 0; word without bit 0 must still
        // carry the full 21-bit info value in bits 31..11
        expect((w >>> 11) & 0x1fffff).toBe((flag << 20) | data);
      }
    }
  });

  it('computeBchCheckBits matches the check bits of an assembled message codeword', () => {
    for (let data = 0; data < 2048; data += 5) {
      expect(computeBchCheckBits(data)).toBe(codewordCheckBits(assembleCodeword(1, data)));
    }
  });

  it('codewordCheckBits extracts bits 10..1', () => {
    // hand-built word: check bits 0b1010101011 in bits 10..1
    const w = (0b1010101011 << 1) | 1;
    expect(codewordCheckBits(w)).toBe(0b1010101011);
  });

  it('evenParity returns a bit making the word even-population', () => {
    for (const base of [0b1010, 0b1011, 0x2d687, 0x7cd215d8] as const) {
      // evenParity contract: parity over bits 31..1, bit 0 clear on input
      const word = base & ~1;
      const parity = evenParity(word);
      expect((popcount32(word) + parity) % 2).toBe(0);
      // attaching the parity bit yields an even-population word
      expect(popcount32(word | parity) % 2).toBe(0);
    }
  });
});
