/**
 * Backlight component tests.
 *
 * The component reads state.backlight from the pager store, so all tests
 * wrap in PagerProvider. A small BacklightWrapper component exposes a
 * dispatch button so tests can toggle the backlight after mount.
 */

import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Backlight } from '../../src/components/Backlight';
import { PagerProvider, usePager } from '../../src/store/pagerStore';

// ---------------------------------------------------------------------------
// Test wrappers
// ---------------------------------------------------------------------------

/**
 * Renders Backlight with a child and a toggle button that dispatches
 * TOGGLE_BACKLIGHT so tests can flip the state after render.
 */
function BacklightWrapper(): React.JSX.Element {
  const { dispatch } = usePager();
  return (
    <>
      <Backlight>
        <div data-testid="child" />
      </Backlight>
      <button
        type="button"
        onClick={() => dispatch({ type: 'TOGGLE_BACKLIGHT' })}
        data-testid="toggle-btn"
      >
        TOGGLE
      </button>
    </>
  );
}

function renderBacklight(): ReturnType<typeof render> {
  return render(
    <PagerProvider>
      <BacklightWrapper />
    </PagerProvider>,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Backlight', () => {
  it('renders children inside the backlight wrapper', () => {
    renderBacklight();
    expect(screen.getByTestId('child')).toBeInTheDocument();
  });

  it('overlay has data-backlight="on" when backlight is true (initial state)', () => {
    const { container } = renderBacklight();
    const overlay = container.querySelector('[data-backlight="on"]');
    expect(overlay).toBeInTheDocument();
  });

  it('overlay has class backlight__overlay--on when backlight is true', () => {
    const { container } = renderBacklight();
    const overlay = container.querySelector('.backlight__overlay--on');
    expect(overlay).toBeInTheDocument();
  });

  it('overlay does NOT have class backlight__overlay--off when backlight is true', () => {
    const { container } = renderBacklight();
    const offOverlay = container.querySelector('.backlight__overlay--off');
    expect(offOverlay).not.toBeInTheDocument();
  });

  it('after TOGGLE_BACKLIGHT dispatch, overlay has data-backlight="off"', () => {
    const { container } = renderBacklight();

    fireEvent.click(screen.getByTestId('toggle-btn'));

    const overlay = container.querySelector('[data-backlight="off"]');
    expect(overlay).toBeInTheDocument();
  });

  it('after TOGGLE_BACKLIGHT dispatch, overlay has class backlight__overlay--off', () => {
    const { container } = renderBacklight();

    fireEvent.click(screen.getByTestId('toggle-btn'));

    const overlay = container.querySelector('.backlight__overlay--off');
    expect(overlay).toBeInTheDocument();
  });

  it('after TOGGLE_BACKLIGHT dispatch, overlay does NOT have class backlight__overlay--on', () => {
    const { container } = renderBacklight();

    fireEvent.click(screen.getByTestId('toggle-btn'));

    const onOverlay = container.querySelector('.backlight__overlay--on');
    expect(onOverlay).not.toBeInTheDocument();
  });

  it('toggling twice restores the on state', () => {
    const { container } = renderBacklight();
    const btn = screen.getByTestId('toggle-btn');

    fireEvent.click(btn); // off
    fireEvent.click(btn); // on again

    const overlay = container.querySelector('[data-backlight="on"]');
    expect(overlay).toBeInTheDocument();
  });

  it('overlay is aria-hidden so it does not interfere with screen readers', () => {
    const { container } = renderBacklight();
    const overlay = container.querySelector('.backlight__overlay');
    expect(overlay).toHaveAttribute('aria-hidden', 'true');
  });
});
