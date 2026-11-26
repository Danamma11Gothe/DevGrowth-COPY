import { BookOpen, ExternalLink } from "lucide-react";
import type { LearningRecommendation } from "@/services/feedback-analysis.service";
import { EmptyState } from "@/components/ui/empty-state";
import { humanize } from "@/lib/format";

/** Learning resources matched to recurring categories (simple category matching, no AI). */
export function RecommendationsList({
  recommendations,
  emptyText = "No recurring categories, so there are no recommendations right now.",
}: {
  recommendations: LearningRecommendation[];
  emptyText?: string;
}) {
  if (recommendations.length === 0) return <EmptyState icon={BookOpen} title="No recommendations" description={emptyText} />;
  return (
    <ul className="space-y-4">
      {recommendations.map((rec) => (
        <li key={rec.categoryId}>
          <p className="text-sm font-medium text-zinc-900">
            {rec.categoryName}{" "}
            <span className="font-normal text-zinc-500">
              · {rec.distinctPullRequestCount} different pull requests (same category, not necessarily the same mistake)
            </span>
          </p>
          {rec.resources.length ? (
            <ul className="mt-1 space-y-1">
              {rec.resources.map((r) => (
                <li key={r.id} className="text-sm">
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-sm text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    {r.title}
                    <ExternalLink aria-hidden className="size-3" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>{" "}
                  <span className="text-xs text-zinc-500">{humanize(r.resourceType)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-zinc-500">No resources for this category yet.</p>
          )}
        </li>
      ))}
    </ul>
  );
}
