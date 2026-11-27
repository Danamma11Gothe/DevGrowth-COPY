import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { hashPassword } from "@/auth/password";
import { AppError } from "@/lib/errors";
import { REGISTER_FAILED_MESSAGE, type RegisterInput } from "@/validations/auth.schema";

/**
 * Self-registration (public: nobody is logged in yet, so there is no actor).
 *
 * Rules:
 * - The role is ALWAYS DEVELOPER. Nothing from the request can change it.
 * - No project memberships: an admin adds the new developer to projects later.
 * - A taken email is never revealed: every failure becomes one neutral message,
 *   and the password is hashed FIRST so a duplicate costs about as much time
 *   as a real success (no account discovery by timing).
 * - passwordHash is never returned.
 */
const registeredUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

export type RegisteredUser = Prisma.UserGetPayload<{ select: typeof registeredUserSelect }>;

/** Kill switch: set ALLOW_SELF_REGISTRATION="false" to turn /register off. On when unset. */
export function isSelfRegistrationEnabled(): boolean {
  return process.env.ALLOW_SELF_REGISTRATION?.trim().toLowerCase() !== "false";
}

export async function registerDeveloper({ name, email, password }: RegisterInput): Promise<RegisteredUser> {
  // Hash before touching the database, on every path (see the rules above).
  const passwordHash = await hashPassword(password);
  try {
    return await db.user.create({
      data: { name, email, passwordHash, role: "DEVELOPER" },
      select: registeredUserSelect,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError("CONFLICT", REGISTER_FAILED_MESSAGE);
    }
    throw error;
  }
}
