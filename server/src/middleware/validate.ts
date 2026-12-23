/**
 * Parses request input with a Zod schema. Invalid input throws a ZodError,
 * which the error handler turns into a 400 with one message per field.
 */
import type { ZodType } from 'zod';
import { AppError } from '../lib/errors.js';

export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  return schema.parse(body ?? {});
}

export function parseQuery<T>(schema: ZodType<T>, query: unknown): T {
  return schema.parse(query ?? {});
}

export function parseId(value: unknown, name = 'id'): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw AppError.badRequest(`Invalid ${name}.`);
  return id;
}
