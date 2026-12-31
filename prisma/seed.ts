import {
  PrismaClient,
  Role,
  type CommentStatus,
  type PullRequestStatus,
  type ResourceType,
  type Severity,
} from "@prisma/client";
import { hashPassword } from "../src/auth/password";
import { shouldSeedDemoData } from "./seed-options";

const prisma = new PrismaClient();

/*
 * Idempotent seed: every row is upserted by a stable key with `update: {}`,
 * so running `npx prisma db seed` again creates no duplicates and changes nothing.
 *   users -> email | projects -> name | members -> (projectId, userId)
 *   PRs -> (projectId, number) | resources -> (categoryId, url)
 *   comments / progress history -> fixed ids ("seed-...")
 */

const categories = [
  { name: "Error Handling", description: "Missing or weak handling of failures and exceptions." },
  { name: "Null Safety", description: "Unchecked null or undefined values." },
  { name: "Testing", description: "Missing, weak, or flaky tests." },
  { name: "Code Reusability", description: "Duplicated code that should be shared." },
  { name: "API Handling", description: "Incorrect or fragile API calls and responses." },
  { name: "Naming Conventions", description: "Unclear or inconsistent names." },
  { name: "Input Validation", description: "Missing checks on user or external input." },
  { name: "Performance", description: "Slow or wasteful code." },
  { name: "Security", description: "Vulnerabilities and unsafe practices." },
];

// ---------------------------------------------------------------------------
// Demo data
// ---------------------------------------------------------------------------

type UserKey = "R1" | "R2" | "D1" | "D2" | "D3" | "D4" | "D5";

// Demo logins use firstname.lastname@gmail.com. Users are upserted BY EMAIL, so
// a database whose demo users already have these addresses gets no duplicates.
const demoUsers: Record<UserKey, { name: string; email: string; role: Role }> = {
  R1: { name: "Riley Chen", email: "riley.chen@gmail.com", role: Role.REVIEWER },
  R2: { name: "Morgan Patel", email: "morgan.patel@gmail.com", role: Role.REVIEWER },
  // Demo: Null Safety feedback in 3 distinct PRs (recurring)
  D1: { name: "Alex Kim", email: "alex.kim@gmail.com", role: Role.DEVELOPER },
  // Demo: 2 Testing comments in the SAME PR (not recurring)
  D2: { name: "Sam Rivera", email: "sam.rivera@gmail.com", role: Role.DEVELOPER },
  // Demo: one DISPUTED and one NOT_APPLICABLE comment
  D3: { name: "Jordan Lee", email: "jordan.lee@gmail.com", role: Role.DEVELOPER },
  // Demo: improving developer (old PRs had issues, recent PRs have none)
  D4: { name: "Taylor Brooks", email: "taylor.brooks@gmail.com", role: Role.DEVELOPER },
  D5: { name: "Casey Nguyen", email: "casey.nguyen@gmail.com", role: Role.DEVELOPER },
};

type ProjectKey = "A" | "B" | "C";

const demoProjects: Record<ProjectKey, { name: string; description: string; members: UserKey[] }> = {
  A: { name: "Atlas Web App", description: "Customer-facing web application.", members: ["R1", "D1", "D2", "D4"] },
  B: { name: "Beacon Mobile API", description: "REST API used by the mobile apps.", members: ["R2", "D1", "D3", "D5"] },
  C: { name: "Compass Data Pipeline", description: "Nightly data import and reporting jobs.", members: ["R1", "R2", "D3", "D4", "D5"] },
};

type PrSeed = {
  key: string;
  project: ProjectKey;
  number: number;
  developer: UserKey;
  title: string;
  status: PullRequestStatus;
  daysAgo: number;
};

