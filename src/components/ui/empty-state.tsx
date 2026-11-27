import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";
import { cn } from "@/lib/cn";

/** Shown when a list or page has nothing to display yet. */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
  headingLevel = 3,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  /** Heading level of the title: 3 inside a card (default), 1 when it is the whole page. */
  headingLevel?: 1 | 2 | 3;
}) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-white px-6 py-12 text-center",
        className
      )}
    >
      <div className="mb-3 rounded-full bg-zinc-100 p-3">
        <Icon aria-hidden className="size-6 text-zinc-500" />
      </div>
      <Heading className="text-sm font-semibold text-zinc-900">{title}</Heading>
      {description ? <p className="mt-1 max-w-sm text-sm text-zinc-500">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
