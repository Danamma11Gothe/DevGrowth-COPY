import { Prisma } from "@prisma/client";

export type AppErrorCode = "NOT_FOUND" | "FORBIDDEN" | "CONFLICT" | "BAD_REQUEST";

/**
 * An "expected" error thrown by services. Its message is safe to show to
 * the user. Anything that is NOT an AppError is treated as unexpected.
 */
export class AppError extends Error {
  readonly code: AppErrorCode;
  /** Optional per-field messages, shown under the matching form fields. */
  readonly fieldErrors?: Record<string, string[]>;

  constructor(code: AppErrorCode, message: string, fieldErrors?: Record<string, string[]>) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export function notFound(what: string): AppError {
  return new AppError("NOT_FOUND", `${what} was not found.`);
}

export function forbidden(
  message = "You do not have permission to do this."
): AppError {
  return new AppError("FORBIDDEN", message);
}

export function badRequest(message: string): AppError {
  return new AppError("BAD_REQUEST", message);
}

export function conflict(message: string): AppError {
  return new AppError("CONFLICT", message);
}

export type PrismaErrorMessages = {
  /** P2002: unique constraint failed */
  unique?: string;
  /** P2003: foreign key constraint failed (e.g. onDelete: Restrict) */
  foreignKey?: string;
  /** P2025: record to update/delete was not found */
  notFound?: string;
};

export function isPrismaError(
  error: unknown,
  code: string
): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === code
  );
}

/**
 * Turns the three Prisma errors we expect into friendly AppErrors.
 * Any other error is re-thrown unchanged.
 *
 * Usage inside a service:
 *   try { ... } catch (error) { rethrowPrismaError(error, { unique: "..." }); }
 */
export function rethrowPrismaError(
  error: unknown,
  messages: PrismaErrorMessages = {}
): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002":
        throw conflict(
          messages.unique ?? "A record with these details already exists."
        );
      case "P2003":
        throw conflict(
          messages.foreignKey ??
            "This record is linked to other data, so it cannot be changed or deleted."
        );
      case "P2025":
        throw new AppError(
          "NOT_FOUND",
          messages.notFound ?? "The record was not found. It may have been deleted."
        );
    }
  }
  throw error;
}

/**
 * Converts any error into a message that is safe to send to the browser.
 * Unexpected errors are logged WITHOUT their message, because Prisma error
 * messages can include the query arguments (which could contain a password hash).
 */
export function toUserMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    try {
      rethrowPrismaError(error);
    } catch (mapped) {
      if (mapped instanceof AppError) return mapped.message;
    }
    console.error(`[unexpected Prisma error] code=${error.code}`);
  } else {
    const name = error instanceof Error ? error.name : typeof error;
    console.error(`[unexpected error] ${name}`);
  }
  return "Something went wrong. Please try again.";
}
