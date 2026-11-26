import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { assertIdParam } from "@/lib/page-helpers";
import { ProjectDetailScreen } from "@/components/screens/project-screens";

export const metadata: Metadata = { title: "Project" };

type Props = { params: Promise<{ projectId: string }> };

export default async function ReviewerProjectDetailPage({ params }: Props) {
  const user = await requireRole(["REVIEWER"]);
  const { projectId } = await params;
  return <ProjectDetailScreen user={user} projectId={assertIdParam(projectId)} />;
}
