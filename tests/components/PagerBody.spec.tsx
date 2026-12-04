/**
 * PagerBody component tests.
 *
 * Tests the outer hardware chassis: brand/model header, LCD area,
 * button grid, and proper slot rendering for lcdContent and buttonContent.
 *
 * PagerBody is store-agnostic — no PagerProvider required.
 */

import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { PagerBody } from '../../src/components/PagerBody';

describe('PagerBody', () => {
  it('renders without crashing when no props are supplied', () => {
    const { container } = render(<PagerBody />);
    expect(container.querySelector('.pager-body')).toBeInTheDocument();
  });

  it('has role="main" and aria-label="PagerGhost device"', () => {
    render(<PagerBody />);
    expect(
      screen.getByRole('main', { name: 'PagerGhost device' }),
    ).toBeInTheDocument();
  });

  it('renders brand text "PagerGhost" in the DOM', () => {
    render(<PagerBody />);
    expect(screen.getByText('PagerGhost')).toBeInTheDocument();
  });

  it('renders model text "PG-2600" in the DOM', () => {
    render(<PagerBody />);
    expect(screen.getByText('PG-2600')).toBeInTheDocument();
  });

  it('renders lcdContent inside the LCD area region', () => {
    render(
      <PagerBody
        lcdContent={<div data-testid="lcd-slot">TEST LCD</div>}
      />,
    );

    const lcdArea = screen.getByRole('region', { name: 'LCD display' });
    const slot = within(lcdArea).getByTestId('lcd-slot');
    expect(slot).toBeInTheDocument();
    expect(slot).toHaveTextContent('TEST LCD');
  });

  it('renders buttonContent inside the button grid toolbar', () => {
    render(
      <PagerBody
        buttonContent={<button data-testid="btn-slot">READ</button>}
      />,
    );

    const toolbar = screen.getByRole('toolbar', { name: 'Pager controls' });
    const btn = within(toolbar).getByTestId('btn-slot');
    expect(btn).toBeInTheDocument();
    expect(btn).toHaveTextContent('READ');
  });

  it('applies className prop to the chassis element', () => {
    const { container } = render(<PagerBody className="custom-chassis" />);
    const chassis = container.querySelector('.pager-body');
    expect(chassis).toHaveClass('pager-body');
    expect(chassis).toHaveClass('custom-chassis');
  });

  it('renders the LCD area with role="region" and aria-label="LCD display"', () => {
    render(<PagerBody />);
    expect(
      screen.getByRole('region', { name: 'LCD display' }),
    ).toBeInTheDocument();
  });

  it('renders the button grid with role="toolbar" and aria-label="Pager controls"', () => {
    render(<PagerBody />);
    expect(
      screen.getByRole('toolbar', { name: 'Pager controls' }),
    ).toBeInTheDocument();
  });

  it('renders both lcdContent and buttonContent independently', () => {
    render(
      <PagerBody
        lcdContent={<span data-testid="lcd">LCD</span>}
        buttonContent={<span data-testid="btns">BTNS</span>}
      />,
    );
    expect(screen.getByTestId('lcd')).toBeInTheDocument();
    expect(screen.getByTestId('btns')).toBeInTheDocument();
  });
});
