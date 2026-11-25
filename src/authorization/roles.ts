import { Role } from "@prisma/client";

export const ALL_ROLES: Role[] = [Role.ADMIN, Role.DEVELOPER, Role.REVIEWER];

export function hasRole(userRole: Role | undefined, allowed: Role[]): boolean {
  return userRole !== undefined && allowed.includes(userRole);
}

export const ROLE_HOME: Record<Role, string> = {
  ADMIN: "/admin",
  DEVELOPER: "/developer",
  REVIEWER: "/reviewer",
};