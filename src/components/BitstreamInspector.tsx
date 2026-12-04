/**
 * BitstreamInspector — live 32-bit codeword inspector with noise injection.
 *
 * Shows all message codewords from the active frame (preamble and sync
 * words are skipped — only the address, message body, and idle codeword
 * are displayed). Three noise modes let the user observe BCH self-healing
 * and two-bit corruption rejection in real time.
 *
 * Noise modes (local React state):
 *   '0bit' — clean display, codewords as-is
 *   '1bit' — single bit flip; repairCodeword() attempts recovery and
 *             annotates the row with "REPAIRED BIT N"
 *   '2bit' — two independent bit flips; decodeFrame() reports the row
 *             as corrupted: true, shown as "CORRUPTED"
 *
 * Per codeword display:
 *   ROW INDEX | BINARY (space-separated bytes) | HEX | STATUS BADGE
 *
 * Styling follows the dot-matrix LCD aesthetic from pager.css using
 * CSS custom properties; additional inspector classes are appended below.
 */

import React, { useState, useMemo } from 'react';
import { usePager } from '../store/pagerStore';
import { repairCodeword, checkCodeword } from '../protocol/pocsag';
import './pager.css';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** POCSAG preamble word (0xAAAAAAAA) — skipped in the display. */
const PREAMBLE_WORD = 0xaaaaaaaa as const;

/** POCSAG sync word (0x7CD215D8) — skipped in the display. */
const SYNC_CODEWORD = 0x7cd215d8 as const;

/** Bit-width of the display: 32 bits. */
const CODEWORD_BITS = 32 as const;

// ---------------------------------------------------------------------------
// Noise mode type
// ---------------------------------------------------------------------------

type NoiseMode = '0bit' | '1bit' | '2bit';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Format a 32-bit unsigned integer as space-separated binary bytes,
 * e.g. "10110001 11001010 01011100 11000001".
 */
function toBinary32(n: number): string {
  const bits = (n >>> 0).toString(2).padStart(CODEWORD_BITS, '0');
  // Split into four 8-bit groups.
  return (
    bits.slice(0, 8) +
    ' ' +
    bits.slice(8, 16) +
    ' ' +
    bits.slice(16, 24) +
    ' ' +
    bits.slice(24, 32)
  );
}

/**
 * Format a 32-bit unsigned integer as an 8-digit uppercase hex string
 * prefixed with "0x", e.g. "0xB1CA5CC1".
 */
