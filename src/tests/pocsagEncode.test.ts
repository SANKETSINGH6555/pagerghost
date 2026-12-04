import { describe, expect, it } from 'vitest';
import {
  assembleCodeword,
  codewordData,
  codewordFlag,
  codewordSyndrome,
  encodeMessage,
  popcount32,
  packMessageChunks,
  SYNC_CODEWORD,
} from '../protocol/pocsag';

const ADDRESS = 1234567 & 0x1fffff;
const PREAMBLE_WORD = 0xaaaaaaaa;
const IDLE_DATA = 0x1a;

describe('encodeMessage frame structure', () => {
  it('non-empty message produces >= 21 words in the right order', () => {
    const frame = encodeMessage('CALL 555', ADDRESS);
    const words = frame.codewords;
    // 18 preamble + sync + address + >=1 message codeword + idle
    expect(words.length).toBeGreaterThanOrEqual(21);

    for (let i = 0; i < 18; i += 1) {
      expect(words[i]).toBe(PREAMBLE_WORD);
    }
    expect(words[18]).toBe(SYNC_CODEWORD);
    expect(codewordFlag(words[19])).toBe(0);
    expect(codewordData(words[19])).toBe(ADDRESS & 0xfffff);
  });

  it('all message codewords have flag 1, syndrome 0, even parity', () => {
    const frame = encodeMessage('K+ 6.2 SPO2 88%', ADDRESS);
    const messageWords = frame.codewords.slice(20, frame.codewords.length - 1);
    expect(messageWords.length).toBeGreaterThan(0);
    for (const word of messageWords) {
      expect(codewordFlag(word)).toBe(1);
      expect(codewordSyndrome(word)).toBe(0);
      expect(popcount32(word) % 2).toBe(0);
    }
    // trailing idle codeword terminates the message
    const last = frame.codewords[frame.codewords.length - 1];
    expect(codewordFlag(last)).toBe(0);
    expect(codewordData(last)).toBe(IDLE_DATA);
  });

  it('message payload length follows 7-bit packing: 8 chars -> 3 chunks', () => {
    // 8 chars * 7 bits = 56 bits -> ceil(56/20) = 3 chunks
    expect(packMessageChunks('CODE 911')).toHaveLength(3);
    const frame = encodeMessage('CODE 911', ADDRESS);
    // 18 preamble + 1 sync + 1 address + 3 message + 1 idle = 24 words
    expect(frame.codewords).toHaveLength(24);
  });

  it('chunk data matches the assembled message codewords', () => {
    const message = 'BED 4';
    const chunks = packMessageChunks(message);
    const frame = encodeMessage(message, ADDRESS);
    const messageWords = frame.codewords.slice(20, 20 + chunks.length);
    chunks.forEach((chunk, i) => {
      expect(codewordData(messageWords[i])).toBe(chunk);
      expect(messageWords[i]).toBe(assembleCodeword(1, chunk));
    });
  });

  it('non-ASCII characters are masked to their low 7 bits', () => {
    // 'é' is U+00E9; & 0x7F -> 0x69 ('i')
    expect(packMessageChunks('\u00e9')).toEqual([0x69 << 13]);
    // 'A' (0x41) followed by 0x100 (masked to 0x00)
    expect(packMessageChunks('A\u0100')).toEqual([(0x41 << 13) | 0]);
  });

  it('rejects empty and whitespace-only messages', () => {
    expect(() => encodeMessage('', ADDRESS)).toThrowError('EMPTY MESSAGE');
    expect(() => encodeMessage('   \t\n', ADDRESS)).toThrowError('EMPTY MESSAGE');
  });

  it('two encodes of the same message get distinct message IDs', () => {
    const a = encodeMessage('SAME', ADDRESS);
    const b = encodeMessage('SAME', ADDRESS);
    expect(a.messageId).not.toBe(b.messageId);
    expect(a.messageId).toMatch(/^msg-\d+-[0-9a-f]{6}$/);
    expect(b.messageId).toMatch(/^msg-\d+-[0-9a-f]{6}$/);
  });

  it('carries the original message and masked address on the frame', () => {
    const message = 'TROPO+ LACTATE 4.4';
    const frame = encodeMessage(message, 0x123456);
    expect(frame.message).toBe(message);
    // address masked to 21 bits: 0x123456 & 0x1FFFFF
    expect(frame.address).toBe(0x123456 & 0x1fffff);
  });
});
