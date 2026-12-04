import { describe, expect, it } from 'vitest';
import {
  assembleCodeword,
  checkCodeword,
  decodeFrame,
  encodeMessage,
  getSyndromeTable,
  repairCodeword,
} from '../protocol/pocsag';

const ADDRESS = 1234567 & 0x1fffff;
const ALPHABET = 'ABCDEF0123456789 +-.';

/** Deterministic printable message of a given length. */
function makeMessage(len: number): string {
  let s = '';
  for (let i = 0; i < len; i += 1) {
    s += ALPHABET[(i * 7 + len) % ALPHABET.length];
  }
  return s;
}

/** Index of the first message codeword in a full encoded frame. */
const FIRST_MESSAGE_WORD = 20; // 18 preamble + 1 sync + 1 address

function decodeClean(message: string) {
  const frame = encodeMessage(message, ADDRESS);
  return { frame, decoded: decodeFrame(frame.codewords, frame.messageId) };
}

describe('syndrome table', () => {
  it('has 31 distinct nonzero single-bit syndromes (bits 1..31)', () => {
    const SYNDROME_TABLE = getSyndromeTable();
    expect(SYNDROME_TABLE.size).toBe(31);
    for (const [syndrome, bit] of SYNDROME_TABLE) {
      expect(syndrome).not.toBe(0);
      expect(bit).toBeGreaterThanOrEqual(1);
      expect(bit).toBeLessThanOrEqual(31);
    }
  });
});

describe('checkCodeword / repairCodeword', () => {
  it('clean codeword: clean flag, no repair, returned untouched', () => {
    const word = assembleCodeword(1, 0x12345);
    const check = checkCodeword(word);
    expect(check.clean).toBe(true);
    expect(check.corrupted).toBe(false);
    expect(check.repairedBitIndex).toBeNull();
    expect(repairCodeword(word)).toBe(word);
  });

  it('single flipped bit (each position 0..31) is repaired at that position', () => {
    const word = assembleCodeword(1, 0x0abcd);
    for (let bit = 0; bit <= 31; bit += 1) {
      const damaged = (word ^ (1 << bit)) >>> 0;
      const check = checkCodeword(damaged);
      expect(check.corrupted).toBe(false);
      expect(check.repairedBitIndex).toBe(bit);
      expect(repairCodeword(damaged)).toBe(word);
    }
  });

  it('two flipped bits are rejected as corrupted', () => {
    const word = assembleCodeword(1, 0x5a5a5);
    const pairs: Array<[number, number]> = [
      [1, 2],
      [0, 5],
      [3, 31],
      [10, 20],
    ];
    for (const [a, b] of pairs) {
      const damaged = (word ^ (1 << a) ^ (1 << b)) >>> 0;
      const check = checkCodeword(damaged);
      expect(check.corrupted).toBe(true);
      expect(check.repairedBitIndex).toBeNull();
      expect(repairCodeword(damaged)).toBe(damaged);
    }
  });
});

describe('decodeFrame round trip', () => {
  it('decode(encode(m)).message === m for various lengths (incl. padding)', () => {
    for (const len of [1, 5, 8, 15, 20, 40]) {
      const message = makeMessage(len);
      const { frame, decoded } = decodeClean(message);
      expect(decoded.message).toBe(message);
      expect(decoded.corrupted).toBe(false);
      expect(decoded.repairedBitIndex).toBeNull();
      expect(decoded.messageId).toBe(frame.messageId);
      expect(decoded.address).toBe(ADDRESS & 0xfffff);
    }
  });

  it('clean frame reports corrupted false with no repair', () => {
    const { decoded } = decodeClean('CODE 911 BED 4');
    expect(decoded.corrupted).toBe(false);
    expect(decoded.repairedBitIndex).toBeNull();
  });

  it('decodes without the optional messageId (defaults to empty string)', () => {
    const frame = encodeMessage('NO ID', ADDRESS);
    const decoded = decodeFrame(frame.codewords);
    expect(decoded.message).toBe('NO ID');
    expect(decoded.messageId).toBe('');
  });
});

describe('decodeFrame single-bit self-healing', () => {
  it('one flipped bit in a message codeword (each position 0..31) recovers the message', () => {
    const message = 'STAT BED 4 K+ 6.2';
    const frame = encodeMessage(message, ADDRESS);
    for (let bit = 0; bit <= 31; bit += 1) {
      const words = [...frame.codewords];
      words[FIRST_MESSAGE_WORD] = (words[FIRST_MESSAGE_WORD] ^ (1 << bit)) >>> 0;
      const decoded = decodeFrame(words, frame.messageId);
      expect(decoded.message).toBe(message);
      expect(decoded.corrupted).toBe(false);
      expect(decoded.repairedBitIndex).toBe(bit);
    }
  });

  it('a flipped bit in the address codeword is healed and the address survives', () => {
    const frame = encodeMessage('ADDR', ADDRESS);
    const words = [...frame.codewords];
    words[19] = (words[19] ^ (1 << 7)) >>> 0; // address word
    const decoded = decodeFrame(words, frame.messageId);
    expect(decoded.address).toBe(ADDRESS & 0xfffff);
    expect(decoded.message).toBe('ADDR');
    expect(decoded.corrupted).toBe(false);
    expect(decoded.repairedBitIndex).toBe(7);
  });
});

describe('decodeFrame two-bit corruption', () => {
  it('two flipped bits in a message codeword are rejected, no correction', () => {
    const message = 'SPO2 88 NIHSS 12';
    const frame = encodeMessage(message, ADDRESS);
    const pairs: Array<[number, number]> = [
      [1, 2],
      [0, 5],
      [3, 31],
    ];
    for (const [a, b] of pairs) {
      const words = [...frame.codewords];
      words[FIRST_MESSAGE_WORD] =
        (words[FIRST_MESSAGE_WORD] ^ (1 << a) ^ (1 << b)) >>> 0;
      const decoded = decodeFrame(words, frame.messageId);
      expect(decoded.corrupted).toBe(true);
      expect(decoded.repairedBitIndex).toBeNull();
    }
  });
});
