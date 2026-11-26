import type { ReactNode } from "react";
import { RoleLayout } from "@/components/layout/role-layout";

/** Every page under /admin is wrapped here; RoleLayout checks the role in the database. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <RoleLayout role="ADMIN">{children}</RoleLayout>;
}
