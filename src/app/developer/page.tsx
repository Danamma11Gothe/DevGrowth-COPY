import { redirect } from "next/navigation";
import { requireRole } from "@/authorization/guards";
import { ROLE_HOME } from "@/authorization/role-paths";

/** /developer itself has no content: go to the dashboard. */
export default async function DeveloperIndexPage() {
  await requireRole(["DEVELOPER"]);
  redirect(ROLE_HOME.DEVELOPER);
}
