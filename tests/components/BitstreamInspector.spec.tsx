/**
 * BitstreamInspector component tests.
 *
 * Tests the live 32-bit codeword inspector with three noise modes:
 *   0-bit  — clean display
 *   1-bit  — single-bit flip with BCH repair shown per row
 *   2-bit  — two-bit flip with corruption detection shown per row
 *
 * Uses a fixed known message so codewords are deterministic (content-
 * wise). Message IDs include a random suffix from encodeMessage, so
 * the exact ID string is not asserted.
 *
 * Preamble (0xAAAAAAAA) and sync (0x7CD215D8) words are filtered out
 * by the inspector and must not appear in the codeword table.
 */

import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BitstreamInspector } from '../../src/components/BitstreamInspector';
import { PagerProvider, usePager } from '../../src/store/pagerStore';
import { encodeMessage } from '../../src/protocol/encode';
import { parseShorthand, triage } from '../../src/triage/sbarEngine';

// ---------------------------------------------------------------------------
// piezoSynth mock — PagerProvider side effect calls playChirp on delivery
// ---------------------------------------------------------------------------

vi.mock('../../src/audio/piezoSynth', () => ({ playChirp: vi.fn() }));

// ---------------------------------------------------------------------------
// Fixed test message (deterministic codeword content)
// ---------------------------------------------------------------------------

const TEST_SHORTHAND = 'STAT BP 90/60 HR 130';
const TEST_ADDRESS = 1234;

// Hex constants that must NOT appear as codeword display values.
const PREAMBLE_HEX = '0xAAAAAAAA';
const SYNC_HEX = '0x7CD215D8';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderWithProvider(ui: React.ReactElement): ReturnType<typeof render> {
  return render(<PagerProvider>{ui}</PagerProvider>);
}

/**
 * Wraps BitstreamInspector and delivers the fixed test message on mount.
 * Children are rendered after the dispatch, so by the time the test
 * queries the DOM the store already has the message.
 */
