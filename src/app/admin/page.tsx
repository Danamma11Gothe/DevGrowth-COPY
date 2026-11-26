import { redirect } from "next/navigation";
import { requireRole } from "@/authorization/guards";
import { ROLE_HOME } from "@/authorization/role-paths";

/** /admin itself has no content: go to the dashboard. */
export default async function AdminIndexPage() {
  await requireRole(["ADMIN"]);
  redirect(ROLE_HOME.ADMIN);
}
