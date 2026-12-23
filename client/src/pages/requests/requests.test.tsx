/** M4 client tests: availability result wording (FR-10, UC-07 2a). */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AvailabilityResult } from './AvailabilityResult';
import type { Availability } from './types';

const base: Availability = {
  bloodGroup: 'A+',
  unitsWanted: 2,
  exactUnits: 1,
  totalCompatibleUnits: 3,
  nearestExpiry: '2026-12-20',
  sufficient: true,
  groups: [
    { bloodGroup: 'A+', exactMatch: true, availableUnits: 1, nearestExpiry: '2026-12-20' },
    { bloodGroup: 'O-', exactMatch: false, availableUnits: 2, nearestExpiry: '2026-12-22' },
  ],
};

describe('AvailabilityResult', () => {
  it('shows Available with compatible groups, exact match first', () => {
    render(<AvailabilityResult result={base} />);
    expect(screen.getByText('Available')).toBeInTheDocument();
    expect(screen.getByText(/3 compatible unit\(s\) for A\+ \(1 exact match\)/)).toBeInTheDocument();
    expect(screen.getByText('exact match')).toBeInTheDocument();
  });

  it('shows Not available when no compatible unit exists', () => {
    render(<AvailabilityResult result={{ ...base, exactUnits: 0, totalCompatibleUnits: 0, sufficient: false, nearestExpiry: null }} compact />);
    expect(screen.getByText('Not available')).toBeInTheDocument();
    expect(screen.getByText(/blood bank staff will be alerted/i)).toBeInTheDocument();
  });

  it('shows Not enough stock when some but too few units exist', () => {
    render(<AvailabilityResult result={{ ...base, unitsWanted: 5, sufficient: false }} compact />);
    expect(screen.getByText('Not enough stock')).toBeInTheDocument();
  });
});
