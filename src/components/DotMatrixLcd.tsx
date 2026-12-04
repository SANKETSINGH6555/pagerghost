/**
 * DotMatrixLcd — the LCD display surface for PagerGhost.
 *
 * Renders one of three screens based on `state.currentScreen`:
 *
 *   list     — scrollable list of message summaries (up to 5 visible)
 *   detail   — full SBAR brief for the active message, paginated
 *   inspector— placeholder for BitstreamInspector (task 10.6)
 *
 * All text is uppercase-only, as a real 1990s alphanumeric pager would
 * display. Styling uses only the CSS custom properties from pager.css;
 * no inline colour values.
 *
 * The Backlight component from Backlight.tsx wraps the full display area
 * so the EL-green tint is always applied from one place.
 */

import React from 'react';
import { usePager } from '../store/pagerStore';
import type { UiMessage } from '../store/pagerStore';
import type { SbarBrief, SeverityTier } from '../triage/sbarEngine';
import { Backlight } from './Backlight';
import { BitstreamInspector } from './BitstreamInspector';
import './pager.css';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Maximum message summaries visible at once on the list screen. */
const LIST_PAGE_SIZE = 5;

/** Maximum characters per line of LCD text (narrow pager display). */
const LCD_LINE_WIDTH = 20;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Truncate a string to `max` chars and append ">" to signal overflow. */
function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}>`;
}

/** Left-pad a string to `width` with spaces. */
function padLeft(text: string, width: number): string {
  return text.length >= width ? text : ' '.repeat(width - text.length) + text;
}

/** Short severity badge: P1, P2, or P3. */
function severityBadge(tier: SeverityTier): string {
  if (tier === 'P1-STAT') return 'P1';
  if (tier === 'P2-URGENT') return 'P2';
  return 'P3';
}

/** Full tier label for the detail screen header. */
function tierLabel(tier: SeverityTier): string {
  if (tier === 'P1-STAT') return 'P1-STAT';
  if (tier === 'P2-URGENT') return 'P2-URGENT';
  return 'P3-ROUTINE';
}

/**
 * Break a long string into lines of at most `width` characters,
 * preferring word boundaries where possible.
 */
function wrapText(text: string, width: number): readonly string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (current.length === 0) {
      current = word.slice(0, width);
      // If the single word overflows, hard-break it.
      let rest = word.slice(width);
      while (rest.length > 0) {
        lines.push(current);
        current = rest.slice(0, width);
        rest = rest.slice(width);
      }
    } else if (current.length + 1 + word.length <= width) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word.slice(0, width);
      let rest = word.slice(width);
      while (rest.length > 0) {
        lines.push(current);
        current = rest.slice(0, width);
        rest = rest.slice(width);
      }
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

/**
 * Produce the full set of display lines for a SBAR brief.
 * Returns an array of strings, each at most LCD_LINE_WIDTH chars wide.
 */
function sbarLines(brief: SbarBrief, msg: UiMessage): readonly string[] {
  const lines: string[] = [];

  // ── Header ────────────────────────────────────────────────────────────
  const msgIdShort = msg.messageId.length > 10
    ? msg.messageId.slice(-10)
    : msg.messageId;
  const badges: string[] = [];
  if (msg.acknowledged) badges.push('ACKD');
  if (msg.escalated) badges.push('ESC');
  const headerRight = badges.length > 0 ? badges.join(' ') : tierLabel(brief.severity);
  const header = truncate(
    `${msgIdShort} ${headerRight}`,
    LCD_LINE_WIDTH,
  );
  lines.push(header);
  lines.push('--------------------');

  // ── SITU ──────────────────────────────────────────────────────────────
  lines.push('SITU:');
  for (const l of wrapText(brief.situation, LCD_LINE_WIDTH)) {
    lines.push(l);
  }

  // ── BKGD ──────────────────────────────────────────────────────────────
  lines.push('BKGD:');
  for (const l of wrapText(brief.background, LCD_LINE_WIDTH)) {
    lines.push(l);
  }

  // ── ASMT ──────────────────────────────────────────────────────────────
  lines.push('ASMT:');
  for (const l of wrapText(brief.assessment, LCD_LINE_WIDTH)) {
    lines.push(l);
  }

  // ── RCMD ──────────────────────────────────────────────────────────────
  lines.push('RCMD:');
  for (const l of wrapText(brief.recommendation, LCD_LINE_WIDTH)) {
    lines.push(l);
  }

  return lines;
}

// ---------------------------------------------------------------------------
// LCD line components
// ---------------------------------------------------------------------------

interface LcdLineProps {
  readonly text: string;
  /** When true, renders in the "active/highlighted" row style. */
  readonly active?: boolean;
  /** When true, renders as a separator bar. */
  readonly separator?: boolean;
  /** When true, renders in the section-label style. */
  readonly label?: boolean;
}

/**
 * A single text row on the LCD. The ghost-segment effect is achieved via
 * the CSS `::after` pseudo-element in pager.css (.lcd-text::after).
 */
function LcdLine({
  text,
  active = false,
  separator = false,
  label = false,
}: LcdLineProps): React.JSX.Element {
  let className = 'lcd-line lcd-text';
  if (active) className += ' lcd-line--active';
  if (separator) className += ' lcd-line--separator';
  if (label) className += ' lcd-line--label';

  return (
    <div
      className={className}
      data-text={text.toUpperCase()}
      aria-hidden="false"
    >
      {text.toUpperCase()}
    </div>
  );
}

// ---------------------------------------------------------------------------
// List screen
// ---------------------------------------------------------------------------

interface ListScreenProps {
  readonly messages: readonly UiMessage[];
  readonly activeIndex: number;
}

function ListScreen({
  messages,
  activeIndex,
}: ListScreenProps): React.JSX.Element {
  if (messages.length === 0) {
    return (
      <div className="lcd-screen lcd-screen--list" role="status" aria-label="No messages">
        <LcdLine text="** PAGERGHOST **" />
        <LcdLine text="--------------------" separator />
        <LcdLine text="NO MSGS" />
        <LcdLine text="AWAITING SIGNAL..." />
      </div>
    );
  }

  // Show a window of LIST_PAGE_SIZE rows centred (loosely) on the active index.
  const pageStart = Math.max(
    0,
    Math.min(activeIndex - Math.floor(LIST_PAGE_SIZE / 2), messages.length - LIST_PAGE_SIZE),
  );
  const visible = messages.slice(pageStart, pageStart + LIST_PAGE_SIZE);

  const unreadCount = messages.filter((m) => !m.read).length;
  const headerText = unreadCount > 0
    ? `NEW MSG (${unreadCount.toString()})`
    : `MSG LIST (${messages.length.toString()})`;

  return (
    <div className="lcd-screen lcd-screen--list" role="list" aria-label="Message list">
      <LcdLine text={truncate(headerText, LCD_LINE_WIDTH)} />
      <LcdLine text="--------------------" separator />
      {visible.map((msg, relIdx) => {
        const absIdx = pageStart + relIdx;
        const isActive = absIdx === activeIndex;
        const num = padLeft((absIdx + 1).toString(), 2);
        const badge = severityBadge(msg.brief.severity);

        // Status character: unread=*, acknowledged=A, escalated=E, read=space
        let statusChar = ' ';
        if (!msg.read) statusChar = '*';
        else if (msg.escalated) statusChar = 'E';
        else if (msg.acknowledged) statusChar = 'A';

        // Max chars available for the situation preview:
        // "#N [P1] S " → 2 + 1 + 1 + 2 + 1 + 1 = 8, leaving 12 for situation
        const situPreview = truncate(
          msg.brief.situation,
          LCD_LINE_WIDTH - 9,
        );
        const rowText = `${statusChar}${num} [${badge}] ${situPreview}`;

        return (
          <div
            key={msg.messageId}
            role="listitem"
            aria-current={isActive ? 'true' : undefined}
          >
            <LcdLine
              text={truncate(rowText, LCD_LINE_WIDTH)}
              active={isActive}
            />
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Detail screen
// ---------------------------------------------------------------------------

/** How many LCD lines fit in the detail view pager (excluding the status bar). */
const DETAIL_LINES_PER_PAGE = 7;

interface DetailScreenProps {
  readonly message: UiMessage;
  /** 0-based page index within the SBAR content. */
  readonly page: number;
  readonly totalPages: number;
}

function DetailScreen({
  message,
  page,
  totalPages,
}: DetailScreenProps): React.JSX.Element {
  const allLines = sbarLines(message.brief, message);
  const start = page * DETAIL_LINES_PER_PAGE;
  const pageLines = allLines.slice(start, start + DETAIL_LINES_PER_PAGE);

  // Pad to full height so the status bar stays anchored.
  while (pageLines.length < DETAIL_LINES_PER_PAGE) {
    pageLines.push('');
  }

  const pgIndicator = `PG ${(page + 1).toString()}/${totalPages.toString()}`;
  const pgLabel = truncate(
    `${pgIndicator} ${tierLabel(message.brief.severity)}`,
    LCD_LINE_WIDTH,
  );

  return (
    <div className="lcd-screen lcd-screen--detail" role="article" aria-label="Message detail">
      {pageLines.map((line, idx) => {
        const isSeparator = line === '--------------------';
        const isLabel =
          line === 'SITU:' ||
          line === 'BKGD:' ||
          line === 'ASMT:' ||
          line === 'RCMD:';
        return (
          <LcdLine
            key={idx}
            text={line}
            separator={isSeparator}
            label={isLabel}
          />
        );
      })}
      <LcdLine text="--------------------" separator />
      <LcdLine text={pgLabel} label />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface DotMatrixLcdProps {
  /** Optional extra CSS class added to the outermost wrapper element. */
  readonly className?: string;
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

/**
 * DotMatrixLcd — the full LCD display area.
 *
 * Reads all data from the pager store (via usePager()) so the display is
 * always in sync. Must be rendered inside PagerProvider.
 *
 * The Backlight overlay wraps the content so the EL-green tint is derived
 * from a single source of truth (state.backlight in the store).
 */
export function DotMatrixLcd({ className }: DotMatrixLcdProps): React.JSX.Element {
  const { state, dispatch } = usePager();
  const { messages, activeMessageIndex, currentScreen } = state;

  // ── Detail-screen pagination state ────────────────────────────────────
  // Track the current detail page locally; reset when the active message
  // or screen changes so "PG 1/3" always starts from the first page.
  const [detailPage, setDetailPage] = React.useState(0);
  const prevScreenRef = React.useRef(currentScreen);
  const prevIndexRef = React.useRef(activeMessageIndex);

  React.useEffect(() => {
    if (
      prevScreenRef.current !== currentScreen ||
      prevIndexRef.current !== activeMessageIndex
    ) {
      setDetailPage(0);
      prevScreenRef.current = currentScreen;
      prevIndexRef.current = activeMessageIndex;
    }
  }, [currentScreen, activeMessageIndex]);

  // Compute total pages for the active message.
  const activeMessage = messages[activeMessageIndex] ?? null;
  const allDetailLines =
    activeMessage !== null ? sbarLines(activeMessage.brief, activeMessage) : [];
  const totalDetailPages = Math.max(
    1,
    Math.ceil(allDetailLines.length / DETAIL_LINES_PER_PAGE),
  );

  // ── Keyboard navigation ────────────────────────────────────────────────
  // Arrow keys page through the detail view when it is active.
  // Escape returns to the list view when in detail mode.
  const handleKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>): void => {
      if (currentScreen === 'detail') {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          setDetailPage((p) => Math.min(p + 1, totalDetailPages - 1));
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          setDetailPage((p) => Math.max(p - 1, 0));
        } else if (e.key === 'Escape') {
          e.preventDefault();
          dispatch({ type: 'READ' }); // Toggle back to list
        }
      }
      if (currentScreen === 'list' && e.key === 'Enter') {
        e.preventDefault();
        dispatch({ type: 'READ' });
      }
    },
    [currentScreen, totalDetailPages, dispatch],
  );

  const wrapperClass = className !== undefined
    ? `dot-matrix-lcd ${className}`
    : 'dot-matrix-lcd';

  // ── Render ─────────────────────────────────────────────────────────────
  const screenContent = ((): React.ReactNode => {
    switch (currentScreen) {
      case 'list':
        return (
          <ListScreen
            messages={messages}
            activeIndex={activeMessageIndex}
          />
        );
      case 'detail':
        if (activeMessage === null) {
          // No message selected — fall back to the list.
          return (
            <ListScreen
              messages={messages}
              activeIndex={activeMessageIndex}
            />
          );
        }
        return (
          <DetailScreen
            message={activeMessage}
            page={detailPage}
            totalPages={totalDetailPages}
          />
        );
      case 'inspector':
        return <BitstreamInspector />;
      default: {
        // Exhaustive switch — TypeScript narrows to `never` here.
        const _exhaustive: never = currentScreen;
        return _exhaustive;
      }
    }
  })();

  return (
    <div
      className={wrapperClass}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      role="region"
      aria-label="Dot matrix LCD"
      aria-live="polite"
    >
      <Backlight>
        {screenContent}
      </Backlight>
    </div>
  );
}

export default DotMatrixLcd;