function toHex32(n: number): string {
  return '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

/**
 * Find the bit position (0–31 from LSB) that differs between two words.
 * Returns -1 when the words are identical (no repair happened) or when
 * more than one bit differs (should not occur for a single-bit repair).
 */
function repairedBitPosition(original: number, repaired: number): number {
  const diff = (original ^ repaired) >>> 0;
  if (diff === 0) return -1;
  // Math.clz32 gives distance from MSB; convert to LSB-indexed position.
  return 31 - Math.clz32(diff);
}

// ---------------------------------------------------------------------------
// Codeword row data
// ---------------------------------------------------------------------------

type RowStatus = 'CLEAN' | `REPAIRED BIT ${number}` | 'CORRUPTED';

interface CodewordRow {
  /** 0-based index among the displayed codewords (not the full frame). */
  readonly index: number;
  /** The codeword shown in this row (may differ from original after flip). */
  readonly displayWord: number;
  /** Original codeword before noise injection. */
  readonly originalWord: number;
  /** Status badge text. */
  readonly status: RowStatus;
}

// ---------------------------------------------------------------------------
// Row-level noise computation helpers
// ---------------------------------------------------------------------------

/**
 * Apply a single-bit flip and attempt BCH repair. Returns the display
 * word and an appropriate status badge.
 */
function apply1bitNoise(
  word: number,
  flipBit: number,
): { displayWord: number; status: RowStatus } {
  const flipped = (word ^ (1 << flipBit)) >>> 0;
  const repaired = repairCodeword(flipped);
  if (repaired === word) {
    // repairCodeword recovered the original — the flip was corrected.
    const bitPos = repairedBitPosition(flipped, repaired);
    const status: RowStatus = bitPos >= 0 ? `REPAIRED BIT ${bitPos}` : 'REPAIRED BIT 0';
    return { displayWord: repaired, status };
  }
  // repairCodeword returned the flipped word unchanged — multi-bit or
  // unrecoverable (unusual for a single-bit flip, but handle it).
  return { displayWord: flipped, status: 'CORRUPTED' };
}

/**
 * Apply two independent bit flips and use checkCodeword() to determine
 * whether the codeword is reported corrupted.
 *
 * checkCodeword() is the same function decodeFrame() calls on each word
 * internally: it runs the BCH syndrome check and parity check and sets
 * `corrupted: true` when two bits are flipped (the syndrome is nonzero
 * and outside the single-bit syndrome table).
 */
function apply2bitNoise(
  word: number,
  flipA: number,
  flipB: number,
): { displayWord: number; status: RowStatus } {
  const flipped = (word ^ (1 << flipA) ^ (1 << flipB)) >>> 0;
  const check = checkCodeword(flipped);
  const status: RowStatus = check.corrupted ? 'CORRUPTED' : 'CLEAN';
  return { displayWord: flipped, status };
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

/** No required props — the component is self-contained via usePager(). */
export interface BitstreamInspectorProps {
  /** Optional extra CSS class added to the outermost wrapper. */
  readonly className?: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * BitstreamInspector — live bitstream view for the active pager message.
 *
 * Self-contained: reads the active frame from the pager store. Renders
 * nothing meaningful when there are no messages.
 */
export function BitstreamInspector({ className }: BitstreamInspectorProps): React.JSX.Element {
  // ── Store ──────────────────────────────────────────────────────────────
  const { state } = usePager();
  const { messages, activeMessageIndex } = state;
  const activeMessage = messages[activeMessageIndex] ?? null;

  // ── Noise mode state ───────────────────────────────────────────────────
  const [noiseMode, setNoiseMode] = useState<NoiseMode>('0bit');
  const [flipBitA, setFlipBitA] = useState<number>(0);
  const [flipBitB, setFlipBitB] = useState<number>(1);

  // ── Build displayed codeword rows ──────────────────────────────────────
  const rows: readonly CodewordRow[] = useMemo((): readonly CodewordRow[] => {
    if (activeMessage === null) return [];

    // Filter out preamble (0xAAAAAAAA) and sync (0x7CD215D8) words.
    const displayWords = activeMessage.frame.codewords.filter(
      (w) => w !== PREAMBLE_WORD && w !== SYNC_CODEWORD,
    );

    return displayWords.map((word, idx): CodewordRow => {
      const original = word >>> 0;

      if (noiseMode === '0bit') {
        return {
          index: idx,
          displayWord: original,
          originalWord: original,
          status: 'CLEAN',
        };
      }

      if (noiseMode === '1bit') {
        const { displayWord, status } = apply1bitNoise(original, flipBitA);
        return { index: idx, displayWord, originalWord: original, status };
      }

      // '2bit'
      const bitA = flipBitA;
      // Ensure B is distinct from A.
      const bitB = flipBitB === flipBitA
        ? (flipBitA + 1) % 32
        : flipBitB;
      const { displayWord, status } = apply2bitNoise(original, bitA, bitB);
      return { index: idx, displayWord, originalWord: original, status };
    });
  }, [activeMessage, noiseMode, flipBitA, flipBitB]);

  // ── Noise-mode label map ───────────────────────────────────────────────
  const modeLabel: Record<NoiseMode, string> = {
    '0bit': '0-BIT CLEAN',
    '1bit': '1-BIT REPAIR',
    '2bit': '2-BIT CORRUPT',
  };

  // ── Outer class ────────────────────────────────────────────────────────
  const outerClass = [
    'bitstream-inspector',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  // ── Render: empty state ────────────────────────────────────────────────
  if (activeMessage === null) {
    return (
      <div className={outerClass} role="region" aria-label="Bitstream inspector">
        <div className="bsi-header">
          <span className="bsi-title lcd-text">** BITSTREAM INSP **</span>
        </div>
        <div className="bsi-empty lcd-text" role="status">
          NO MSG ACTIVE
        </div>
      </div>
    );
  }

  // ── Render: full inspector ─────────────────────────────────────────────
  return (
    <div className={outerClass} role="region" aria-label="Bitstream inspector">
      {/* ── Header ──────────────────────────────────────────────────── */}
      <div className="bsi-header">
        <span className="bsi-title lcd-text">** BITSTREAM INSP **</span>
        <span className="bsi-msg-id lcd-text">
          {activeMessage.messageId.length > 14
            ? activeMessage.messageId.slice(-14)
            : activeMessage.messageId}
        </span>
      </div>

      {/* ── Noise mode selector ────────────────────────────────────── */}
      <div className="bsi-controls" role="group" aria-label="Noise mode selector">
        <span className="bsi-controls__label lcd-text">MODE:</span>
        <div className="bsi-mode-buttons" role="radiogroup" aria-label="Noise mode">
          {(['0bit', '1bit', '2bit'] as const).map((mode) => (
            <button
              key={mode}
              className={`bsi-mode-btn lcd-text${noiseMode === mode ? ' bsi-mode-btn--active' : ''}`}
              role="radio"
              aria-checked={noiseMode === mode}
              onClick={() => { setNoiseMode(mode); }}
              type="button"
            >
              {modeLabel[mode]}
            </button>
          ))}
        </div>
      </div>

      {/* ── Bit-flip selectors ─────────────────────────────────────── */}
      {noiseMode === '1bit' && (
        <div className="bsi-flip-controls" role="group" aria-label="Bit flip controls">
          <label className="bsi-flip-label lcd-text" htmlFor="bsi-flip-a">
            FLIP BIT
          </label>
          <input
            id="bsi-flip-a"
            className="bsi-flip-input lcd-text"
            type="number"
            min={0}
            max={31}
            value={flipBitA}
            aria-label="Flip bit index 0 to 31"
            onChange={(e) => {
              const v = Math.max(0, Math.min(31, parseInt(e.target.value, 10) || 0));
              setFlipBitA(v);
            }}
          />
          <input
            className="bsi-flip-range"
            type="range"
            min={0}
            max={31}
            value={flipBitA}
            aria-label="Flip bit slider"
            onChange={(e) => {
              setFlipBitA(parseInt(e.target.value, 10));
            }}
          />
        </div>
      )}

      {noiseMode === '2bit' && (
        <div className="bsi-flip-controls bsi-flip-controls--two" role="group" aria-label="Two-bit flip controls">
          <div className="bsi-flip-pair">
            <label className="bsi-flip-label lcd-text" htmlFor="bsi-flip-2a">
              FLIP A
            </label>
            <input
              id="bsi-flip-2a"
              className="bsi-flip-input lcd-text"
              type="number"
              min={0}
              max={31}
              value={flipBitA}
              aria-label="Flip bit A index 0 to 31"
              onChange={(e) => {
                const v = Math.max(0, Math.min(31, parseInt(e.target.value, 10) || 0));
                setFlipBitA(v);
              }}
            />
          </div>
          <div className="bsi-flip-pair">
            <label className="bsi-flip-label lcd-text" htmlFor="bsi-flip-2b">
              FLIP B
            </label>
            <input
              id="bsi-flip-2b"
              className="bsi-flip-input lcd-text"
              type="number"
              min={0}
              max={31}
              value={flipBitB}
              aria-label="Flip bit B index 0 to 31"
              onChange={(e) => {
                const v = Math.max(0, Math.min(31, parseInt(e.target.value, 10) || 0));
                setFlipBitB(v);
              }}
            />
          </div>
        </div>
      )}

      {/* ── Separator ─────────────────────────────────────────────── */}
      <div className="bsi-sep lcd-text" aria-hidden="true">--------------------</div>

      {/* ── Codeword table ────────────────────────────────────────── */}
      <div
        className="bsi-table"
        role="table"
        aria-label="Codeword bitstream"
        aria-rowcount={rows.length}
      >
        {/* Column headers */}
        <div className="bsi-table-header" role="row" aria-rowindex={0}>
          <span className="bsi-col-idx lcd-text" role="columnheader">#</span>
          <span className="bsi-col-binary lcd-text" role="columnheader">BINARY (32-BIT)</span>
          <span className="bsi-col-hex lcd-text" role="columnheader">HEX</span>
          <span className="bsi-col-status lcd-text" role="columnheader">STATUS</span>
        </div>

        {/* Codeword rows */}
        {rows.map((row) => {
          const isCorrupted = row.status === 'CORRUPTED';
          const isRepaired = row.status.startsWith('REPAIRED BIT');
          const rowClass = [
            'bsi-table-row',
            isCorrupted ? 'bsi-table-row--corrupted' : '',
            isRepaired ? 'bsi-table-row--repaired' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <div
              key={row.index}
              className={rowClass}
              role="row"
              aria-rowindex={row.index + 1}
              aria-label={`Codeword ${row.index}: ${row.status}`}
            >
              <span className="bsi-col-idx lcd-text" role="cell">
                {row.index.toString().padStart(2, '0')}
              </span>
              <span
                className="bsi-col-binary lcd-text"
                role="cell"
                aria-label={`Binary: ${toBinary32(row.displayWord)}`}
              >
                {toBinary32(row.displayWord)}
              </span>
              <span
                className="bsi-col-hex lcd-text"
                role="cell"
                aria-label={`Hex: ${toHex32(row.displayWord)}`}
              >
                {toHex32(row.displayWord)}
              </span>
              <span
                className={`bsi-col-status lcd-text bsi-status-badge${isCorrupted ? ' bsi-status-badge--corrupted' : ''}${isRepaired ? ' bsi-status-badge--repaired' : ''}`}
                role="cell"
              >
                {row.status}
              </span>
            </div>
          );
        })}

        {rows.length === 0 && (
          <div className="bsi-table-empty lcd-text" role="row">
            <span role="cell">NO CODEWORDS</span>
          </div>
        )}
      </div>

      {/* ── Footer: codeword count ────────────────────────────────── */}
      <div className="bsi-footer lcd-text" aria-live="polite">
        {`${rows.length.toString()} CODEWORDS | MODE: ${modeLabel[noiseMode]}`}
      </div>
    </div>
  );
}

export default BitstreamInspector;
