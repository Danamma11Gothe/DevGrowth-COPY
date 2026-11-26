"use server";

import { requireRole, requireUser } from "@/authorization/guards";
import { handleAction } from "@/lib/action";
import { revalidateOnSuccess } from "@/lib/revalidate";
import type { ActionResult } from "@/types/action-result";
import { changePasswordSchema, changeRoleSchema } from "@/validations/developer.schema";
import { changeOwnPassword, changeUserRole, type AccountUser } from "@/services/account.service";

/** Any logged-in user changes THEIR OWN password (the id comes from the session). */
export async function changeOwnPasswordAction(input: unknown): Promise<ActionResult<{ changed: true }>> {
  const actor = await requireUser();
  return handleAction(changePasswordSchema, input, (data) => changeOwnPassword(actor, data));
}

/** Admin changes another user's role (rules in account.service.ts). */
export async function changeUserRoleAction(input: unknown): Promise<ActionResult<AccountUser>> {
  const actor = await requireRole(["ADMIN"]);
  const result = await handleAction(changeRoleSchema, input, (data) => changeUserRole(actor, data));
  return revalidateOnSuccess(result, () => ["/users", "/developers", "/reviewers", "/projects"]);
}
