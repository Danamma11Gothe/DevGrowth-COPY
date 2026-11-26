import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/auth/password";
import type { Actor } from "@/types/actor";
import { AppError, badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { isAdmin } from "@/authorization/policies";
import type { ChangePasswordInput, ChangeRoleInput } from "@/validations/developer.schema";

/**
 * Account security: passwords and roles.
 * This is the only service (besides login in auth.ts) that reads passwordHash,
 * and it never returns it.
 */

const accountSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

export type AccountUser = Prisma.UserGetPayload<{ select: typeof accountSelect }>;

/** True when `password` matches the user's stored hash. Never throws on a bad hash. */
export async function isCurrentPassword(userId: string, password: string | undefined): Promise<boolean> {
  if (!password) return false;
  const user = await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user) return false;
  try {
    return await verifyPassword(password, user.passwordHash);
  } catch {
    return false;
  }
}

/** Change your OWN password: the current one must be correct first. */
export async function changeOwnPassword(
  actor: Actor,
  { currentPassword, newPassword }: ChangePasswordInput
): Promise<{ changed: true }> {
  if (!(await isCurrentPassword(actor.id, currentPassword))) {
    throw new AppError("BAD_REQUEST", "Your current password is incorrect.", {
      currentPassword: ["Your current password is incorrect."],
    });
  }
  if (currentPassword === newPassword) {
    throw new AppError("BAD_REQUEST", "Choose a new password that is different from the current one.", {
      newPassword: ["Choose a new password that is different from the current one."],
    });
  }
  await db.user.update({ where: { id: actor.id }, data: { passwordHash: await hashPassword(newPassword) } });
  return { changed: true };
}

/**
 * Admin changes another user's role. Rules:
 * - you cannot change your own role (prevents locking yourself out)
 * - the last admin can never be demoted
 * - a developer who still owns pull requests cannot stop being a developer
 *   (their PRs would belong to a non-developer)
 * - becoming ADMIN removes project memberships (admins see every project anyway)
 * The change applies on the user's next request: requireUser() re-reads the
 * role from the database and ends the old session when it differs.
 */
export async function changeUserRole(actor: Actor, { userId, role }: ChangeRoleInput): Promise<AccountUser> {
  if (!isAdmin(actor)) throw forbidden("Only admins can change roles.");
  if (userId === actor.id) throw badRequest("You cannot change your own role.");

  return db.$transaction(async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: userId },
      select: { ...accountSelect, _count: { select: { pullRequests: true } } },
    });
    if (!target) throw notFound("User");
    const { _count, ...user } = target;
    if (user.role === role) return user;

    if (user.role === "ADMIN") {
      const admins = await tx.user.count({ where: { role: "ADMIN" } });
      if (admins <= 1) throw conflict("You cannot demote the last admin.");
    }
    if (user.role === "DEVELOPER" && _count.pullRequests > 0) {
      throw conflict(
        `${user.name} still owns ${_count.pullRequests} pull request${_count.pullRequests === 1 ? "" : "s"}, so they must stay a developer.`
      );
    }
    if (role === "ADMIN") {
      await tx.projectMember.deleteMany({ where: { userId } });
    }
    return tx.user.update({ where: { id: userId }, data: { role }, select: accountSelect });
  });
}
