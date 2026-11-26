import Link from "next/link";
import { ChevronRight, Tags } from "lucide-react";
import type { CurrentUser } from "@/authorization/guards";
import { listUsers } from "@/services/developer.service";
import { listCategoriesWithUsage } from "@/services/category.service";
import { formatDate } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/navigation";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleSection } from "@/components/ui/toggle-section";
import { PageHeader } from "@/components/layout/page-header";
import { CreateUserForm } from "@/components/features/users/create-user-form";
import { UserRowActions } from "@/components/features/users/user-row-actions";
import { EditProfileForm } from "@/components/features/users/edit-profile-form";
import { ChangePasswordForm } from "@/components/features/users/change-password-form";
import { CategoryManager } from "@/components/features/categories/category-manager";

const ROLE_BADGE: Record<CurrentUser["role"], BadgeVariant> = { ADMIN: "accent", DEVELOPER: "info", REVIEWER: "success" };

/** Admin: all users, create, edit, change role. */
export async function UsersScreen({ user }: { user: CurrentUser }) {
  const users = await listUsers(user);
  return (
    <>
      <PageHeader title="User Management" description="Create users, edit their details and change roles." />
      <ToggleSection label="New user" variant="primary">
        <Card className="max-w-2xl">
          <CardContent>
            <CreateUserForm />
          </CardContent>
        </Card>
      </ToggleSection>
      <div className="mt-6">
        <Table>
          <TableCaption>Users</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="hidden md:table-cell">Created</TableHead>
              <TableHead>Manage</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell>
                  <span className="font-medium text-zinc-900">{u.name}</span>
                  {u.id === user.id ? <span className="ml-1 text-xs text-zinc-500">(you)</span> : null}
                  <span className="block text-xs text-zinc-500">{u.email}</span>
                </TableCell>
                <TableCell>
                  <Badge variant={ROLE_BADGE[u.role]}>{ROLE_LABEL[u.role]}</Badge>
                </TableCell>
                <TableCell className="hidden whitespace-nowrap md:table-cell">{formatDate(u.createdAt)}</TableCell>
                <TableCell className="min-w-72">
                  <UserRowActions user={{ id: u.id, name: u.name, email: u.email, role: u.role }} isSelf={u.id === user.id} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

/** Admin Settings: own details, password, link to category management. */
export async function SettingsScreen({ user }: { user: CurrentUser }) {
  return (
    <>
      <PageHeader title="Settings" description="Your account and organisation settings." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Your details</CardTitle>
            <CardDescription>Changing your email requires your current password.</CardDescription>
          </CardHeader>
          <CardContent>
            <EditProfileForm user={{ id: user.id, name: user.name, email: user.email }} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Change password</CardTitle>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Mistake categories</CardTitle>
            <CardDescription>Categories used for review comments and learning resources.</CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              href="/admin/settings/categories"
              className="inline-flex items-center gap-2 rounded-md text-sm font-medium text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Tags aria-hidden className="size-4" />
              Manage categories
              <ChevronRight aria-hidden className="size-4" />
            </Link>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

export async function CategoriesScreen({ user }: { user: CurrentUser }) {
  const categories = await listCategoriesWithUsage(user);
  return (
    <>
      <PageHeader
        title="Mistake categories"
        description="A category that is used by comments, resources or progress records can be renamed but not deleted."
      />
      <CategoryManager
        categories={categories.map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description,
          comments: c._count.reviewComments,
          resources: c._count.learningResources,
          progress: c._count.progressHistory,
        }))}
      />
    </>
  );
}
