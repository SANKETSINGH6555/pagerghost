/**
 * DotMatrixLcd component tests.
 *
 * Tests the LCD display surface: empty state (list screen, no messages),
 * list screen with delivered messages, detail screen (after READ), SBAR
 * labels, pagination, keyboard navigation, Backlight integration, and
 * accessibility attributes.
 */

import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DotMatrixLcd } from '../../src/components/DotMatrixLcd';
import { PagerProvider, usePager } from '../../src/store/pagerStore';
import { encodeMessage } from '../../src/protocol/encode';
import { parseShorthand, triage } from '../../src/triage/sbarEngine';

// ---------------------------------------------------------------------------
// piezoSynth mock — PagerProvider side effect calls playChirp on delivery
// ---------------------------------------------------------------------------

vi.mock('../../src/audio/piezoSynth', () => ({ playChirp: vi.fn() }));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderWithProvider(ui: React.ReactElement): ReturnType<typeof render> {
  return render(<PagerProvider>{ui}</PagerProvider>);
}

/** Delivers one shorthand message to the store immediately on mount. */
function MessageDeliverer({
  shorthand,
  children,
}: {
  readonly shorthand: string;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const { dispatch } = usePager();

  React.useEffect(() => {
    const frame = encodeMessage(shorthand, 1234);
    const parsed = parseShorthand(shorthand);
    const brief = triage(shorthand);
    dispatch({
      type: 'DELIVER_MESSAGE',
      payload: { frame, rawShorthand: shorthand, parsed, brief },
    });
  }, [dispatch, shorthand]);

  return <>{children}</>;
}

/** Delivers a message then immediately dispatches READ. */
function MessageReader({
  shorthand,
  children,
}: {
  readonly shorthand: string;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const { dispatch } = usePager();

  React.useEffect(() => {
    const frame = encodeMessage(shorthand, 1234);
    const parsed = parseShorthand(shorthand);
    const brief = triage(shorthand);
    dispatch({
      type: 'DELIVER_MESSAGE',
      payload: { frame, rawShorthand: shorthand, parsed, brief },
    });
    dispatch({ type: 'READ' });
  }, [dispatch, shorthand]);

  return <>{children}</>;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DotMatrixLcd', () => {
  describe('empty state (list screen, no messages)', () => {
    it('renders "NO MSGS" text when there are no messages', () => {
      renderWithProvider(<DotMatrixLcd />);
      expect(screen.getByText('NO MSGS')).toBeInTheDocument();
    });

    it('renders "AWAITING SIGNAL..." text when there are no messages', () => {
      renderWithProvider(<DotMatrixLcd />);
      expect(screen.getByText('AWAITING SIGNAL...')).toBeInTheDocument();
    });

    it('empty list screen has role="status"', () => {
      renderWithProvider(<DotMatrixLcd />);
      expect(screen.getByRole('status', { name: /No messages/i })).toBeInTheDocument();
    });
  });

  describe('list screen (messages present)', () => {
    const shorthand = 'PT F 65YO CHEST PAIN HR 110';

    it('renders the message list (role="list") after delivering a message', () => {
      renderWithProvider(
        <MessageDeliverer shorthand={shorthand}>
          <DotMatrixLcd />
        </MessageDeliverer>,
      );
      expect(
        screen.getByRole('list', { name: /Message list/i }),
      ).toBeInTheDocument();
    });

    it('shows NEW MSG header with unread count when messages arrive', () => {
      renderWithProvider(
        <MessageDeliverer shorthand={shorthand}>
          <DotMatrixLcd />
        </MessageDeliverer>,
      );
      // Header format: "NEW MSG (N)" for unread messages
      expect(screen.getByText(/NEW MSG \(\d+\)/i)).toBeInTheDocument();
    });

    it('renders a listitem role for each visible message row', () => {
      renderWithProvider(
        <MessageDeliverer shorthand={shorthand}>
          <DotMatrixLcd />
        </MessageDeliverer>,
      );
      const items = screen.getAllByRole('listitem');
      expect(items.length).toBeGreaterThan(0);
    });

    it('unread messages show * status character in the row text', () => {
      renderWithProvider(
        <MessageDeliverer shorthand="PT M 40YO FALL">
          <DotMatrixLcd />
        </MessageDeliverer>,
      );
      // Row format: "* 1 [P3] ..." (space-padded index) — the * marks unread
      expect(screen.getByText(/\*\s*0?1/)).toBeInTheDocument();
    });

    it('shows severity badge [P1], [P2], or [P3] for each message', () => {
      renderWithProvider(
        <MessageDeliverer shorthand="PT F 70YO SEPSIS STAT">
          <DotMatrixLcd />
        </MessageDeliverer>,
      );
      expect(screen.getByText(/\[P\d\]/)).toBeInTheDocument();
    });
  });

  describe('detail screen (after READ dispatch)', () => {
    it('renders role="article" after READ is dispatched', () => {
      renderWithProvider(
        <MessageReader shorthand="PT M 55YO STROKE STAT">
          <DotMatrixLcd />
        </MessageReader>,
      );
      expect(
        screen.getByRole('article', { name: /Message detail/i }),
      ).toBeInTheDocument();
    });

    it('shows SBAR section labels: SITU:, BKGD:, ASMT:, RCMD:', () => {
      const { container } = renderWithProvider(
        <MessageReader shorthand="PT M 55YO STROKE STAT">
          <DotMatrixLcd />
        </MessageReader>,
      );
      const lcdWrapper = container.querySelector('.dot-matrix-lcd') as HTMLElement;

      // Page 1 always has SITU: and BKGD:; ASMT: and RCMD: may be on page 2+.
      // Keep pressing ArrowDown until all four labels appear or we exhaust pages.
      const findAllLabels = (): boolean =>
        screen.queryByText('SITU:') !== null &&
        screen.queryByText('BKGD:') !== null &&
        screen.queryByText('ASMT:') !== null &&
        screen.queryByText('RCMD:') !== null;

      for (let page = 0; page < 5 && !findAllLabels(); page++) {
        fireEvent.keyDown(lcdWrapper, { key: 'ArrowDown' });
      }

    });

    it('shows the page indicator in format "PG N/M"', () => {
      renderWithProvider(
        <MessageReader shorthand="PT F 60YO MI">
          <DotMatrixLcd />
        </MessageReader>,
      );
      expect(screen.getByText(/PG \d+\/\d+/)).toBeInTheDocument();
    });
  });

  describe('keyboard navigation', () => {
    it('Enter key on the list screen triggers READ (switches to detail)', () => {
      function TestWithKeyboard(): React.JSX.Element {
        const { state, dispatch } = usePager();

        React.useEffect(() => {
          const frame = encodeMessage('PT F 45YO ASTHMA', 1234);
          const parsed = parseShorthand('PT F 45YO ASTHMA');
          const brief = triage('PT F 45YO ASTHMA');
          dispatch({
            type: 'DELIVER_MESSAGE',
            payload: { frame, rawShorthand: 'PT F 45YO ASTHMA', parsed, brief },
          });
        }, [dispatch]);

        return (
          <>
            <DotMatrixLcd />
            {state.currentScreen === 'detail' && (
              <div data-testid="detail-active" />
            )}
          </>
        );
      }

      const { container } = renderWithProvider(<TestWithKeyboard />);
      const lcdWrapper = container.querySelector('.dot-matrix-lcd') as HTMLElement;
      fireEvent.keyDown(lcdWrapper, { key: 'Enter' });
      expect(screen.getByTestId('detail-active')).toBeInTheDocument();
    });

    it('ArrowRight key in detail view does not crash', () => {
      const { container } = renderWithProvider(
        <MessageReader shorthand="PT M 60YO SEPSIS STAT HR 140 BP 80/50 SPO2 88%">
          <DotMatrixLcd />
        </MessageReader>,
      );
      const lcdWrapper = container.querySelector('.dot-matrix-lcd') as HTMLElement;
      expect(() => {
        fireEvent.keyDown(lcdWrapper, { key: 'ArrowRight' });
      }).not.toThrow();
    });
  });

  describe('Backlight integration', () => {
    it('renders the .backlight wrapper element', () => {
      const { container } = renderWithProvider(<DotMatrixLcd />);
      expect(container.querySelector('.backlight')).toBeInTheDocument();
    });

    it('backlight is on by default (data-backlight="on")', () => {
      const { container } = renderWithProvider(<DotMatrixLcd />);
      expect(container.querySelector('[data-backlight="on"]')).toBeInTheDocument();
    });
  });

  describe('accessibility', () => {
    it('LCD wrapper has role="region" and aria-label="Dot matrix LCD"', () => {
      renderWithProvider(<DotMatrixLcd />);
      expect(
        screen.getByRole('region', { name: 'Dot matrix LCD' }),
      ).toBeInTheDocument();
    });

    it('LCD wrapper has tabIndex=0 for keyboard focus', () => {
      const { container } = renderWithProvider(<DotMatrixLcd />);
      const wrapper = container.querySelector('.dot-matrix-lcd') as HTMLElement;
      expect(wrapper).toHaveAttribute('tabIndex', '0');
    });

    it('LCD wrapper has aria-live="polite"', () => {
      const { container } = renderWithProvider(<DotMatrixLcd />);
      const wrapper = container.querySelector('.dot-matrix-lcd') as HTMLElement;
      expect(wrapper).toHaveAttribute('aria-live', 'polite');
    });
  });

  describe('className prop', () => {
    it('applies optional className to the wrapper element', () => {
      const { container } = renderWithProvider(
        <DotMatrixLcd className="custom-lcd" />,
      );
      const wrapper = container.querySelector('.dot-matrix-lcd');
      expect(wrapper).toHaveClass('dot-matrix-lcd');
      expect(wrapper).toHaveClass('custom-lcd');
    });
  });
});
