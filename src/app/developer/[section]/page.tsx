import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/authorization/guards";
import { SectionPlaceholder } from "@/components/layout/placeholders";
import { findNavItem } from "@/lib/navigation";

type Props = { params: Promise<{ section: string }> };

/**
 * Serves every /developer/<section> link in the Developer sidebar until the real pages
 * exist. A real page folder (e.g. developer/projects/page.tsx) automatically takes
 * priority over this dynamic route. Unknown sections give a 404.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  return { title: findNavItem("DEVELOPER", `/developer/${section}`)?.label ?? "Not found" };
}

export default async function DeveloperSectionPage({ params }: Props) {
  await requireRole(["DEVELOPER"]);
  const { section } = await params;
  const item = findNavItem("DEVELOPER", `/developer/${section}`);
  if (!item) notFound();
  return <SectionPlaceholder item={item} />;
}
