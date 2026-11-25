import type { ReactNode } from "react";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import type { FieldErrors } from "@/types/action-result";

/** Small, unstyled-ish building blocks shared by every feature form. */

export const inputClass =
  "w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none disabled:opacity-60";

export function FormField({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function FormMessage({ type, message }: { type: "error" | "success"; message?: string | null }) {
  if (!message) return null;
  return (
    <p
      role={type === "error" ? "alert" : "status"}
      className={type === "error" ? "text-sm text-red-600" : "text-sm text-green-700"}
    >
      {message}
    </p>
  );
}

export function SubmitButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
    >
      {pending ? "Saving…" : children}
    </button>
  );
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
