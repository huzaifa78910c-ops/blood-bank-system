import { describe, expect, it } from 'vitest';
import { firstName } from './names';

describe('firstName', () => {
  it('skips titles', () => {
    expect(firstName('Dr. Ayesha Siddiqui')).toBe('Ayesha');
    expect(firstName('Mr Ali Khan')).toBe('Ali');
  });
  it('keeps plain names', () => {
    expect(firstName('Sara Ahmed')).toBe('Sara');
    expect(firstName('Dr.')).toBe('Dr.');
  });
});
