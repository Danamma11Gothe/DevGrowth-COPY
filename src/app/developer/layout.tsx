import type { ReactNode } from "react";
import { RoleLayout } from "@/components/layout/role-layout";

/** Every page under /developer is wrapped here; RoleLayout checks the role in the database. */
export default function DeveloperLayout({ children }: { children: ReactNode }) {
  return <RoleLayout role="DEVELOPER">{children}</RoleLayout>;
}
