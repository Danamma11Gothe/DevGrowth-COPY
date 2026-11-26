import type { Metadata } from "next";
import { requireRole } from "@/authorization/guards";
import { CategoriesScreen } from "@/components/screens/admin-screens";

export const metadata: Metadata = { title: "Categories" };

export default async function AdminCategoriesPage() {
  const user = await requireRole(["ADMIN"]);
  return <CategoriesScreen user={user} />;
}
