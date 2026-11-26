import type { DerivedProjectStatus } from "@/services/project.service";
import { Badge } from "@/components/ui/badge";

/** "Active"/"Idle" is derived from PR statuses (not stored); the tooltip and screen-reader text say so. */
export function ProjectStatusBadge({ status }: { status: DerivedProjectStatus }) {
  const label = status === "ACTIVE" ? "Active" : "Idle";
  return (
    <Badge
      variant={status === "ACTIVE" ? "success" : "neutral"}
      title="Derived: Active when the project has an open, in-review or changes-requested pull request."
    >
      {label}
      <span className="sr-only"> (derived from pull request statuses)</span>
    </Badge>
  );
}