const demoPullRequests: PrSeed[] = [
  { key: "A1", project: "A", number: 1, developer: "D1", title: "Add user profile page", status: "MERGED", daysAgo: 150 },
  { key: "A2", project: "A", number: 2, developer: "D2", title: "Add login form validation", status: "MERGED", daysAgo: 140 },
  { key: "A3", project: "A", number: 3, developer: "D4", title: "Refactor session handling", status: "MERGED", daysAgo: 170 },
  { key: "A4", project: "A", number: 4, developer: "D4", title: "Add password reset email", status: "MERGED", daysAgo: 160 },
  { key: "A5", project: "A", number: 5, developer: "D1", title: "Show notification badge", status: "CHANGES_REQUESTED", daysAgo: 40 },
  { key: "A6", project: "A", number: 6, developer: "D2", title: "Add checkout unit tests", status: "IN_REVIEW", daysAgo: 12 },
  { key: "A7", project: "A", number: 7, developer: "D4", title: "Add dark mode toggle", status: "MERGED", daysAgo: 20 },
  { key: "B1", project: "B", number: 1, developer: "D1", title: "Add order history endpoint", status: "MERGED", daysAgo: 90 },
  { key: "B2", project: "B", number: 2, developer: "D3", title: "Paginate products endpoint", status: "MERGED", daysAgo: 100 },
  { key: "B3", project: "B", number: 3, developer: "D5", title: "Rate limit login endpoint", status: "CLOSED", daysAgo: 75 },
  { key: "B4", project: "B", number: 4, developer: "D3", title: "Add image upload endpoint", status: "CHANGES_REQUESTED", daysAgo: 25 },
  { key: "B5", project: "B", number: 5, developer: "D5", title: "Cache category list", status: "OPEN", daysAgo: 5 },
  { key: "C1", project: "C", number: 1, developer: "D3", title: "Import CSV sales data", status: "MERGED", daysAgo: 120 },
  { key: "C2", project: "C", number: 2, developer: "D4", title: "Nightly aggregation job", status: "MERGED", daysAgo: 155 },
  { key: "C3", project: "C", number: 3, developer: "D5", title: "Add data quality checks", status: "MERGED", daysAgo: 60 },
  { key: "C4", project: "C", number: 4, developer: "D4", title: "Add retry to export job", status: "MERGED", daysAgo: 10 },
  { key: "C5", project: "C", number: 5, developer: "D5", title: "Stream large report files", status: "IN_REVIEW", daysAgo: 8 },
  { key: "C6", project: "C", number: 6, developer: "D3", title: "Add schema migration script", status: "OPEN", daysAgo: 3 },
];

type CommentSeed = [
  id: string,
  pr: string,
  reviewer: "R1" | "R2",
  category: string,
  severity: Severity,
  status: CommentStatus,
  text: string,
];

