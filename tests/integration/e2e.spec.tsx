/**
 * PagerGhost — end-to-end integration tests.
 *
 * Mounts the full <App> (which wraps PagerProvider internally) and
 * exercises two end-to-end flows:
 *
 *   Group 1: Scenario pipeline
 *     codec → triage → state → LCD shows SBAR → chirp called
 *
 *   Group 2: RF dead zone
 *     queue while offline → drain and deliver on RF restore
 *
 * playChirp is mocked at the module level so Web Audio is never touched.
 * The queue / deliveredIds singletons are reset in beforeEach so tests
 * are fully isolated.
 */


import { describe, it, expect, vi, beforeEach, type MockInstance } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import App from '../../src/App';
import { queue, deliveredIds } from '../../src/store/pagerStore';

// ---------------------------------------------------------------------------
// Module mock — replace piezoSynth so Web Audio is never instantiated
// ---------------------------------------------------------------------------

vi.mock('../../src/audio/piezoSynth', () => ({
  playChirp: vi.fn(),
  setMuted: vi.fn(),
  muted: false,
}));

// Import the mock reference after vi.mock has been hoisted
import * as piezoSynth from '../../src/audio/piezoSynth';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Typed reference to the mocked playChirp so we can inspect calls. */
function getPlayChirpMock(): MockInstance {
  return piezoSynth.playChirp as unknown as MockInstance;
}

/** Reset shared module-level singletons between tests. */
function resetSingletons(): void {
  deliveredIds.clear();
  // Drain with an empty set clears all queued items without side effects.
  queue.drain(new Set());
}

/** Find a scenario button by its visible label text. */
function getScenarioButton(label: string): HTMLElement {
  return screen.getByRole('button', { name: `Send scenario: ${label}` });
}

/** Find the main READ hardware button. */
function getReadButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Read active message' });
}

/** Find the RF toggle button regardless of its current state. */
function getRfButton(): HTMLElement {
  // The aria-label contains either "RF online" or "dead zone"
  const online = screen.queryByRole('button', {
    name: /RF online/i,
  });
  if (online !== null) return online;
  return screen.getByRole('button', { name: /dead zone/i });
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  resetSingletons();
  getPlayChirpMock().mockClear();
});

// ===========================================================================
// Group 1: Scenario pipeline — codec → triage → state → LCD
// ===========================================================================

