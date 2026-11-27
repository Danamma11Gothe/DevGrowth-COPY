import type { ComponentProps } from "react";
import { Loader2, Pencil, Trash2, type LucideIcon } from "lucide-react";
import { cn, focusRing } from "@/lib/cn";

/**
 * Button variants. Meaning is never colour-only: every button keeps a text
 * label, and Edit / Delete also get an icon. All text/background pairs meet
 * WCAG AA (4.5:1), and every variant has hover, disabled and focus states.
 *
 * - primary      main action (indigo)
 * - secondary    neutral action (white with a visible border)
 * - edit         Edit (blue, Pencil icon)
 * - danger       final, destructive confirm (solid red, Trash icon)
 * - dangerSoft   Delete / Remove in rows and lists (soft red, Trash icon)
 * - success      Resolve (green)
 * - warning      Dispute (amber)
 * - neutral      Not applicable (gray)
 * - ghost        quiet, low-emphasis (e.g. Log out)
 */
export type ButtonVariant =
  | "primary"
  | "secondary"
  | "edit"
  | "danger"
  | "dangerSoft"
  | "success"
  | "warning"
  | "neutral"
  | "ghost";
type ButtonSize = "sm" | "md";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-indigo-600 text-white shadow-sm hover:bg-indigo-700",
  secondary: "border border-zinc-400 bg-white text-zinc-800 shadow-sm hover:bg-zinc-50 hover:border-zinc-500",
  edit: "border border-blue-300 bg-blue-50 text-blue-800 shadow-sm hover:bg-blue-100 hover:border-blue-400",
  danger: "bg-red-600 text-white shadow-sm hover:bg-red-700",
  dangerSoft: "border border-red-300 bg-red-50 text-red-800 shadow-sm hover:bg-red-100 hover:border-red-400",
  success: "bg-emerald-700 text-white shadow-sm hover:bg-emerald-800",
  warning: "border border-amber-400 bg-amber-100 text-amber-900 shadow-sm hover:bg-amber-200",
  neutral: "border border-zinc-300 bg-zinc-100 text-zinc-800 shadow-sm hover:bg-zinc-200",
  ghost: "text-zinc-700 hover:bg-zinc-100",
};

/** Icons that come with a variant by default (pass icon={false} to hide, or another icon). */
const variantIcons: Partial<Record<ButtonVariant, LucideIcon>> = {
  edit: Pencil,
  danger: Trash2,
  dangerSoft: Trash2,
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-sm",
};

export type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner, disables the button and sets aria-busy. */
  loading?: boolean;
  /** Leading icon. Defaults to the variant's icon; false hides it. */
  icon?: LucideIcon | false;
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  icon,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  const Icon = icon === false ? null : (icon ?? variantIcons[variant] ?? null);
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none",
        focusRing,
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {loading ? (
        <Loader2 aria-hidden className="size-4 animate-spin" />
      ) : Icon ? (
        <Icon aria-hidden className="size-4" />
      ) : null}
      {children}
    </button>
  );
}
