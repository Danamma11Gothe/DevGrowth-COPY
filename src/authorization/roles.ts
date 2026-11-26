import { Role } from "@prisma/client";

export const ALL_ROLES: Role[] = [Role.ADMIN, Role.DEVELOPER, Role.REVIEWER];

export function hasRole(userRole: Role | undefined, allowed: Role[]): boolean {
  return userRole !== undefined && allowed.includes(userRole);
}

// ROLE_HOME now lives in the edge-safe role-paths.ts (middleware needs it
// without loading Prisma). Re-exported here so existing imports keep working.
export { ROLE_HOME } from "@/authorization/role-paths";