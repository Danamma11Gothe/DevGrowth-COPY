import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { findNavItem } from "@/lib/navigation";
import { ProjectsScreen } from "@/components/screens/project-screens";

const nav = findNavItem("DEVELOPER", "/developer/projects");

export const metadata: Metadata = { title: nav?.label ?? "Projects" };

export default async function DeveloperProjectsPage() {
  const user = await requireRole(["DEVELOPER"]);
  return <ProjectsScreen user={user} title={nav?.label ?? "Projects"} description={nav?.description ?? ""} />;
}
