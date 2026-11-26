import { redirect } from "next/navigation";
import { ROLE_HOME } from "@/authorization/role-paths";

/** /admin itself has no content: go to the dashboard. */
export default function AdminIndexPage() {
  redirect(ROLE_HOME.ADMIN);
}
