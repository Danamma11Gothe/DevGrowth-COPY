import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

/**
 * The shared borders. Change them here to change them everywhere:
 * - cardSurface: cards, stat tiles, tables, chart frames
 * - panelSurface: smaller boxes inside cards (edit panels, comment items)
 * zinc-300 borders plus a subtle shadow make every box clearly visible.
 */
export const cardSurface = "rounded-lg border border-zinc-300 bg-white shadow-sm";
export const panelSurface = "rounded-lg border border-zinc-300 bg-white p-4 shadow-sm";

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(cardSurface, className)} {...props} />;
}

export function CardHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("space-y-1 border-b border-zinc-200 px-6 py-4", className)} {...props} />;
}

export function CardTitle({ className, ...props }: ComponentProps<"h2">) {
  return <h2 className={cn("text-base font-semibold text-zinc-900", className)} {...props} />;
}

export function CardDescription({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-sm text-zinc-500", className)} {...props} />;
}

export function CardContent({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("px-6 py-5", className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("flex items-center justify-end gap-2 border-t border-zinc-200 px-6 py-3", className)}
      {...props}
    />
  );
}
