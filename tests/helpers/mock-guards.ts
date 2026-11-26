import type { Role } from "@prisma/client";
import type { Actor } from "@/types/actor";
import { ROLE_HOME } from "@/authorization/role-paths";

/**
 * Fake replacements for src/authorization/guards.ts used in action tests.
 *
 * In each action test file:
 *   vi.mock("@/authorization/guards", () => import("../helpers/mock-guards"));
 *   import { setActor } from "../helpers/mock-guards";
 *
 * The real guards call `redirect()`, which throws. We imitate that by
 * throwing an Error whose message starts with "NEXT_REDIRECT".
 */
let currentActor: Actor | null = null;

export function setActor(actor: Actor | null): void {
  currentActor = actor;
}

export async function requireUser(): Promise<Actor> {
  if (!currentActor) throw new Error("NEXT_REDIRECT:/login");
  return currentActor;
}

export async function requireRole(allowed: Role[]): Promise<Actor> {
  const actor = await requireUser();
  if (!allowed.includes(actor.role)) {
    throw new Error(`NEXT_REDIRECT:${ROLE_HOME[actor.role]}`);
  }
  return actor;
}
