import type { Role } from "@prisma/client";

/**
 * "Who is doing this?" — the logged-in user, taken from the session by the
 * server action (never from client input) and passed to every service.
 */
export type Actor = {
  id: string;
  role: Role;
};
