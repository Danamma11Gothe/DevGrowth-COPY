import type { ReactNode } from "react";
import { RoleLayout } from "@/components/layout/role-layout";

/** Every page under /reviewer is wrapped here; RoleLayout checks the role in the database. */
export default function ReviewerLayout({ children }: { children: ReactNode }) {
  return <RoleLayout role="REVIEWER">{children}</RoleLayout>;
}
