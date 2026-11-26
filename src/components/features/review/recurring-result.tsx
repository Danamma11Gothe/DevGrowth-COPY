import { Repeat } from "lucide-react";
import type { RecurringFeedbackResult } from "@/services/feedback-analysis.service";
import { Badge } from "@/components/ui/badge";

/**
 * Explains the recurring-feedback check that ran when a comment was saved.
 * Wording rule: "same category", never "same mistake".
 */
export function RecurringResultCard({ result }: { result: RecurringFeedbackResult }) {
  return (
    <section
      aria-label="Recurring feedback check"
      className={
        result.isRecurring
          ? "rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
          : "rounded-md border border-zinc-200 bg-zinc-50 p-4 text-sm text-zinc-800"
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <Repeat aria-hidden className="size-4" />
        <p className="font-medium">
          {result.categoryName}: {result.distinctPullRequestCount} different pull request
          {result.distinctPullRequestCount === 1 ? "" : "s"}
        </p>
        <Badge variant={result.isRecurring ? "warning" : "neutral"}>
          {result.isRecurring ? "Recurring" : "Not recurring"}
        </Badge>
        {result.hasDisputedComments ? (
          <Badge variant="warning">{result.disputedCommentCount} disputed</Badge>
        ) : null}
      </div>
      <p className="mt-2">
        Same category, not necessarily the same mistake. Recurring means at least {result.threshold} different pull
        requests ({result.totalCommentCount} counted comment{result.totalCommentCount === 1 ? "" : "s"}).
      </p>
      {result.matchedPullRequests.length ? (
        <ul className="mt-2 list-inside list-disc space-y-0.5">
          {result.matchedPullRequests.map((pr) => (
            <li key={pr.id}>
              #{pr.number} {pr.title} · {pr.projectName} ({pr.commentCount} comment{pr.commentCount === 1 ? "" : "s"})
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2 text-xs opacity-80">How matching works: {result.criteria}</p>
    </section>
  );
}
