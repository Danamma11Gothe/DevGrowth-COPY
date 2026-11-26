import { redirect } from "next/navigation";
import { ROLE_HOME } from "@/authorization/role-paths";

/** /developer itself has no content: go to the dashboard. */
export default function DeveloperIndexPage() {
  redirect(ROLE_HOME.DEVELOPER);
}
