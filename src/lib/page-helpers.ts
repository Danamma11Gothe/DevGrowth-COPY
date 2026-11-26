import { notFound } from "next/navigation";
import { AppError } from "@/lib/errors";

/**
 * For Server Component pages: run a service call, and turn a "not found"
 * AppError into Next's 404 page. Records the user may not see also throw
 * "not found" in the services, so both cases look identical (D1/D6).
 * Any other error is re-thrown and shown by the area's error.tsx.
 */
export async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  }
}

/** Route params / ids are short opaque strings; anything else is a 404. */
export function assertIdParam(value: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) notFound();
  return value;
}
