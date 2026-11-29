"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Role } from "@prisma/client";
import {
  BookOpen,
  ChartColumn,
  ChartLine,
  FolderKanban,
  GitPullRequest,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Repeat,
  Settings,
  TrendingUp,
  User,
  UserCheck,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { logoutAction } from "@/actions/auth.actions";
import { QueryProvider } from "@/components/providers/query-provider";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Toaster } from "@/components/ui/toast";
import { cn, focusRing } from "@/lib/cn";
import { ROLE_LABEL, type NavIcon, type NavItem } from "@/lib/navigation";

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  projects: FolderKanban,
  developers: Users,
  reviewers: UserCheck,
  pullRequests: GitPullRequest,
  feedback: MessageSquareText,
  recurring: Repeat,
  learning: BookOpen,
  insights: ChartColumn,
  users: UserCog,
  settings: Settings,
  progress: ChartLine,
  profile: User,
};

const ROLE_BADGE: Record<Role, BadgeVariant> = {
  ADMIN: "accent",
  DEVELOPER: "info",
  REVIEWER: "success",
};

type ShellUser = { name: string; email: string; role: Role };

/**
 * The signed-in frame: fixed sidebar (slides in on small screens), top bar with
 * the user's name, role badge and logout. Receives already-checked data from
 * the role layout (a Server Component); it never fetches anything itself.
 */
export function AppShell({
  user,
  navItems,
  children,
}: {
  user: ShellUser;
  navItems: readonly NavItem[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const closeSidebar = () => setSidebarOpen(false);

  return (
    <div className="min-h-screen bg-zinc-50">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to content
      </a>

      {/* Dimmed background behind the sidebar on small screens */}
      {sidebarOpen ? (
        <div aria-hidden className="fixed inset-0 z-30 bg-zinc-900/30 lg:hidden" onClick={closeSidebar} />
      ) : null}

      <aside
        id="app-sidebar"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-zinc-300 bg-white transition-transform",
          sidebarOpen ? "translate-x-0" : "-translate-x-full",
          "lg:translate-x-0"
        )}
        onKeyDown={(event) => {
          if (event.key === "Escape") closeSidebar();
        }}
      >
        <div className="flex h-14 items-center justify-between gap-2 border-b border-zinc-300 px-4">
          <Link href={navItems[0]?.href ?? "/"} className={cn("flex items-center gap-2 rounded-md", focusRing)}>
            <span className="flex size-7 items-center justify-center rounded-md bg-indigo-600 text-white">
              <TrendingUp aria-hidden className="size-4" />
            </span>
            <span className="font-semibold tracking-tight text-zinc-900">DevGrowth</span>
          </Link>
          <button
            type="button"
            onClick={closeSidebar}
            aria-label="Close navigation"
            className={cn("rounded-md p-1 text-zinc-500 hover:bg-zinc-100 lg:hidden", focusRing)}
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>

        <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4">
          <ul className="space-y-0.5">
            {navItems.map((navItem) => {
              const Icon = ICONS[navItem.icon];
              const active = pathname === navItem.href || pathname.startsWith(`${navItem.href}/`);
              return (
                <li key={navItem.href}>
                  <Link
                    href={navItem.href}
                    onClick={closeSidebar}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                      active ? "bg-indigo-50 text-indigo-700" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900",
                      focusRing,
                      "focus-visible:ring-offset-0"
                    )}
                  >
                    <Icon aria-hidden className={cn("size-4", active ? "text-indigo-600" : "text-zinc-400")} />
                    {navItem.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-zinc-300 bg-white/90 px-4 backdrop-blur sm:px-6">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation"
            aria-controls="app-sidebar"
            aria-expanded={sidebarOpen}
            className={cn("rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 lg:hidden", focusRing)}
          >
            <Menu aria-hidden className="size-5" />
          </button>

          <div className="ml-auto flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium leading-tight text-zinc-900">{user.name}</p>
              <p className="text-xs leading-tight text-zinc-500">{user.email}</p>
            </div>
            <Badge variant={ROLE_BADGE[user.role]}>{ROLE_LABEL[user.role]}</Badge>
            {/* Asks first; on confirm the dialog submits this form (logoutAction). */}
            <form action={logoutAction}>
              <ConfirmButton
                variant="ghost"
                size="sm"
                aria-label="Log out"
                dialog={{ title: "Log out?", description: "You will need to sign in again.", confirmLabel: "Log out" }}
              >
                <LogOut aria-hidden className="size-4" />
                <span className="hidden sm:inline">Log out</span>
              </ConfirmButton>
            </form>
          </div>
        </header>

        <main id="main-content" className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <QueryProvider>{children}</QueryProvider>
        </main>
        <Toaster />

      </div>
    </div>
  );
}
