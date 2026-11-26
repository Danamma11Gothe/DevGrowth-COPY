"use server";

import { requireRole, requireUser } from "@/authorization/guards";
import { handleAction } from "@/lib/action";
import { revalidateOnSuccess } from "@/lib/revalidate";
import type { ActionResult } from "@/types/action-result";
import {
  createUserSchema,
  listUsersSchema,
  updateUserSchema,
  userIdSchema,
} from "@/validations/developer.schema";
import {
  createUser,
  getUserProfile,
  listUsers,
  updateUser,
  type SafeUser,
  type UserProfile,
} from "@/services/developer.service";

/** Admin creates a DEVELOPER or REVIEWER (role comes from the validated form). */
export async function createUserAction(input: unknown): Promise<ActionResult<SafeUser>> {
  const actor = await requireRole(["ADMIN"]);
  const result = await handleAction(createUserSchema, input, (data) => createUser(actor, data));
  return revalidateOnSuccess(result, () => ["/developers", "/reviewers", "/users"]);
}

/** Admin edits anyone; other users may edit only themselves (checked in the service). */
export async function updateUserAction(input: unknown): Promise<ActionResult<SafeUser>> {
  const actor = await requireUser();
  const result = await handleAction(updateUserSchema, input, (data) => updateUser(actor, data));
  return revalidateOnSuccess(result, (user) => ["/developers", `/developers/${user.id}`, "/reviewers", "/profile", "/users", "/settings"]);
}

export async function getUserProfileAction(input: unknown): Promise<ActionResult<UserProfile>> {
  const actor = await requireUser();
  return handleAction(userIdSchema, input, ({ userId }) => getUserProfile(actor, userId));
}

export async function listUsersAction(input: unknown): Promise<ActionResult<SafeUser[]>> {
  const actor = await requireRole(["ADMIN"]);
  return handleAction(listUsersSchema, input, ({ role }) => listUsers(actor, role));
}
