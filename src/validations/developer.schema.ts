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
  /**
   * Required (checked in the service) only when you change YOUR OWN email.
   * Name-only edits and admins editing other users do not need it.
   */
  currentPassword: z.string().max(72, "Password must be 72 characters or fewer.").optional(),
});

/** Change your own password (Settings / Profile). */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string({ error: "Enter your current password." }).min(1, "Enter your current password."),
    newPassword: passwordField,
    confirmPassword: z.string({ error: "Repeat the new password." }).min(1, "Repeat the new password."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    error: "The two new passwords do not match.",
  });

/** Admin changes another user's role. */
export const changeRoleSchema = z.object({
  userId: idField("User"),
  role: z.enum(["ADMIN", "DEVELOPER", "REVIEWER"], { error: "Choose a valid role." }),
});

export type ChangePasswordFormValues = z.input<typeof changePasswordSchema>;
export type ChangePasswordInput = z.output<typeof changePasswordSchema>;
export type ChangeRoleInput = z.output<typeof changeRoleSchema>;

export const userIdSchema = z.object({
  userId: idField("User"),
});

export const listUsersSchema = z.object({
  role: z.enum(["ADMIN", "DEVELOPER", "REVIEWER"]).optional(),
});

export type CreateUserFormValues = z.input<typeof createUserSchema>;
export type CreateUserInput = z.output<typeof createUserSchema>;
export type UpdateUserInput = z.output<typeof updateUserSchema>;
