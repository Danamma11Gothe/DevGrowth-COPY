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

/**
 * Self-registration. There is deliberately NO role field: z.object() drops
 * unknown keys, so a forged { role: "ADMIN" } simply disappears, and the
 * service hard-codes DEVELOPER anyway. (bcrypt only uses the first 72 bytes,
 * hence the maximum.)
 */
export const registerSchema = z
  .object({
    name: z
      .string({ error: "Enter your full name." })
      .trim()
      .min(2, "Name must be at least 2 characters.")
      .max(80, "Name must be at most 80 characters."),
    email: z
      .string({ error: "Enter your email." })
      .trim()
      .toLowerCase()
      .min(1, "Enter your email.")
      .email("Enter a valid email address"),
    password: z
      .string({ error: "Enter a password." })
      .min(8, "Password must be at least 8 characters.")
      .max(72, "Password must be at most 72 characters."),
    confirmPassword: z.string({ error: "Repeat the password." }).min(1, "Repeat the password."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  });

export type RegisterInput = z.output<typeof registerSchema>;
export type RegisterFormValues = z.input<typeof registerSchema>;

/** The ONE message for any account-creation failure (never reveals that an email is taken). */
export const REGISTER_FAILED_MESSAGE = "We couldn't create this account. If you already have one, sign in.";

/** Shown when ALLOW_SELF_REGISTRATION="false". */
export const REGISTRATION_CLOSED_MESSAGE = "Registration is closed. Ask an admin for an account.";
export type LoginFormValues = z.input<typeof loginSchema>;

/**
 * The ONLY message shown when login fails, whatever the reason (unknown email,
 * wrong password, wrong role). A single message avoids revealing which
 * accounts exist or which role an account has.
 */
export const LOGIN_FAILED_MESSAGE = "Invalid email, password or role for this account.";