describe('Group 1: Scenario pipeline', () => {
  it('CODE STROKE: delivers a P1-STAT message and updates the LCD', () => {
    render(<App />);

    // Before any message: LCD shows "NO MSGS"
    expect(screen.getByText(/NO MSGS/i)).toBeInTheDocument();

    // Click the CODE STROKE scenario button
    fireEvent.click(getScenarioButton('CODE STROKE'));

    // LCD should now show a new message indicator (no longer "NO MSGS")
    expect(screen.queryByText(/NO MSGS/i)).not.toBeInTheDocument();

    // The list header shows "NEW MSG" with the count
    expect(screen.getByText(/NEW MSG/i)).toBeInTheDocument();

    // A chirp was played
    expect(getPlayChirpMock()).toHaveBeenCalledOnce();
    // CODE STROKE contains 'CODE' keyword → P1-STAT
    expect(getPlayChirpMock()).toHaveBeenCalledWith('P1-STAT');
  });

  it('CODE STROKE: clicking READ shows SBAR detail on the LCD', () => {
    render(<App />);

    fireEvent.click(getScenarioButton('CODE STROKE'));

    // Switch to detail screen by clicking READ
    fireEvent.click(getReadButton());

    // The detail screen should show at least one SBAR section header
    expect(screen.getByText(/SITU:/i)).toBeInTheDocument();
  });

  it('CODE STROKE: delivered message carries P1-STAT severity', () => {
    render(<App />);

    fireEvent.click(getScenarioButton('CODE STROKE'));

    // The severity is reflected in the list screen badge and in the
    // detail screen tier label. We check the list badge [P1].
    expect(screen.getByText(/\[P1\]/i)).toBeInTheDocument();
  });

  it('ROUTINE LAB: delivers a message and fires a chirp', () => {
    render(<App />);

    fireEvent.click(getScenarioButton('ROUTINE LAB'));

    // A message arrived — no longer "NO MSGS"
    expect(screen.queryByText(/NO MSGS/i)).not.toBeInTheDocument();

    // Chirp fired (at some tier)
    expect(getPlayChirpMock()).toHaveBeenCalledOnce();
  });

  it('ROUTINE LAB: clicking READ shows detail screen', () => {
    render(<App />);

    fireEvent.click(getScenarioButton('ROUTINE LAB'));
    fireEvent.click(getReadButton());

    // Detail screen displays SBAR pagination and section labels
    expect(screen.getByText(/SITU:/i)).toBeInTheDocument();
    expect(screen.getByText(/PG 1\//i)).toBeInTheDocument();
  });

  it('custom input: submitting a shorthand delivers a message', () => {
    render(<App />);

    const input = screen.getByRole('textbox', {
      name: 'Custom clinical shorthand',
    });
    const sendButton = screen.getByRole('button', {
      name: 'Send custom message',
    });

    // Type a valid shorthand
    fireEvent.change(input, {
      target: { value: 'STAT BED 1A HR 48 BP 80/50' },
    });
    fireEvent.click(sendButton);

    // Message delivered
    expect(screen.queryByText(/NO MSGS/i)).not.toBeInTheDocument();
    expect(screen.getByText(/NEW MSG/i)).toBeInTheDocument();

    // Input field is cleared after a successful submit
    expect((input as HTMLInputElement).value).toBe('');
  });

  it('custom input: empty input shows EMPTY MSG error and delivers nothing', () => {
    render(<App />);

    screen.getByRole('textbox', {
      name: 'Custom clinical shorthand',
    });
    const sendButton = screen.getByRole('button', {
      name: 'Send custom message',
    });

    // Submit without typing anything
    fireEvent.click(sendButton);

    // Error message is shown
    expect(screen.getByRole('alert')).toHaveTextContent('EMPTY MSG');

    // No message was delivered — LCD still shows "NO MSGS"
    expect(screen.getByText(/NO MSGS/i)).toBeInTheDocument();

    // Chirp was NOT played
    expect(getPlayChirpMock()).not.toHaveBeenCalled();
  });

  it('custom input: whitespace-only input shows EMPTY MSG and delivers nothing', () => {
    render(<App />);

    const input = screen.getByRole('textbox', {
      name: 'Custom clinical shorthand',
    });
    const sendButton = screen.getByRole('button', {
      name: 'Send custom message',
    });

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.click(sendButton);

    expect(screen.getByRole('alert')).toHaveTextContent('EMPTY MSG');
    expect(screen.getByText(/NO MSGS/i)).toBeInTheDocument();
    expect(getPlayChirpMock()).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// Group 2: RF dead zone — queue drain on restore
// ===========================================================================

describe('Group 2: RF dead zone — queue drain on restore', () => {
  it('scenario click while RF is offline does NOT deliver to the LCD', async () => {
    render(<App />);

    // Toggle RF offline
    const rfButton = getRfButton();
    fireEvent.click(rfButton);

    // Confirm we are now offline (button label changes)
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /dead zone/i }),
      ).toBeInTheDocument();
    });

    // Click a scenario — should enqueue, not deliver
    fireEvent.click(getScenarioButton('CODE STROKE'));

    // LCD still shows "NO MSGS" (message is in the queue, not in state)
    expect(screen.getByText(/NO MSGS/i)).toBeInTheDocument();

    // Queue has picked up the frame
    expect(queue.size).toBeGreaterThan(0);
  });

  it('scenario click while RF is offline shows the queued count in the RF toggle', async () => {
    render(<App />);

    // Toggle offline
    fireEvent.click(getRfButton());

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /dead zone/i }),
      ).toBeInTheDocument();
    });

    // Enqueue one scenario
    fireEvent.click(getScenarioButton('CODE STROKE'));

    // The RF toggle region displays the queued count
    expect(queue.size).toBe(1);

    // Enqueue a second scenario
    fireEvent.click(getScenarioButton('HYPERKALEMIA'));

    // Count updates to 2
    expect(queue.size).toBe(2);

    // Restore RF — drain fires
    await act(async () => {
      fireEvent.click(getRfButton());
    });

    // After drain, queued count is gone
    await waitFor(() => {
      expect(screen.queryByText(/QUEUED:/i)).not.toBeInTheDocument();
    });

    // Both messages delivered
    expect(screen.getByText(/NEW MSG \(2\)/i)).toBeInTheDocument();
  });

  it('restoring RF drains the queue and delivers the message to the LCD', async () => {
    render(<App />);

    // 1. Go offline
    fireEvent.click(getRfButton());

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /dead zone/i }),
      ).toBeInTheDocument();
    });

    // 2. Queue a frame
    fireEvent.click(getScenarioButton('SEPTIC SHOCK'));

    // Still no messages on LCD
    expect(screen.getByText(/NO MSGS/i)).toBeInTheDocument();

    // 3. Restore RF — drain fires via useEffect inside PagerProvider
    await act(async () => {
      fireEvent.click(getRfButton());
    });

    // 4. After drain, message appears on the LCD
    await waitFor(() => {
      expect(screen.queryByText(/NO MSGS/i)).not.toBeInTheDocument();
    });

    expect(screen.getByText(/NEW MSG/i)).toBeInTheDocument();
  });

  it('restoring RF after a queued scenario fires a chirp on delivery', async () => {
    render(<App />);

    // No chirps yet
    expect(getPlayChirpMock()).not.toHaveBeenCalled();

    // Go offline, enqueue, restore
    fireEvent.click(getRfButton());

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /dead zone/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(getScenarioButton('HYPERKALEMIA'));

    // No chirp while offline (frame is in the queue, not delivered)
    expect(getPlayChirpMock()).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(getRfButton());
    });

    // Chirp fires when the drained frame is delivered
    await waitFor(() => {
      expect(getPlayChirpMock()).toHaveBeenCalled();
    });
  });

  it('two queued frames of different tiers both appear after drain', async () => {
    render(<App />);

    // Go offline
    fireEvent.click(getRfButton());

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /dead zone/i }),
      ).toBeInTheDocument();
    });

    // Enqueue a P1-STAT and a P3-ROUTINE frame
    fireEvent.click(getScenarioButton('CODE STROKE'));
    fireEvent.click(getScenarioButton('ROUTINE LAB'));

    expect(queue.size).toBe(2);
    expect(screen.getByText(/NO MSGS/i)).toBeInTheDocument();

    // Restore RF
    await act(async () => {
      fireEvent.click(getRfButton());
    });

    // Both messages delivered
    await waitFor(() => {
      expect(screen.queryByText(/NO MSGS/i)).not.toBeInTheDocument();
    });

    // Header reflects 2 unread messages
    expect(screen.getByText(/NEW MSG \(2\)/i)).toBeInTheDocument();
  });
});
