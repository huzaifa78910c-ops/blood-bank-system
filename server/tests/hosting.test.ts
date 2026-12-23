/**
 * Hosting helpers: the "Name <address>" parser used by the Brevo email driver.
 */
import { describe, expect, it } from 'vitest';
import { parseMailbox } from '../src/lib/mailer.js';

describe('parseMailbox', () => {
  it('splits a display name and address', () => {
    expect(parseMailbox('Blood Bank <no-reply@example.com>')).toEqual({ name: 'Blood Bank', email: 'no-reply@example.com' });
  });
  it('handles quoted names', () => {
    expect(parseMailbox('"City Blood Bank" <bank@example.com>')).toEqual({ name: 'City Blood Bank', email: 'bank@example.com' });
  });
  it('accepts a bare address', () => {
    expect(parseMailbox('bank@example.com')).toEqual({ email: 'bank@example.com' });
  });
});
