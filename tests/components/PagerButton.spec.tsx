/**
 * PagerButton component tests.
 *
 * Tests tactile hardware button behavior: label rendering, click handler,
 * pressed/released CSS states, disabled behavior, active indicator dot,
 * keyboard operability (Enter / Space), variant classes, and ariaLabel.
 *
 * PagerButton calls AudioContext internally for click feedback. The
 * context is mocked globally so tests run cleanly in jsdom.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PagerButton } from '../../src/components/PagerButton';

// ---------------------------------------------------------------------------
// Web Audio mock — PagerButton plays a click tick on activation
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.stubGlobal(
    'AudioContext',
    vi.fn(() => ({
      state: 'running' as AudioContextState,
      currentTime: 0,
      sampleRate: 44100,
      destination: {} as AudioDestinationNode,
      createBuffer: vi.fn(() => ({
        getChannelData: vi.fn(() => new Float32Array(88)),
      })),
      createBufferSource: vi.fn(() => ({
        buffer: null as AudioBuffer | null,
        connect: vi.fn(),
        start: vi.fn(),
      })),
      createGain: vi.fn(() => ({
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      })),
      resume: vi.fn(() => Promise.resolve()),
    })),
  );
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PagerButton', () => {
  it('renders label text inside .pager-btn__label', () => {
    const { container } = render(
      <PagerButton label="READ" onClick={() => undefined} />,
    );
    const labelSpan = container.querySelector('.pager-btn__label');
    expect(labelSpan).toBeInTheDocument();
    expect(labelSpan).toHaveTextContent('READ');
  });

  it('default state has class pager-btn--released, not pager-btn--pressed', () => {
    const { container } = render(
      <PagerButton label="READ" onClick={() => undefined} />,
    );
    const btn = container.querySelector('.pager-btn');
    expect(btn).toHaveClass('pager-btn--released');
    expect(btn).not.toHaveClass('pager-btn--pressed');
  });

  it('calls onClick when the button is clicked', () => {
    const handler = vi.fn();
    render(<PagerButton label="ACK" onClick={handler} />);
    fireEvent.click(screen.getByRole('button', { name: 'ACK' }));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('calls onClick on keyboard Enter keydown + keyup', () => {
    const handler = vi.fn();
    render(<PagerButton label="READ" onClick={handler} />);
    const btn = screen.getByRole('button', { name: 'READ' });
    fireEvent.keyDown(btn, { key: 'Enter' });
    fireEvent.keyUp(btn, { key: 'Enter' });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('calls onClick on Space keydown + keyup', () => {
    const handler = vi.fn();
    render(<PagerButton label="ACK" onClick={handler} />);
    const btn = screen.getByRole('button', { name: 'ACK' });
    fireEvent.keyDown(btn, { key: ' ' });
    fireEvent.keyUp(btn, { key: ' ' });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('applies pager-btn--pressed on pointerdown, removes on pointerup', () => {
    const { container } = render(
      <PagerButton label="NEXT" onClick={() => undefined} />,
    );
    const btn = container.querySelector('.pager-btn') as HTMLElement;
    fireEvent.pointerDown(btn, { pointerId: 1 });
    expect(btn).toHaveClass('pager-btn--pressed');
    expect(btn).not.toHaveClass('pager-btn--released');
    fireEvent.pointerUp(btn, { pointerId: 1 });
    expect(btn).toHaveClass('pager-btn--released');
    expect(btn).not.toHaveClass('pager-btn--pressed');
  });

  it('applies pager-btn--pressed on keydown Enter, releases on keyup', () => {
    const { container } = render(
      <PagerButton label="READ" onClick={() => undefined} />,
    );
    const btn = container.querySelector('.pager-btn') as HTMLElement;
    fireEvent.keyDown(btn, { key: 'Enter' });
    expect(btn).toHaveClass('pager-btn--pressed');
    fireEvent.keyUp(btn, { key: 'Enter' });
    expect(btn).toHaveClass('pager-btn--released');
  });

  it('disabled=true: button has disabled attribute', () => {
    render(<PagerButton label="ACK" onClick={() => undefined} disabled />);
    expect(screen.getByRole('button', { name: 'ACK' })).toBeDisabled();
  });

  it('disabled=true: onClick is NOT called on click', () => {
    const handler = vi.fn();
    render(<PagerButton label="ACK" onClick={handler} disabled />);
    fireEvent.click(screen.getByRole('button', { name: 'ACK' }));
    expect(handler).not.toHaveBeenCalled();
  });

  it('disabled=true: onClick is NOT called on Enter', () => {
    const handler = vi.fn();
    render(<PagerButton label="READ" onClick={handler} disabled />);
    const btn = screen.getByRole('button', { name: 'READ' });
    fireEvent.keyDown(btn, { key: 'Enter' });
    fireEvent.keyUp(btn, { key: 'Enter' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('disabled=true: has class pager-btn--disabled', () => {
    const { container } = render(
      <PagerButton label="READ" onClick={() => undefined} disabled />,
    );
    expect(container.querySelector('.pager-btn')).toHaveClass('pager-btn--disabled');
  });

  it('active=true: aria-pressed is "true"', () => {
    render(<PagerButton label="MUTE" onClick={() => undefined} active />);
    expect(screen.getByRole('button', { name: 'MUTE' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('active=false (default): aria-pressed is "false"', () => {
    render(<PagerButton label="MUTE" onClick={() => undefined} />);
    expect(screen.getByRole('button', { name: 'MUTE' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('active=true: indicator span .pager-btn__indicator is present', () => {
    const { container } = render(
      <PagerButton label="MUTE" onClick={() => undefined} active />,
    );
    expect(container.querySelector('.pager-btn__indicator')).toBeInTheDocument();
  });

  it('active=false: indicator span .pager-btn__indicator is NOT present', () => {
    const { container } = render(
      <PagerButton label="MUTE" onClick={() => undefined} />,
    );
    expect(
      container.querySelector('.pager-btn__indicator'),
    ).not.toBeInTheDocument();
  });

  it('variant="danger": has class pager-btn--danger', () => {
    const { container } = render(
      <PagerButton label="ESCALATE" onClick={() => undefined} variant="danger" />,
    );
    expect(container.querySelector('.pager-btn')).toHaveClass('pager-btn--danger');
  });

  it('variant="mute": has class pager-btn--mute', () => {
    const { container } = render(
      <PagerButton label="MUTE" onClick={() => undefined} variant="mute" />,
    );
    expect(container.querySelector('.pager-btn')).toHaveClass('pager-btn--mute');
  });

  it('default variant: has class pager-btn--default', () => {
    const { container } = render(
      <PagerButton label="READ" onClick={() => undefined} />,
    );
    expect(container.querySelector('.pager-btn')).toHaveClass('pager-btn--default');
  });

  it('ariaLabel prop overrides default accessible name', () => {
    render(
      <PagerButton
        label="READ"
        onClick={() => undefined}
        ariaLabel="Open latest message"
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Open latest message' }),
    ).toBeInTheDocument();
    // The default label alone should NOT match the accessible name
    expect(
      screen.queryByRole('button', { name: 'READ' }),
    ).not.toBeInTheDocument();
  });
});
