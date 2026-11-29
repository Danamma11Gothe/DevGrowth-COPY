/**
 * The small, fixed data set created by e2e/setup/seed.ts.
 * Specs refer to these names; ids are looked up in the database when needed.
 * Emails use the reserved ".test" domain, so they can never be real addresses.
 */
export const USERS = {
  admin: { name: "Ada Admin", email: "e2e.admin@example.test", role: "ADMIN" },
  dev: { name: "Dana Dev", email: "e2e.dev@example.test", role: "DEVELOPER" },
  otherDev: { name: "Omar Other", email: "e2e.other@example.test", role: "DEVELOPER" },
  reviewer: { name: "Riley Reviewer", email: "e2e.reviewer@example.test", role: "REVIEWER" },
  betaReviewer: { name: "Bea Beta", email: "e2e.beta@example.test", role: "REVIEWER" },
  // used by single scenarios only
  promote: { name: "Pat Promote", email: "e2e.promote@example.test", role: "REVIEWER" },
  doomed: { name: "Del Doomed", email: "e2e.doomed@example.test", role: "DEVELOPER" },
  roleChange: { name: "Rory Rolechange", email: "e2e.rolechange@example.test", role: "REVIEWER" },
  rateLimited: { name: "Rae Ratelimit", email: "e2e.ratelimit@example.test", role: "DEVELOPER" },
  keyboard: { name: "Kai Keyboard", email: "e2e.keyboard@example.test", role: "DEVELOPER" },
} as const;

export type UserKey = keyof typeof USERS;

export const PROJECTS = {
  alpha: "E2E Alpha",
  /** Riley Reviewer and Dana Dev are NOT members of Beta. */
  beta: "E2E Beta",
} as const;

export const CATEGORIES = ["Null Safety", "Testing", "Security"] as const;

export const RESOURCE = { title: "Null safety guide", url: "https://example.test/null-safety" };

export const PRS = {
  danaOne: "Dana PR one",
  danaTwo: "Dana PR two",
  danaThree: "Dana PR three",
  omarAlpha: "Omar alpha PR",
  omarBeta: "Omar beta PR",
} as const;

/** Comment texts. The "SECRET" ones must never be shown to Dana or Riley. */
export const COMMENTS = {
  danaResolved: "Check for null before using user.profile.",
  danaOpen: "Handle the missing address case.",
  danaTesting: "Add a test for the empty cart.",
  danaDisputed: "Sanitize the HTML output.",
  omarAlphaSecret: "OMAR-ONLY feedback about the alpha PR.",
  betaSecret: "BETA-SECRET feedback only Beta members may see.",
} as const;
