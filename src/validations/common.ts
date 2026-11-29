import { z } from "zod";

/** Required text: trimmed, not empty, limited length. */
export function requiredText(label: string, max: number) {
  return z
    .string({ error: `${label} is required.` })
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} must be ${max} characters or fewer.`);
}

/**
 * Optional text: trimmed; an empty string becomes `null`.
 * (`null` lets an edit form CLEAR a previously saved value.)
 * Accepts null/undefined too, because a form validates on the client first and
 * then sends the already-transformed values to the server, which validates again.
 */
export function optionalText(label: string, max: number) {
  return z
    .string({ error: `${label} must be text.` })
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`)
    .nullish()
    .transform((value) => (value ? value : null));
}

/** A database id (cuid) sent by the client. Only checks it is non-empty. */
export function idField(label: string) {
  return z
    .string({ error: `${label} is required.` })
    .trim()
    .min(1, `${label} is required.`);
}

/** Email: trimmed + lower-cased BEFORE it is validated and saved. */
export const emailField = z
  .string({ error: "Email is required." })
  .trim()
  .toLowerCase()
  .min(1, "Email is required.")
  .max(254, "Email must be 254 characters or fewer.")
  .pipe(z.email("Enter a valid email address."));

/** Only http(s) links with a real domain name. */
export const urlField = z
  .string({ error: "URL is required." })
  .trim()
  .min(1, "URL is required.")
  .max(2048, "URL must be 2048 characters or fewer.")
  .pipe(
    z.url({
      protocol: /^https?$/,
      hostname: z.regexes.domain,
      error: "Enter a valid web address starting with http:// or https://",
    })
  );

export const GITHUB_REPOSITORY_URL_ERROR =
  "Enter a GitHub repository URL like https://github.com/owner/repository";

/**
 * https://github.com/<owner>/<repository>
 * owner: letters, digits and single hyphens (GitHub's own rule, max 39 chars).
 * repository: letters, digits, ".", "_" and "-" (max 100 chars).
 * A trailing "/" or ".git" is tolerated and removed when the value is saved.
 */
const GITHUB_REPOSITORY_URL =
  /^https:\/\/(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/i;

/**
 * Optional GitHub repository URL. Empty -> `null` (so an edit can disconnect
 * the repository). Valid values are normalised to
 * `https://github.com/<owner>/<repository>` in lower case: GitHub treats
 * owner/repository names case-insensitively, and Project.repositoryUrl is
 * unique, so "Company/BuildPulse" and "company/buildpulse" must compare equal.
 * Normalising again gives the same value, so the server can safely re-validate
 * what the browser already sent.
 */
export function optionalGitHubRepositoryUrl(label: string) {
  return z
    .string({ error: `${label} must be text.` })
    .trim()
    .max(2048, `${label} must be 2048 characters or fewer.`)
    .nullish()
    .transform((value, ctx) => {
      if (!value) return null;
      const match = GITHUB_REPOSITORY_URL.exec(value);
      const repository = match?.[2];
      if (!match || !repository || repository === "." || repository === "..") {
        ctx.addIssue({ code: "custom", message: GITHUB_REPOSITORY_URL_ERROR });
        return z.NEVER;
      }
      return `https://github.com/${match[1]}/${repository}`.toLowerCase();
    });
}

/**
 * Passwords are NOT trimmed (spaces can be part of a password).
 * bcrypt only uses the first 72 bytes, so longer passwords are rejected.
 */
export const passwordField = z
  .string({ error: "Password is required." })
  .min(8, "Password must be at least 8 characters.")
  .max(72, "Password must be 72 characters or fewer.");
