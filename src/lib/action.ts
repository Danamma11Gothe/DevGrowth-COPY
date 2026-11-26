import { z } from "zod";
import type { ActionResult } from "@/types/action-result";
import { AppError, toUserMessage } from "@/lib/errors";

/**
 * Shared body of every server action (AFTER the auth guard has run):
 *   1. validate `input` with the Zod schema (server-side, never trust the client)
 *   2. call the service with the clean, typed data
 *   3. wrap the outcome in an ActionResult
 *
 * The auth guard must be called BEFORE this helper, outside of any try/catch,
 * because guards use Next.js `redirect()`, which works by throwing.
 */
export async function handleAction<Schema extends z.ZodType, T>(
  schema: Schema,
  input: unknown,
  run: (data: z.output<Schema>) => Promise<T>
): Promise<ActionResult<T>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<
        string,
        string[] | undefined
      >,
    };
  }

  return runAction(() => run(parsed.data));
}

/** For actions without input: run the service and wrap the outcome. */
export async function runAction<T>(run: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { success: true, data: await run() };
  } catch (error) {
    if (error instanceof AppError && error.fieldErrors) {
      return { success: false, error: error.message, fieldErrors: error.fieldErrors };
    }
    return { success: false, error: toUserMessage(error) };
  }
}