const demoComments: CommentSeed[] = [
  // A1 (Alex) — Null Safety #1
  ["c01", "A1", "R1", "Null Safety", "HIGH", "RESOLVED", "`user.address` can be undefined for new accounts; guard before reading `.city`."],
  ["c02", "A1", "R1", "Naming Conventions", "LOW", "RESOLVED", "Rename `data2` to something that describes the profile payload."],
  ["c03", "A1", "R1", "Error Handling", "MEDIUM", "RESOLVED", "The fetch failure is swallowed; show an error state to the user."],
  // A2 (Sam)
  ["c04", "A2", "R1", "Input Validation", "HIGH", "RESOLVED", "Email is only checked in the browser; validate it on the server too."],
  ["c05", "A2", "R1", "Naming Conventions", "LOW", "RESOLVED", "`handle()` is too generic; consider `handleLoginSubmit`."],
  ["c06", "A2", "R1", "Security", "CRITICAL", "RESOLVED", "Do not log the submitted password in the debug output."],
  // A3, A4 (Taylor, old)
  ["c07", "A3", "R1", "Error Handling", "HIGH", "RESOLVED", "Session refresh errors are ignored; the user stays logged in with an expired token."],
  ["c08", "A3", "R1", "Null Safety", "MEDIUM", "RESOLVED", "`session.user` may be null after logout; check before use."],
  ["c09", "A3", "R1", "Code Reusability", "LOW", "RESOLVED", "This cookie parsing duplicates the helper in lib/cookies.ts."],
  ["c10", "A4", "R1", "Error Handling", "HIGH", "RESOLVED", "If the mail provider is down the request crashes; catch the error and report it."],
  ["c11", "A4", "R1", "Security", "HIGH", "RESOLVED", "Reset tokens should expire; currently they are valid forever."],
  ["c12", "A4", "R1", "Testing", "MEDIUM", "RESOLVED", "Add a test for an expired or invalid reset token."],
  // A5 (Alex) — Null Safety #2
  ["c13", "A5", "R1", "Null Safety", "HIGH", "OPEN", "`notifications` is undefined while loading, so the badge crashes."],
  ["c14", "A5", "R1", "Performance", "MEDIUM", "OPEN", "The badge polls every second; a longer interval is enough."],
  // A6 (Sam) — two Testing comments in the SAME PR
  ["c15", "A6", "R1", "Testing", "MEDIUM", "OPEN", "The discount test only covers the happy path; add a case for an expired coupon."],
  ["c16", "A6", "R1", "Testing", "LOW", "OPEN", "This test depends on today's date; freeze time so it is not flaky."],
  ["c17", "A6", "R1", "Code Reusability", "LOW", "RESOLVED", "The cart fixture is duplicated in three tests; extract a factory."],
  // B1 (Alex) — Null Safety #3
  ["c18", "B1", "R2", "Null Safety", "HIGH", "RESOLVED", "Orders without a shipping address return null; the mapper assumes an object."],
  ["c19", "B1", "R2", "API Handling", "MEDIUM", "RESOLVED", "Return 404 instead of 200 with an empty body when the order is missing."],
  ["c20", "B1", "R2", "Performance", "MEDIUM", "RESOLVED", "N+1 query: load the order items together with the orders."],
  // B2 (Jordan)
  ["c21", "B2", "R2", "API Handling", "MEDIUM", "RESOLVED", "Include a next cursor so clients can paginate."],
  ["c22", "B2", "R2", "Input Validation", "MEDIUM", "RESOLVED", "`pageSize` is not capped; a client can request a million rows."],
  ["c23", "B2", "R2", "Performance", "LOW", "RESOLVED", "Add an index on `createdAt` for this sort order."],
  // B3 (Casey)
  ["c24", "B3", "R2", "Security", "HIGH", "RESOLVED", "Rate limit by account as well as by IP to slow down credential stuffing."],
  ["c25", "B3", "R2", "Error Handling", "MEDIUM", "RESOLVED", "Return 429 with Retry-After instead of a generic 500."],
  ["c26", "B3", "R2", "Naming Conventions", "LOW", "NOT_APPLICABLE", "Consider `limiter` instead of `rl`."],
  // B4 (Jordan) — DISPUTED
  ["c27", "B4", "R2", "Security", "HIGH", "DISPUTED", "Validate the uploaded file type on the server, not only by the file extension."],
  ["c28", "B4", "R2", "Input Validation", "HIGH", "OPEN", "There is no maximum file size."],
  ["c29", "B4", "R2", "Error Handling", "MEDIUM", "OPEN", "A failed upload leaves a partial file in storage."],
  // B5 (Casey)
  ["c30", "B5", "R2", "Performance", "MEDIUM", "OPEN", "The cache never expires, so categories edited by admins will not show up."],
  ["c31", "B5", "R2", "API Handling", "LOW", "OPEN", "Send an ETag so clients can revalidate cheaply."],
  // C1 (Jordan)
  ["c32", "C1", "R1", "Input Validation", "HIGH", "RESOLVED", "Rows with a missing amount are imported as 0; reject or report them."],
  ["c33", "C1", "R1", "Error Handling", "MEDIUM", "RESOLVED", "One bad row aborts the whole import without saying which line failed."],
  ["c34", "C1", "R1", "Testing", "MEDIUM", "RESOLVED", "Add a fixture with a malformed CSV file."],
  // C2 (Taylor, old)
  ["c35", "C2", "R2", "Error Handling", "HIGH", "RESOLVED", "Job failures are not reported anywhere; add alerting."],
  ["c36", "C2", "R2", "Naming Conventions", "LOW", "RESOLVED", "`tmp` and `tmp2` should be named after what they aggregate."],
  ["c37", "C2", "R2", "Performance", "MEDIUM", "RESOLVED", "The aggregation loads the whole table into memory."],
  // C3 (Casey)
  ["c38", "C3", "R1", "Testing", "MEDIUM", "RESOLVED", "The quality checks have no tests for the failure branch."],
  ["c39", "C3", "R1", "Code Reusability", "LOW", "RESOLVED", "Threshold checks are copy-pasted; make one reusable rule function."],
  // C5 (Casey)
  ["c40", "C5", "R2", "Performance", "HIGH", "OPEN", "Reading the whole file into memory before streaming defeats the purpose."],
  ["c41", "C5", "R2", "Error Handling", "MEDIUM", "OPEN", "If the client disconnects, the stream is never closed."],
  // C6 (Jordan) — NOT_APPLICABLE
  ["c42", "C6", "R1", "Performance", "LOW", "NOT_APPLICABLE", "Batch the ALTER statements into one transaction."],
  ["c43", "C6", "R1", "Code Reusability", "LOW", "OPEN", "This connection setup duplicates the one in db/config."],
  ["c44", "C6", "R1", "Security", "MEDIUM", "RESOLVED", "Do not print the connection string (with password) to the logs."],
];

