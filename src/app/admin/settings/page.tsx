import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { SettingsScreen } from "@/components/screens/admin-screens";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettingsPage() {
  const user = await requireRole(["ADMIN"]);
  return <SettingsScreen user={user} />;
}
