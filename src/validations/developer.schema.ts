import { z } from "zod";
import { MANAGED_ROLES } from "@/validations/enums";
import { emailField, idField, passwordField, requiredText } from "@/validations/common";

/** Admin creates a DEVELOPER or REVIEWER account with an initial password. */
export const createUserSchema = z.object({
  name: requiredText("Name", 100),
  email: emailField,
  password: passwordField,
  role: z.enum(MANAGED_ROLES, { error: "Choose Developer or Reviewer." }),
});

export const updateUserSchema = z.object({
  id: idField("User"),
  name: requiredText("Name", 100),
  email: emailField,
});

export const userIdSchema = z.object({
  userId: idField("User"),
});

export const listUsersSchema = z.object({
  role: z.enum(["ADMIN", "DEVELOPER", "REVIEWER"]).optional(),
});

export type CreateUserFormValues = z.input<typeof createUserSchema>;
export type CreateUserInput = z.output<typeof createUserSchema>;
export type UpdateUserInput = z.output<typeof updateUserSchema>;
