import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { UsersScreen } from "@/components/screens/admin-screens";

export const metadata: Metadata = { title: "User Management" };

export default async function AdminUsersPage() {
  const user = await requireRole(["ADMIN"]);
  return <UsersScreen user={user} />;
}
