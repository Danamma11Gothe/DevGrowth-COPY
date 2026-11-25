/**
 * The shape every server action returns.
 *
 * - success: true  -> `data` holds the result.
 * - success: false -> `error` is a human-friendly message; `fieldErrors`
 *   (optional) maps form field names to their validation messages.
 */
export type FieldErrors = Record<string, string[] | undefined>;

export type ActionResult<T> =
  | { success: true; data: T }
  | { success: false; error: string; fieldErrors?: FieldErrors };
