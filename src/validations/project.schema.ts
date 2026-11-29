import { z } from "zod";
import { idField, optionalGitHubRepositoryUrl, optionalText, requiredText } from "@/validations/common";

export const createProjectSchema = z.object({
  name: requiredText("Project name", 100),
  description: optionalText("Description", 1000),
  repositoryUrl: optionalGitHubRepositoryUrl("GitHub repository URL"),
});

export const updateProjectSchema = createProjectSchema.extend({
  id: idField("Project"),
});

export const projectIdSchema = z.object({
  projectId: idField("Project"),
});

export const projectMemberSchema = z.object({
  projectId: idField("Project"),
  userId: idField("User"),
});

/** What the form holds while typing (before trimming/transforming). */
export type CreateProjectFormValues = z.input<typeof createProjectSchema>;
/** What the server receives after validation. */
export type CreateProjectInput = z.output<typeof createProjectSchema>;
export type UpdateProjectInput = z.output<typeof updateProjectSchema>;
export type ProjectMemberInput = z.output<typeof projectMemberSchema>;
