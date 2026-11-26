import { redirect } from "next/navigation";
import { ROLE_HOME } from "@/authorization/role-paths";

/** /reviewer itself has no content: go to the dashboard. */
export default function ReviewerIndexPage() {
  redirect(ROLE_HOME.REVIEWER);
}
