import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

/** The look of every card-like box (cards, stat tiles, panels). Change it here to change it everywhere. */
export const cardSurface = "rounded-lg border border-zinc-200 bg-white shadow-sm";

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(cardSurface, className)} {...props} />;
}

export function CardHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("space-y-1 border-b border-zinc-100 px-5 py-4", className)} {...props} />;
}

export function CardTitle({ className, ...props }: ComponentProps<"h2">) {
  return <h2 className={cn("text-base font-semibold text-zinc-900", className)} {...props} />;
}

export function CardDescription({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-sm text-zinc-500", className)} {...props} />;
}

export function CardContent({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("px-5 py-4", className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("flex items-center justify-end gap-2 border-t border-zinc-100 px-5 py-3", className)}
      {...props}
    />
  );
}
