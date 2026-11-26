import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { findNavItem } from "@/lib/navigation";
import { FeedbackScreen, type SearchParams } from "@/components/screens/feedback-screens";

const nav = findNavItem("REVIEWER", "/reviewer/review-feedback");

export const metadata: Metadata = { title: nav?.label ?? "Review Feedback" };

export default async function ReviewerFeedbackPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireRole(["REVIEWER"]);
  return (
    <FeedbackScreen
      user={user}
      title={nav?.label ?? "Review Feedback"}
      description={nav?.description ?? ""}
      searchParams={searchParams}
    />
  );
}
