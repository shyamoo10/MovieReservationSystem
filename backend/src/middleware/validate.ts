import { z } from 'zod';
import { ApiError, type FieldErrors } from '../errors.js';

/**
 * Validate input with a zod schema. On failure throw a 400 VALIDATION error
 * with a `fields` map: { field: "First problem found for this field." }.
 */
export function parseInput<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
  message = 'Check the highlighted fields.',
): z.infer<Schema> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const fields: FieldErrors = {};
  for (const issue of result.error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_';
    if (!(key in fields)) fields[key] = issue.message;
  }
  throw ApiError.validation(fields, message);
}
