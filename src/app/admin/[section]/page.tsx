import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/authorization/guards";
import { SectionPlaceholder } from "@/components/layout/placeholders";
import { findNavItem } from "@/lib/navigation";

type Props = { params: Promise<{ section: string }> };

/**
 * Serves every /admin/<section> link in the Admin sidebar until the real pages
 * exist. A real page folder (e.g. admin/projects/page.tsx) automatically takes
 * priority over this dynamic route. Unknown sections give a 404.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  return { title: findNavItem("ADMIN", `/admin/${section}`)?.label ?? "Not found" };
}

export default async function AdminSectionPage({ params }: Props) {
  await requireRole(["ADMIN"]);
  const { section } = await params;
  const item = findNavItem("ADMIN", `/admin/${section}`);
  if (!item) notFound();
  return <SectionPlaceholder item={item} />;
}
