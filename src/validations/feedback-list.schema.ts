import { z } from "zod";
import { COMMENT_STATUSES, SEVERITIES } from "@/validations/enums";

/**
 * Filters for the Review Feedback table. They live in the URL query string
 * (?status=OPEN&page=2), so anyone can type anything there. Every field uses
 * `.catch(...)`: an invalid value silently falls back to "no filter" (or to
 * page 1 / 20 rows) instead of crashing the page.
 */
export const PAGE_SIZES = [10, 20, 50] as const;
export const DEFAULT_PAGE_SIZE = 20;

const optionalId = z.string().trim().min(1).max(64).optional().catch(undefined);

/** "YYYY-MM-DD" that is a real calendar date (2026-02-30 is rejected). */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  })
  .optional()
  .catch(undefined);

export const feedbackFiltersSchema = z.object({
  /** Free-text search in the comment text and the pull request title. */
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .catch(undefined)
    .transform((value) => (value ? value : undefined)),
  developerId: optionalId,
  projectId: optionalId,
  categoryId: optionalId,
  severity: z.enum(SEVERITIES).optional().catch(undefined),
  status: z.enum(COMMENT_STATUSES).optional().catch(undefined),
  from: isoDate,
  to: isoDate,
  page: z.coerce.number().int().min(1).max(100_000).catch(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((n) => (PAGE_SIZES as readonly number[]).includes(n))
    .catch(DEFAULT_PAGE_SIZE),
});

export type FeedbackFilters = z.output<typeof feedbackFiltersSchema>;

type SearchParams = Record<string, string | string[] | undefined>;

/** Next.js searchParams -> safe, typed filters. Never throws. */
export function parseFeedbackSearchParams(searchParams: SearchParams): FeedbackFilters {
  const flat: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(searchParams)) {
    flat[key] = Array.isArray(value) ? value[0] : value;
  }
  return feedbackFiltersSchema.parse(flat);
}

/** Filters -> query string, leaving out empty values and defaults (short, shareable URLs). */
export function toFeedbackQueryString(filters: Partial<FeedbackFilters>): string {
  const params = new URLSearchParams();
  const entries: [string, string | number | undefined][] = [
    ["q", filters.q],
    ["developerId", filters.developerId],
    ["projectId", filters.projectId],
    ["categoryId", filters.categoryId],
    ["severity", filters.severity],
    ["status", filters.status],
    ["from", filters.from],
    ["to", filters.to],
    ["page", filters.page && filters.page > 1 ? filters.page : undefined],
    ["pageSize", filters.pageSize && filters.pageSize !== DEFAULT_PAGE_SIZE ? filters.pageSize : undefined],
  ];
  for (const [key, value] of entries) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  return params.toString();
}
