import type { ComponentProps } from "react";
import { cn, focusRing } from "@/lib/cn";

export type InputProps = ComponentProps<"input"> & {
  /** Red border + aria-invalid when the field has an error. */
  invalid?: boolean;
};

export function Input({ invalid = false, className, ...props }: InputProps) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cn(
        "block h-10 w-full rounded-md border bg-white px-3 text-sm text-zinc-900 shadow-sm",
        "placeholder:text-zinc-400 disabled:cursor-not-allowed disabled:bg-zinc-50",
        // Read-only fields (aria-readonly="true") look muted: dashed border, gray text.
        "aria-readonly:cursor-default aria-readonly:border-dashed aria-readonly:bg-zinc-50 aria-readonly:text-zinc-600",
        invalid ? "border-red-500" : "border-zinc-400 hover:border-zinc-500",
        focusRing,
        "focus-visible:ring-offset-0",
        className
      )}
      {...props}
    />
  );
}

const fieldBase =
  "block w-full rounded-md border bg-white px-3 text-sm text-zinc-900 shadow-sm disabled:cursor-not-allowed disabled:bg-zinc-50";

export function Select({
  invalid = false,
  className,
  ...props
}: ComponentProps<"select"> & { invalid?: boolean }) {
  return (
    <select
      aria-invalid={invalid || undefined}
      className={cn(
        fieldBase,
        "h-10 pr-8",
        invalid ? "border-red-500" : "border-zinc-400 hover:border-zinc-500",
        focusRing,
        "focus-visible:ring-offset-0",
        className
      )}
      {...props}
    />
  );
}

export function Textarea({
  invalid = false,
  className,
  ...props
}: ComponentProps<"textarea"> & { invalid?: boolean }) {
  return (
    <textarea
      aria-invalid={invalid || undefined}
      className={cn(
        fieldBase,
        "py-2 placeholder:text-zinc-400",
        invalid ? "border-red-500" : "border-zinc-400 hover:border-zinc-500",
        focusRing,
        "focus-visible:ring-offset-0",
        className
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cn("block text-sm font-medium text-zinc-800", className)} {...props} />;
}

/** Error text under a field. Link it to the input with aria-describedby={id}. */
export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-sm text-red-600">
      {message}
    </p>
  );
}
