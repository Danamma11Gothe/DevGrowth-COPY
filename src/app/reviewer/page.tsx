import { redirect } from "next/navigation";
import { requireRole } from "@/authorization/guards";
import { ROLE_HOME } from "@/authorization/role-paths";

/** /reviewer itself has no content: go to the dashboard. */
export default async function ReviewerIndexPage() {
  await requireRole(["REVIEWER"]);
  redirect(ROLE_HOME.REVIEWER);
}
