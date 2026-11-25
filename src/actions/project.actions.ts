"use server";

import { requireRole, requireUser } from "@/authorization/guards";
import { handleAction, runAction } from "@/lib/action";
import type { ActionResult } from "@/types/action-result";
import {
  createProjectSchema,
  projectIdSchema,
  projectMemberSchema,
  updateProjectSchema,
} from "@/validations/project.schema";
import {
  addProjectMember,
  createProject,
  deleteProject,
  getProjectDetails,
  listProjectMembers,
  listProjects,
  removeProjectMember,
  updateProject,
  type ProjectMemberRow,
  type ProjectSummary,
} from "@/services/project.service";

/*
 * Server actions are thin:
 *   1. auth guard (who are you?)  2. Zod validation  3. call the service.
 * No revalidatePath yet: there are no project pages in Phase 2.
 */

export async function createProjectAction(
  input: unknown
): Promise<ActionResult<ProjectSummary>> {
  const actor = await requireRole(["ADMIN"]);
  return handleAction(createProjectSchema, input, (data) => createProject(actor, data));
}

export async function updateProjectAction(
  input: unknown
): Promise<ActionResult<ProjectSummary>> {
  const actor = await requireRole(["ADMIN"]);
  return handleAction(updateProjectSchema, input, (data) => updateProject(actor, data));
}

export async function deleteProjectAction(
  input: unknown
): Promise<ActionResult<{ id: string }>> {
  const actor = await requireRole(["ADMIN"]);
  return handleAction(projectIdSchema, input, ({ projectId }) =>
    deleteProject(actor, projectId)
  );
}

export async function getProjectDetailsAction(
  input: unknown
): Promise<ActionResult<ProjectSummary>> {
  const actor = await requireUser();
  return handleAction(projectIdSchema, input, ({ projectId }) =>
    getProjectDetails(actor, projectId)
  );
}

export async function listProjectsAction(): Promise<ActionResult<ProjectSummary[]>> {
  const actor = await requireUser();
  return runAction(() => listProjects(actor));
}

export async function addProjectMemberAction(
  input: unknown
): Promise<ActionResult<{ projectId: string; userId: string }>> {
  const actor = await requireRole(["ADMIN"]);
  return handleAction(projectMemberSchema, input, (data) => addProjectMember(actor, data));
}

export async function removeProjectMemberAction(
  input: unknown
): Promise<ActionResult<{ projectId: string; userId: string }>> {
  const actor = await requireRole(["ADMIN"]);
  return handleAction(projectMemberSchema, input, (data) =>
    removeProjectMember(actor, data)
  );
}

export async function listProjectMembersAction(
  input: unknown
): Promise<ActionResult<ProjectMemberRow[]>> {
  const actor = await requireUser();
  return handleAction(projectIdSchema, input, ({ projectId }) =>
    listProjectMembers(actor, projectId)
  );
}
