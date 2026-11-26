import { ROLE_SEGMENT } from "@/authorization/role-paths";
import type { CurrentUser } from "@/authorization/guards";
import { getFeedbackFilterOptions, listFeedback } from "@/services/feedback-list.service";
import { parseFeedbackSearchParams } from "@/validations/feedback-list.schema";
import { PageHeader } from "@/components/layout/page-header";
import { FeedbackExplorer } from "@/components/features/review/feedback-explorer";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Review Feedback (admin / reviewer) and My Review Feedback (developer).
 * The URL query string is validated with Zod (bad values fall back safely),
 * the first page is fetched here on the server, and the client table takes
 * over from there.
 */
export async function FeedbackScreen({
  user,
  title,
  description,
  searchParams,
}: {
  user: CurrentUser;
  title: string;
  description: string;
  searchParams: SearchParams;
}) {
  const requested = parseFeedbackSearchParams(await searchParams);
  const [page, options] = await Promise.all([listFeedback(user, requested), getFeedbackFilterOptions(user)]);

  return (
    <>
      <PageHeader title={title} description={description} />
      <FeedbackExplorer
        // page.filters = what was really applied (page clamped, developerId removed for developers)
        initialFilters={page.filters}
        initialPage={page}
        options={options}
        basePath={`/${ROLE_SEGMENT[user.role]}`}
        showDeveloperFilter={user.role !== "DEVELOPER"}
      />
    </>
  );
}