/** Real, well-known documentation sites. */
const demoResources: Record<string, { title: string; url: string; type: ResourceType }[]> = {
  "Error Handling": [
    { title: "MDN: Control flow and error handling", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Control_flow_and_error_handling", type: "DOCUMENTATION" },
    { title: "MDN: try...catch", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/try...catch", type: "DOCUMENTATION" },
    { title: "Node.js: Errors", url: "https://nodejs.org/api/errors.html", type: "DOCUMENTATION" },
  ],
  "Null Safety": [
    { title: "TypeScript Handbook: Narrowing", url: "https://www.typescriptlang.org/docs/handbook/2/narrowing.html", type: "DOCUMENTATION" },
    { title: "MDN: Optional chaining (?.)", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/Optional_chaining", type: "DOCUMENTATION" },
    { title: "MDN: Nullish coalescing (??)", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/Nullish_coalescing", type: "DOCUMENTATION" },
  ],
  Testing: [
    { title: "Vitest guide", url: "https://vitest.dev/guide/", type: "DOCUMENTATION" },
    { title: "Testing Library docs", url: "https://testing-library.com/docs/", type: "DOCUMENTATION" },
    { title: "The Practical Test Pyramid (Martin Fowler)", url: "https://martinfowler.com/articles/practical-test-pyramid.html", type: "ARTICLE" },
  ],
  "Code Reusability": [
    { title: "Refactoring.Guru: Refactoring", url: "https://refactoring.guru/refactoring", type: "TUTORIAL" },
    { title: "React: Reusing logic with custom hooks", url: "https://react.dev/learn/reusing-logic-with-custom-hooks", type: "DOCUMENTATION" },
  ],
  "API Handling": [
    { title: "MDN: HTTP response status codes", url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Status", type: "DOCUMENTATION" },
    { title: "MDN: Using the Fetch API", url: "https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch", type: "DOCUMENTATION" },
  ],
  "Naming Conventions": [
    { title: "Google TypeScript Style Guide", url: "https://google.github.io/styleguide/tsguide.html", type: "DOCUMENTATION" },
    { title: "Clean Code concepts adapted for JavaScript", url: "https://github.com/ryanmcdermott/clean-code-javascript", type: "ARTICLE" },
  ],
  "Input Validation": [
    { title: "OWASP Input Validation Cheat Sheet", url: "https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html", type: "DOCUMENTATION" },
    { title: "Zod documentation", url: "https://zod.dev/", type: "DOCUMENTATION" },
  ],
  Performance: [
    { title: "MDN: Web performance", url: "https://developer.mozilla.org/en-US/docs/Web/Performance", type: "DOCUMENTATION" },
    { title: "web.dev", url: "https://web.dev/", type: "COURSE" },
    { title: "Prisma documentation", url: "https://www.prisma.io/docs", type: "DOCUMENTATION" },
  ],
  Security: [
    { title: "OWASP Top Ten", url: "https://owasp.org/www-project-top-ten/", type: "ARTICLE" },
    { title: "OWASP Cheat Sheet Series", url: "https://cheatsheetseries.owasp.org/", type: "DOCUMENTATION" },
    { title: "OWASP Password Storage Cheat Sheet", url: "https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html", type: "DOCUMENTATION" },
  ],
};

// ---------------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number, extraHours = 0) => new Date(Date.now() - days * DAY + extraHours * 60 * 60 * 1000);

async function seedCategories(): Promise<Map<string, string>> {
  for (const category of categories) {
    await prisma.mistakeCategory.upsert({ where: { name: category.name }, update: {}, create: category });
  }
  const rows = await prisma.mistakeCategory.findMany({ select: { id: true, name: true } });
  console.log(`Seeded ${categories.length} mistake categories.`);
  return new Map(rows.map((c) => [c.name, c.id]));
}

async function seedAdmin(): Promise<void> {
  const name = process.env.SEED_ADMIN_NAME;
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;

  if (!name || !email || !password) {
    throw new Error("Set SEED_ADMIN_NAME, SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env");
  }
  if (password.length < 8) {
    throw new Error("SEED_ADMIN_PASSWORD must be at least 8 characters.");
  }

  // Idempotent: an admin with this email already exists -> nothing to do.
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    console.log(`Admin user ready: ${email}`);
    return;
  }
  // The database already has an admin under another email (for example after
  // the admin's email was changed): do not create a second admin.
  if (await prisma.user.count({ where: { role: Role.ADMIN } })) {
    console.log("An admin already exists; SEED_ADMIN_EMAIL was not used.");
    return;
  }
  await prisma.user.create({
    data: { name, email, passwordHash: await hashPassword(password), role: Role.ADMIN },
  });
  console.log(`Admin user created: ${email}`);
}

async function seedDemoData(categoryIds: Map<string, string>): Promise<void> {
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (!demoPassword) {
    throw new Error(
      "SEED_DEMO_PASSWORD is not set. Add it to .env (at least 8 characters); all demo reviewers and developers use it to log in."
    );
  }
  if (demoPassword.length < 8) {
    throw new Error("SEED_DEMO_PASSWORD must be at least 8 characters.");
  }
  const categoryId = (name: string): string => {
    const id = categoryIds.get(name);
    if (!id) throw new Error(`Unknown category in seed data: ${name}`);
    return id;
  };

  // Users (hash once, reuse: bcrypt is slow on purpose)
  const passwordHash = await hashPassword(demoPassword);
  const userIds = {} as Record<UserKey, string>;
  for (const [key, user] of Object.entries(demoUsers) as [UserKey, (typeof demoUsers)[UserKey]][]) {
    const row = await prisma.user.upsert({
      where: { email: user.email },
      update: {},
      create: { ...user, passwordHash },
      select: { id: true },
    });
    userIds[key] = row.id;
  }

  // Projects + members
  const projectIds = {} as Record<ProjectKey, string>;
  for (const [key, project] of Object.entries(demoProjects) as [ProjectKey, (typeof demoProjects)[ProjectKey]][]) {
    const row = await prisma.project.upsert({
      where: { name: project.name },
      update: {},
      create: { name: project.name, description: project.description },
      select: { id: true },
    });
    projectIds[key] = row.id;
    for (const member of project.members) {
      await prisma.projectMember.upsert({
        where: { projectId_userId: { projectId: row.id, userId: userIds[member] } },
        update: {},
        create: { projectId: row.id, userId: userIds[member] },
      });
    }
  }

  // Pull requests
  const prs = new Map<string, { id: string; developerId: string; daysAgo: number }>();
  for (const pr of demoPullRequests) {
    const projectId = projectIds[pr.project];
    const row = await prisma.pullRequest.upsert({
      where: { projectId_number: { projectId, number: pr.number } },
      update: {},
      create: {
        projectId,
        number: pr.number,
        title: pr.title,
        status: pr.status,
        developerId: userIds[pr.developer],
        createdAt: daysAgo(pr.daysAgo),
      },
      select: { id: true, developerId: true },
    });
    prs.set(pr.key, { ...row, daysAgo: pr.daysAgo });
  }

  // Review comments + matching progress history
  let index = 0;
  for (const [id, prKey, reviewer, category, severity, status, text] of demoComments) {
    const pr = prs.get(prKey);
    if (!pr) throw new Error(`Unknown PR in seed data: ${prKey}`);
    const createdAt = daysAgo(pr.daysAgo - 1, index++ % 6); // a day after the PR was opened
    const catId = categoryId(category);

    await prisma.reviewComment.upsert({
      where: { id: `seed-${id}` },
      update: {},
      create: {
        id: `seed-${id}`,
        pullRequestId: pr.id,
        reviewerId: userIds[reviewer],
        categoryId: catId,
        severity,
        status,
        comment: text,
        createdAt,
      },
    });

    await prisma.progressHistory.upsert({
      where: { id: `seed-ph-flag-${id}` },
      update: {},
      create: {
        id: `seed-ph-flag-${id}`,
        developerId: pr.developerId,
        categoryId: catId,
        eventType: "MISTAKE_FLAGGED",
        pullRequestId: pr.id,
        createdAt,
      },
    });

    if (status === "RESOLVED") {
      const resolvedAt = new Date(Math.min(createdAt.getTime() + 2 * DAY, Date.now() - 60 * 60 * 1000));
      await prisma.progressHistory.upsert({
        where: { id: `seed-ph-res-${id}` },
        update: {},
        create: {
          id: `seed-ph-res-${id}`,
          developerId: pr.developerId,
          categoryId: catId,
          eventType: "MISTAKE_RESOLVED",
          pullRequestId: pr.id,
          createdAt: resolvedAt,
        },
      });
    }
  }

  // Learning resources
  let resourceCount = 0;
  for (const [category, resources] of Object.entries(demoResources)) {
    const catId = categoryId(category);
    for (const resource of resources) {
      await prisma.learningResource.upsert({
        where: { categoryId_url: { categoryId: catId, url: resource.url } },
        update: {},
        create: { title: resource.title, url: resource.url, resourceType: resource.type, categoryId: catId },
      });
      resourceCount++;
    }
  }

  console.log(
    `Demo data ready: ${Object.keys(demoUsers).length} users, ${Object.keys(demoProjects).length} projects, ` +
      `${demoPullRequests.length} pull requests, ${demoComments.length} review comments, ${resourceCount} learning resources.`
  );
}

async function main() {
  // Decided (and validated) before anything is written. See prisma/seed-options.ts.
  const withDemoData = shouldSeedDemoData();
  const categoryIds = await seedCategories();
  await seedAdmin();
  if (withDemoData) {
    await seedDemoData(categoryIds);
  } else {
    console.log("Demo data skipped (SEED_DEMO_DATA): only categories and the first admin were seeded.");
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
