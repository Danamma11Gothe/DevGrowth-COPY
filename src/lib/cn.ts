/** Joins CSS class names, skipping false/null/undefined: cn("a", isOn && "b"). */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

/** The same keyboard focus ring everywhere (only shown for keyboard users). */
export const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2";
