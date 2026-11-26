import { Construction } from "lucide-react";
import type { Role } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/layout/page-header";
import { ROLE_LABEL, type NavItem } from "@/lib/navigation";

/** A nav section that will be built in the next stage. */
export function SectionPlaceholder({ item }: { item: NavItem }) {
  return (
    <>
      <PageHeader title={item.label} description={item.description} />
      <EmptyState
        icon={Construction}
        title="Coming in the next stage"
        description="This page is protected and reachable, but its content has not been built yet."
      />
    </>
  );
}

const DASHBOARD_CARDS: Record<Role, string[]> = {
  ADMIN: ["Projects", "Open pull requests", "Recurring categories"],
  DEVELOPER: ["My open pull requests", "Open feedback", "Recurring categories"],
  REVIEWER: ["Waiting for review", "Open comments", "Disputed comments"],
};

/** Placeholder dashboard: the final layout with skeletons instead of numbers. */
export function DashboardPlaceholder({ role, userName }: { role: Role; userName: string }) {
  return (
    <>
      <PageHeader
        title={`Welcome, ${userName}`}
        description={`${ROLE_LABEL[role]} dashboard`}
        actions={<Badge variant="warning">Preview</Badge>}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        {DASHBOARD_CARDS[role].map((title) => (
          <Card key={title}>
            <CardHeader>
              <CardDescription>{title}</CardDescription>
            </CardHeader>
            <CardContent>
              <Skeleton className="h-8 w-16" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Coming in the next stage</CardTitle>
          <CardDescription>Dashboard data will appear here once the data pages are built.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-2/3" />
        </CardContent>
      </Card>
    </>
  );
}
