import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { findNavItem } from "@/lib/navigation";
import { ProjectsScreen } from "@/components/screens/project-screens";

const nav = findNavItem("ADMIN", "/admin/projects");

export const metadata: Metadata = { title: nav?.label ?? "Projects" };

export default async function AdminProjectsPage() {
  const user = await requireRole(["ADMIN"]);
  return <ProjectsScreen user={user} title={nav?.label ?? "Projects"} description={nav?.description ?? ""} />;
}
