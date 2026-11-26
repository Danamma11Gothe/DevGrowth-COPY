import { Construction } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import type { NavItem } from "@/lib/navigation";

/**
 * Fallback for a nav section that has no real page folder yet.
 * Since Stage C every nav item has a real page, so the [section] routes only
 * serve the 404 page for unknown sections; this stays as a safety net.
 */
export function SectionPlaceholder({ item }: { item: NavItem }) {
  return (
    <>
      <PageHeader title={item.label} description={item.description} />
      <EmptyState
        icon={Construction}
        title="Coming in the next stage"
        description="This page is protected and reachable, but its content has not been built yet."
      />
    </>
  );
}
