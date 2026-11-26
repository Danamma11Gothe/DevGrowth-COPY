import type { ReactNode } from "react";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import type { FieldErrors } from "@/types/action-result";
import { Alert } from "@/components/ui/alert";
import { FieldError, Label } from "@/components/ui/input";

/**
 * Building blocks shared by every feature form, built on the UI kit.
 *
 * FormField renders: label, the control, and the error text.
 * Pass the same `id` to the control and use `errorId(id)` for aria-describedby.
 */
export function errorId(id: string): string {
  return `${id}-error`;
}

export function FormField({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="mt-1">{children}</div>
      {hint && !error ? <p className="mt-1 text-xs text-zinc-500">{hint}</p> : null}
      <FieldError id={errorId(id)} message={error} />
    </div>
  );
}

/** Props that link a control to its error message for screen readers. */
export function describedBy(id: string, error?: string) {
  return { id, invalid: !!error, "aria-describedby": error ? errorId(id) : undefined };
}

export function FormMessage({ type, message }: { type: "error" | "success"; message?: string | null }) {
  if (!message) return null;
  return <Alert variant={type === "error" ? "error" : "success"}>{message}</Alert>;
}

/**
 * Copies server-side errors into React Hook Form:
 * - known field errors are shown under their field
 * - the general message goes to `errors.root.server`
 */
export function applyServerErrors<T extends FieldValues>(
  setError: UseFormSetError<T>,
  result: { error: string; fieldErrors?: FieldErrors },
  fields: readonly Path<T>[]
): void {
  for (const field of fields) {
    const message = result.fieldErrors?.[field]?.[0];
    if (message) setError(field, { type: "server", message });
  }
  setError("root.server", { type: "server", message: result.error });
}
