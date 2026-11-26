import { redirect } from "next/navigation";
import { auth } from "@/auth/auth";
import { LOGIN_PATH, ROLE_HOME } from "@/authorization/role-paths";

/** "/" has no content of its own: send people to their dashboard or to /login. */
export default async function HomePage() {
  const session = await auth();
  redirect(session?.user?.role ? ROLE_HOME[session.user.role] : LOGIN_PATH);
}
