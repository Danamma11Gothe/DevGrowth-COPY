import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/authorization/guards";
import { SectionPlaceholder } from "@/components/layout/placeholders";
import { findNavItem } from "@/lib/navigation";

type Props = { params: Promise<{ section: string }> };

/**
 * Serves every /reviewer/<section> link in the Reviewer sidebar until the real pages
 * exist. A real page folder (e.g. reviewer/projects/page.tsx) automatically takes
 * priority over this dynamic route. Unknown sections give a 404.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  return { title: findNavItem("REVIEWER", `/reviewer/${section}`)?.label ?? "Not found" };
}

export default async function ReviewerSectionPage({ params }: Props) {
  await requireRole(["REVIEWER"]);
  const { section } = await params;
  const item = findNavItem("REVIEWER", `/reviewer/${section}`);
  if (!item) notFound();
  return <SectionPlaceholder item={item} />;
}
