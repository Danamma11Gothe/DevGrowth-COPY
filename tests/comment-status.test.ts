import { describe, expect, it } from "vitest";
import type { CommentStatus } from "@prisma/client";
import { checkStatusTransition, type StatusChanger } from "@/services/comment-status";

/**
 * The expected table, written out independently of the implementation.
 * A = admin, R = project reviewer, D = PR developer, "" = forbidden for everyone.
 *
 * | From \ To      | OPEN | RESOLVED | DISPUTED | NOT_APPLICABLE |
 * | OPEN           |  -   |   AR     |   AD     |      AR        |
 * | DISPUTED       |  AR  |   AR     |   -      |      AR        |
 * | RESOLVED       |  AR  |   -      |   ""     |      ""        |
 * | NOT_APPLICABLE |  AR  |   ""     |   ""     |      -         |
 */
const EXPECTED: Record<CommentStatus, Record<CommentStatus, string>> = {
  OPEN: { OPEN: "", RESOLVED: "AR", DISPUTED: "AD", NOT_APPLICABLE: "AR" },
  DISPUTED: { OPEN: "AR", RESOLVED: "AR", DISPUTED: "", NOT_APPLICABLE: "AR" },
  RESOLVED: { OPEN: "AR", RESOLVED: "", DISPUTED: "", NOT_APPLICABLE: "" },
  NOT_APPLICABLE: { OPEN: "AR", RESOLVED: "", DISPUTED: "", NOT_APPLICABLE: "" },
};

const CHANGERS: Record<string, StatusChanger> = {
  A: "ADMIN",
  R: "PROJECT_REVIEWER",
  D: "PR_DEVELOPER",
};

const STATUSES: CommentStatus[] = ["OPEN", "RESOLVED", "DISPUTED", "NOT_APPLICABLE"];

describe("comment status transition table", () => {
  for (const from of STATUSES) {
    for (const to of STATUSES) {
      for (const [letter, changer] of Object.entries(CHANGERS)) {
        const shouldAllow = EXPECTED[from][to].includes(letter);
        it(`${from} -> ${to} by ${changer}: ${shouldAllow ? "allowed" : "forbidden"}`, () => {
          expect(checkStatusTransition(from, to, [changer]).allowed).toBe(shouldAllow);
        });
      }
    }
  }

  it("explains why a transition is refused", () => {
    expect(checkStatusTransition("OPEN", "OPEN", ["ADMIN"])).toEqual({
      allowed: false,
      reason: 'The comment is already "Open".',
    });
    expect(checkStatusTransition("RESOLVED", "DISPUTED", ["ADMIN"])).toEqual({
      allowed: false,
      reason: 'A comment cannot move from "Resolved" to "Disputed".',
    });
    expect(checkStatusTransition("OPEN", "RESOLVED", ["PR_DEVELOPER"])).toEqual({
      allowed: false,
      reason: 'You are not allowed to move this comment from "Open" to "Resolved".',
    });
  });

  it("an actor with several roles is allowed if any role is allowed", () => {
    expect(checkStatusTransition("OPEN", "DISPUTED", ["PROJECT_REVIEWER", "ADMIN"]).allowed).toBe(true);
  });

  it("nobody is allowed when the actor has no role on the comment", () => {
    expect(checkStatusTransition("OPEN", "RESOLVED", []).allowed).toBe(false);
  });
});
