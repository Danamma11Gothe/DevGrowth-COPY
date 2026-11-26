import type { Role } from "@prisma/client";
import { ROLE_SEGMENT } from "@/authorization/role-paths";

/**
 * Sidebar navigation per role. A role only ever receives its own list, so
 * items it cannot open are never rendered.
 *
 * Icons are stored as names (plain strings) so this config can be passed from
 * Server Components to the client sidebar.
 */
export type NavIcon =
  | "dashboard"
  | "projects"
  | "developers"
  | "reviewers"
  | "pullRequests"
  | "feedback"
  | "recurring"
  | "learning"
  | "insights"
  | "users"
  | "settings"
  | "progress"
  | "profile";

export type NavItem = {
  label: string;
  href: string;
  icon: NavIcon;
  /** Short explanation, shown on the placeholder page. */
  description: string;
};

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "Admin",
  DEVELOPER: "Developer",
  REVIEWER: "Reviewer",
};

/** Builds "/<role>/<slug>" so every link lives inside its role's area. */
function item(role: Role, slug: string, label: string, icon: NavIcon, description: string): NavItem {
  return { label, href: `/${ROLE_SEGMENT[role]}/${slug}`, icon, description };
}

const NAVIGATION: Record<Role, readonly NavItem[]> = {
  ADMIN: [
    item("ADMIN", "dashboard", "Dashboard", "dashboard", "Overview of the whole organisation."),
    item("ADMIN", "projects", "Projects", "projects", "Create projects and manage their members."),
    item("ADMIN", "developers", "Developers", "developers", "Developer accounts, pull requests and feedback history."),
    item("ADMIN", "reviewers", "Reviewers", "reviewers", "Reviewer accounts and the projects they review."),
    item("ADMIN", "pull-requests", "Pull Requests", "pullRequests", "Every pull request across all projects."),
    item("ADMIN", "review-feedback", "Review Feedback", "feedback", "All review comments and their status."),
    item("ADMIN", "recurring-issues", "Recurring Issues", "recurring", "Categories that keep appearing in different pull requests."),
    item("ADMIN", "learning-resources", "Learning Resources", "learning", "Articles and docs linked to mistake categories."),
    item("ADMIN", "team-insights", "Team Insights", "insights", "Feedback trends across the team."),
    item("ADMIN", "users", "User Management", "users", "Create users and edit their details."),
    item("ADMIN", "settings", "Settings", "settings", "Organisation settings."),
  ],
  DEVELOPER: [
    item("DEVELOPER", "dashboard", "Dashboard", "dashboard", "Your recent pull requests and feedback at a glance."),
    item("DEVELOPER", "projects", "My Projects", "projects", "Projects you are a member of."),
    item("DEVELOPER", "pull-requests", "My Pull Requests", "pullRequests", "Pull requests you have opened."),
    item("DEVELOPER", "feedback", "My Review Feedback", "feedback", "Review comments on your pull requests."),
    item("DEVELOPER", "recurring-issues", "Recurring Issues", "recurring", "Categories that appear in several of your pull requests."),
    item("DEVELOPER", "learning-resources", "Learning Resources", "learning", "Resources matched to your recurring categories."),
    item("DEVELOPER", "progress", "My Progress", "progress", "How often each category appears over time."),
    item("DEVELOPER", "profile", "Profile", "profile", "Your name and email."),
  ],
  REVIEWER: [
    item("REVIEWER", "dashboard", "Dashboard", "dashboard", "Pull requests waiting for your review."),
    item("REVIEWER", "projects", "Assigned Projects", "projects", "Projects you review."),
    item("REVIEWER", "pull-requests", "Pull Requests", "pullRequests", "Pull requests in your projects."),
    item("REVIEWER", "review-feedback", "Review Feedback", "feedback", "Comments you and other reviewers have written."),
    item("REVIEWER", "recurring-issues", "Recurring Issues", "recurring", "Recurring categories for developers in your projects."),
    item("REVIEWER", "team-insights", "Team Insights", "insights", "Feedback trends for your projects."),
    item("REVIEWER", "profile", "Profile", "profile", "Your name and email."),
  ],
};

export function getNavItems(role: Role): readonly NavItem[] {
  return NAVIGATION[role];
}

/** The nav item for an exact href, but only within the given role's list. */
export function findNavItem(role: Role, href: string): NavItem | undefined {
  return NAVIGATION[role].find((navItem) => navItem.href === href);
}
