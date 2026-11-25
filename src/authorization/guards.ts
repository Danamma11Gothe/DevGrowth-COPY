import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { auth } from "@/auth/auth";
import { hasRole, ROLE_HOME } from "@/authorization/roles";

export async function requireUser() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  return session.user;
}

export async function requireRole(allowed: Role[]) {
  const user = await requireUser();

  if (!hasRole(user.role, allowed)) {
    redirect(ROLE_HOME[user.role]);
  }

  return user;
}