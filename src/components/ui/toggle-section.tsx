"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/cn";

/** A button that shows/hides a panel (e.g. "New project", "Edit"). Accessible via aria-expanded. */
export function ToggleSection({
  label,
  openLabel = "Close",
  variant = "secondary",
  children,
  className,
}: {
  label: string;
  openLabel?: string;
  variant?: ButtonProps["variant"];
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className={className}>
      {/* While open it is a plain "Close" button (no Edit pencil on a Close action). */}
      <Button
        variant={open ? "secondary" : variant}
        icon={open ? false : undefined}
        size="sm"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? openLabel : label}
        <ChevronDown aria-hidden className={cn("size-4 transition-transform", open && "rotate-180")} />
      </Button>
      {open ? (
        <div id={panelId} className="mt-4">
          {children}
        </div>
      ) : null}
    </div>
  );
}
