/**
 * Form helpers: run a shared Zod schema on the client and turn its issues
 * (or a server ApiError) into { fieldName: message } for inline errors.
 */
import type { ZodType } from 'zod';
import { ApiError } from '../api/client';

export type FieldErrors = Record<string, string>;

export function validate<T>(schema: ZodType<T>, values: unknown): { data?: T; errors: FieldErrors } {
  const result = schema.safeParse(values);
  if (result.success) return { data: result.data, errors: {} };
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_form';
    if (!errors[key]) errors[key] = issue.message;
  }
  return { errors };
}

/** Splits an API error into per-field errors and a general message. */
export function fromApiError(err: unknown): { fields: FieldErrors; message: string } {
  if (err instanceof ApiError) return { fields: err.fieldErrors, message: err.message };
  return { fields: {}, message: 'Something went wrong. Please try again.' };
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
