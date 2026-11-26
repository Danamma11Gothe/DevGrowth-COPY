import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/types/action-result";

/**
 * After a server action changes data, tell Next.js which pages are now stale.
 *
 * Our pages read the session cookie, so they are always rendered fresh on the
 * server. What revalidatePath really does here is clear the BROWSER's router
 * cache for those URLs and, for the page the user is on, send the updated
 * page back in the same response as the action result.
 *
 * The same feature lives at /admin/..., /developer/... and /reviewer/..., so we
 * revalidate the sub-path in every role area (unknown paths are harmless).
 */
const AREAS = ["admin", "developer", "reviewer"] as const;

export function revalidateAreas(...subPaths: string[]): void {
  for (const area of AREAS) {
    for (const subPath of subPaths) {
      revalidatePath(`/${area}${subPath}`);
    }
  }
}

/** Revalidate only when the action succeeded. Returns the result unchanged. */
export function revalidateOnSuccess<T>(
  result: ActionResult<T>,
  paths: (data: T) => string[]
): ActionResult<T> {
  if (result.success) revalidateAreas(...paths(result.data));
  return result;
}
