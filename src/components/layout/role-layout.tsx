import type { ReactNode } from "react";
import type { Role } from "@prisma/client";
import { requireRole } from "@/authorization/guards";
import { getNavItems } from "@/lib/navigation";
import { AppShell } from "@/components/layout/app-shell";

/**
 * Shared body of /admin, /developer and /reviewer layouts (Server Component).
 * requireRole re-checks the user IN THE DATABASE: this is the real security
 * boundary for the area (the middleware only does convenience redirects).
 * Only safe fields (name, email, role) are passed to the client shell.
 */
export async function RoleLayout({ role, children }: { role: Role; children: ReactNode }) {
  const user = await requireRole([role]);
  return (
    <AppShell user={{ name: user.name, email: user.email, role: user.role }} navItems={getNavItems(role)}>
      {children}
    </AppShell>
  );
}