function InspectorWithMessage({
  className,
}: {
  readonly className?: string;
}): React.JSX.Element {
  const { dispatch } = usePager();

  React.useEffect(() => {
    const frame = encodeMessage(TEST_SHORTHAND, TEST_ADDRESS);
    const parsed = parseShorthand(TEST_SHORTHAND);
    const brief = triage(TEST_SHORTHAND);
    dispatch({
      type: 'DELIVER_MESSAGE',
      payload: { frame, rawShorthand: TEST_SHORTHAND, parsed, brief },
    });
  }, [dispatch]);

  return <BitstreamInspector className={className} />;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('BitstreamInspector', () => {
  describe('empty state (no messages)', () => {
    it('renders "NO MSG ACTIVE" when there are no messages', () => {
      renderWithProvider(<BitstreamInspector />);
      expect(screen.getByText('NO MSG ACTIVE')).toBeInTheDocument();
    });

    it('shows the inspector title even when empty', () => {
      renderWithProvider(<BitstreamInspector />);
      expect(screen.getByText('** BITSTREAM INSP **')).toBeInTheDocument();
    });

    it('has role="region" with aria-label containing "Bitstream inspector"', () => {
      renderWithProvider(<BitstreamInspector />);
      expect(
        screen.getByRole('region', { name: /Bitstream inspector/i }),
      ).toBeInTheDocument();
    });
  });

  describe('0-bit mode (default) with a delivered message', () => {
    it('renders the codeword table (role="table")', () => {
      renderWithProvider(<InspectorWithMessage />);
      expect(
        screen.getByRole('table', { name: /Codeword bitstream/i }),
      ).toBeInTheDocument();
    });

    it('preamble (0xAAAAAAAA) is NOT shown in the hex column', () => {
      renderWithProvider(<InspectorWithMessage />);
      const cells = screen.getAllByRole('cell');
      const hexCells = cells.filter(
        (c) => /^0x[0-9A-F]{8}$/.test(c.textContent ?? ''),
      );
      const preambleCells = hexCells.filter(
        (c) => c.textContent === PREAMBLE_HEX,
      );
      expect(preambleCells.length).toBe(0);
    });

    it('sync word (0x7CD215D8) is NOT shown in the hex column', () => {
      renderWithProvider(<InspectorWithMessage />);
      const cells = screen.getAllByRole('cell');
      const hexCells = cells.filter(
        (c) => /^0x[0-9A-F]{8}$/.test(c.textContent ?? ''),
      );
      const syncCells = hexCells.filter((c) => c.textContent === SYNC_HEX);
      expect(syncCells.length).toBe(0);
    });

    it('status badge shows "CLEAN" for all rows', () => {
      renderWithProvider(<InspectorWithMessage />);
      const cleanBadges = screen.getAllByText('CLEAN');
      expect(cleanBadges.length).toBeGreaterThan(0);
    });

    it('no row has class bsi-table-row--corrupted', () => {
      const { container } = renderWithProvider(<InspectorWithMessage />);
      expect(
        container.querySelector('.bsi-table-row--corrupted'),
      ).not.toBeInTheDocument();
    });

    it('no row has class bsi-table-row--repaired', () => {
      const { container } = renderWithProvider(<InspectorWithMessage />);
      expect(
        container.querySelector('.bsi-table-row--repaired'),
      ).not.toBeInTheDocument();
    });

    it('binary column has values in format "XXXXXXXX XXXXXXXX XXXXXXXX XXXXXXXX"', () => {
      renderWithProvider(<InspectorWithMessage />);
      const cells = screen.getAllByRole('cell');
      const binaryCells = cells.filter((c) =>
        /^[01]{8} [01]{8} [01]{8} [01]{8}$/.test(c.textContent ?? ''),
      );
      expect(binaryCells.length).toBeGreaterThan(0);
    });

    it('hex column has values in format "0xXXXXXXXX" (8 uppercase hex digits)', () => {
      renderWithProvider(<InspectorWithMessage />);
      const cells = screen.getAllByRole('cell');
      const hexCells = cells.filter((c) =>
        /^0x[0-9A-F]{8}$/.test(c.textContent ?? ''),
      );
      expect(hexCells.length).toBeGreaterThan(0);
    });

    it('"0-BIT CLEAN" mode button has aria-checked="true" by default', () => {
      renderWithProvider(<InspectorWithMessage />);
      const btn = screen.getByRole('radio', { name: '0-BIT CLEAN' });
      expect(btn).toHaveAttribute('aria-checked', 'true');
    });

    it('shows the footer with codeword count and mode label', () => {
      renderWithProvider(<InspectorWithMessage />);
      expect(screen.getByText(/CODEWORDS \| MODE:/i)).toBeInTheDocument();
    });
  });

  describe('1-bit repair mode', () => {
    it('clicking "1-BIT REPAIR" activates that mode button', () => {
      renderWithProvider(<InspectorWithMessage />);
      const btn = screen.getByRole('radio', { name: '1-BIT REPAIR' });
      fireEvent.click(btn);
      expect(btn).toHaveAttribute('aria-checked', 'true');
    });

    it('"0-BIT CLEAN" becomes unchecked after switching to 1-bit', () => {
      renderWithProvider(<InspectorWithMessage />);
      const cleanBtn = screen.getByRole('radio', { name: '0-BIT CLEAN' });
      const repairBtn = screen.getByRole('radio', { name: '1-BIT REPAIR' });
      fireEvent.click(repairBtn);
      expect(cleanBtn).toHaveAttribute('aria-checked', 'false');
    });

    it('at least one row has class bsi-table-row--repaired in 1-bit mode', () => {
      const { container } = renderWithProvider(<InspectorWithMessage />);
      fireEvent.click(screen.getByRole('radio', { name: '1-BIT REPAIR' }));
      expect(
        container.querySelector('.bsi-table-row--repaired'),
      ).toBeInTheDocument();
    });

    it('status badge text contains "REPAIRED BIT" in 1-bit mode', () => {
      renderWithProvider(<InspectorWithMessage />);
      fireEvent.click(screen.getByRole('radio', { name: '1-BIT REPAIR' }));
      const cells = screen.getAllByRole('cell');
      const repairedCells = cells.filter((c) =>
        /REPAIRED BIT \d+/.test(c.textContent ?? ''),
      );
      expect(repairedCells.length).toBeGreaterThan(0);
    });

    it('no row has class bsi-table-row--corrupted in 1-bit mode', () => {
      // A single-bit flip on a BCH(31,21) codeword is always repairable,
      // so no corrupted rows should appear.
      const { container } = renderWithProvider(<InspectorWithMessage />);
      fireEvent.click(screen.getByRole('radio', { name: '1-BIT REPAIR' }));
      expect(
        container.querySelector('.bsi-table-row--corrupted'),
      ).not.toBeInTheDocument();
    });

    it('shows the bit-flip number input in 1-bit mode', () => {
      renderWithProvider(<InspectorWithMessage />);
      fireEvent.click(screen.getByRole('radio', { name: '1-BIT REPAIR' }));
      const input = screen.getByLabelText(
        /Flip bit index 0 to 31/i,
      ) as HTMLInputElement;
      expect(input).toBeInTheDocument();
      expect(input.value).toBe('0'); // default
    });
  });

  describe('2-bit corrupt mode', () => {
    it('clicking "2-BIT CORRUPT" activates that mode button', () => {
      renderWithProvider(<InspectorWithMessage />);
      const btn = screen.getByRole('radio', { name: '2-BIT CORRUPT' });
      fireEvent.click(btn);
      expect(btn).toHaveAttribute('aria-checked', 'true');
    });

    it('at least one row has class bsi-table-row--corrupted in 2-bit mode', () => {
      const { container } = renderWithProvider(<InspectorWithMessage />);
      fireEvent.click(screen.getByRole('radio', { name: '2-BIT CORRUPT' }));
      expect(
        container.querySelector('.bsi-table-row--corrupted'),
      ).toBeInTheDocument();
    });

    it('status badge shows "CORRUPTED" text in 2-bit mode', () => {
      renderWithProvider(<InspectorWithMessage />);
      fireEvent.click(screen.getByRole('radio', { name: '2-BIT CORRUPT' }));
      const cells = screen.getAllByRole('cell');
      const corruptCells = cells.filter(
        (c) => c.textContent === 'CORRUPTED',
      );
      expect(corruptCells.length).toBeGreaterThan(0);
    });

    it('no row has class bsi-table-row--repaired in 2-bit mode', () => {
      const { container } = renderWithProvider(<InspectorWithMessage />);
      fireEvent.click(screen.getByRole('radio', { name: '2-BIT CORRUPT' }));
      expect(
        container.querySelector('.bsi-table-row--repaired'),
      ).not.toBeInTheDocument();
    });

    it('shows two bit-flip inputs (Flip A and Flip B) in 2-bit mode', () => {
      renderWithProvider(<InspectorWithMessage />);
      fireEvent.click(screen.getByRole('radio', { name: '2-BIT CORRUPT' }));
      const inputA = screen.getByLabelText(
        /Flip bit A index 0 to 31/i,
      ) as HTMLInputElement;
      const inputB = screen.getByLabelText(
        /Flip bit B index 0 to 31/i,
      ) as HTMLInputElement;
      expect(inputA).toBeInTheDocument();
      expect(inputB).toBeInTheDocument();
      expect(inputA.value).toBe('0');
      expect(inputB.value).toBe('1');
    });
  });

  describe('accessibility', () => {
    it('noise mode buttons have role="radio" with aria-checked', () => {
      renderWithProvider(<InspectorWithMessage />);
      const radios = screen.getAllByRole('radio');
      expect(radios.length).toBe(3);
      for (const radio of radios) {
        expect(radio).toHaveAttribute('aria-checked');
      }
    });

    it('mode buttons are grouped in a radiogroup', () => {
      renderWithProvider(<InspectorWithMessage />);
      expect(
        screen.getByRole('radiogroup', { name: /Noise mode/i }),
      ).toBeInTheDocument();
    });

    it('table has column headers #, BINARY, HEX, STATUS', () => {
      renderWithProvider(<InspectorWithMessage />);
      expect(screen.getByRole('columnheader', { name: '#' })).toBeInTheDocument();
      expect(
        screen.getByRole('columnheader', { name: /BINARY/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('columnheader', { name: /HEX/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('columnheader', { name: /STATUS/i }),
      ).toBeInTheDocument();
    });
  });

  describe('className prop', () => {
    it('applies optional className to the outermost wrapper', () => {
      const { container } = renderWithProvider(
        <InspectorWithMessage className="custom-inspector" />,
      );
      const wrapper = container.querySelector('.bitstream-inspector');
      expect(wrapper).toHaveClass('bitstream-inspector');
      expect(wrapper).toHaveClass('custom-inspector');
    });
  });
});
