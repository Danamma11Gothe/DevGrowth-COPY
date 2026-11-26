import { z } from "zod";

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Email is required")
    .email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
  role: z.enum(["ADMIN", "DEVELOPER", "REVIEWER"]),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type LoginFormValues = z.input<typeof loginSchema>;

/**
 * The ONLY message shown when login fails, whatever the reason (unknown email,
 * wrong password, wrong role). A single message avoids revealing which
 * accounts exist or which role an account has.
 */
export const LOGIN_FAILED_MESSAGE = "Invalid email, password or role for this account.";