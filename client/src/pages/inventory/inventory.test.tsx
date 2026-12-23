/** M3 client tests: stock cards with shortage flag, and expiry wording. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { StockGrid } from './StockGrid';
import { expiryText } from './UnitStatusBadge';
import type { StockRow } from './types';

const row = (bloodGroup: StockRow['bloodGroup'], availableUnits: number, minStockLevel: number, expiringSoon = 0): StockRow => ({
  bloodGroup,
  availableUnits,
  availableVolumeMl: availableUnits * 450,
  nearestExpiry: availableUnits ? '2026-12-20' : null,
  expiringSoon,
  minStockLevel,
  shortage: availableUnits < minStockLevel,
});

describe('StockGrid', () => {
  it('shows units per group, a shortage badge below the minimum, and expiring counts', () => {
    const onSelect = vi.fn();
    render(<StockGrid rows={[row('A+', 12, 5, 2), row('O-', 1, 5)]} alertDays={7} onSelect={onSelect} />);
    expect(screen.getByRole('button', { name: /^A\+\s*12 units/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^O-\s*Shortage\s*1 units/ })).toBeInTheDocument();
    expect(screen.getAllByText('Shortage')).toHaveLength(1);
    expect(screen.getByText('2 expiring within 7 days')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^O-\s*Shortage\s*1 units/ }));
    expect(onSelect).toHaveBeenCalledWith('O-');
  });
});

describe('expiryText', () => {
  it('describes days to expiry', () => {
    expect(expiryText(0)).toBe('today');
    expect(expiryText(1)).toBe('in 1 day');
    expect(expiryText(5)).toBe('in 5 days');
    expect(expiryText(-2)).toBe('2 days ago');
  });
});
