"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquareText, SearchX } from "lucide-react";
import type { FeedbackFilterOptions, FeedbackPage } from "@/services/feedback-list.service";
import {
  PAGE_SIZES,
  toFeedbackQueryString,
  type FeedbackFilters,
} from "@/validations/feedback-list.schema";
import { COMMENT_STATUSES, SEVERITIES } from "@/validations/enums";
import { useFeedbackList } from "@/hooks/use-feedback-list";
import { COMMENT_STATUS_LABELS, humanize } from "@/lib/format";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { FeedbackItemsTable } from "@/components/features/review/feedback-items-table";

type Patch = Partial<Omit<FeedbackFilters, "page">> & { page?: number };

/**
 * Searchable, filterable, paginated Review Feedback table.
 * The filters are mirrored into the URL (?status=OPEN&page=2) so a filtered
 * view can be bookmarked or shared. The server re-validates every filter and
 * applies the user's role scope, so editing the URL can never widen access.
 */
export function FeedbackExplorer({
  initialFilters,
  initialPage,
  options,
  basePath,
  showDeveloperFilter,
}: {
  initialFilters: FeedbackFilters;
  initialPage: FeedbackPage;
  options: FeedbackFilterOptions;
  basePath: string;
  showDeveloperFilter: boolean;
}) {
  const [filters, setFilters] = useState<FeedbackFilters>(initialFilters);
  const [searchDraft, setSearchDraft] = useState(initialFilters.q ?? "");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { data, isFetching, isError, error, isPlaceholderData } = useFeedbackList(filters, {
    filters: initialFilters,
    page: initialPage,
  });

  // Keep the address bar in sync (Next.js 15 supports the native History API).
  useEffect(() => {
    const qs = toFeedbackQueryString(filters);
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
  }, [filters]);

  /** Any filter change goes back to page 1, unless a page is given. */
  function apply(patch: Patch) {
    setFilters((prev) => ({ ...prev, ...patch, page: patch.page ?? 1 }));
  }

  function onSearchChange(value: string) {
    setSearchDraft(value);
    clearTimeout(searchTimer.current);
    // wait until the user stops typing for a moment
    searchTimer.current = setTimeout(() => apply({ q: value.trim() || undefined }), 350);
  }

  function clearAll() {
    setSearchDraft("");
    setFilters((prev) => ({
      pageSize: prev.pageSize,
      page: 1,
      q: undefined,
      developerId: undefined,
      projectId: undefined,
      categoryId: undefined,
      severity: undefined,
      status: undefined,
      from: undefined,
      to: undefined,
    }));
  }

  const hasFilters = Boolean(
    filters.q || filters.developerId || filters.projectId || filters.categoryId || filters.severity || filters.status || filters.from || filters.to
  );
  const firstRow = data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0;
  const lastRow = data ? Math.min(data.page * data.pageSize, data.total) : 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardContent>
          <form
            role="search"
            aria-label="Filter review feedback"
            onSubmit={(e) => e.preventDefault()}
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="sm:col-span-2">
              <Label htmlFor="fb-q">Search</Label>
              <Input
                id="fb-q"
                type="search"
                className="mt-1"
                placeholder="Comment text or pull request title"
                value={searchDraft}
                maxLength={100}
                onChange={(e) => onSearchChange(e.target.value)}
              />
            </div>
            {showDeveloperFilter ? (
              <FilterSelect
                id="fb-developer"
                label="Developer"
                value={filters.developerId}
                options={options.developers.map((d) => ({ value: d.id, label: d.name }))}
                onChange={(developerId) => apply({ developerId })}
              />
            ) : null}
            <FilterSelect
              id="fb-project"
              label="Project"
              value={filters.projectId}
              options={options.projects.map((p) => ({ value: p.id, label: p.name }))}
              onChange={(projectId) => apply({ projectId })}
            />
            <FilterSelect
              id="fb-category"
              label="Category"
              value={filters.categoryId}
              options={options.categories.map((c) => ({ value: c.id, label: c.name }))}
              onChange={(categoryId) => apply({ categoryId })}
            />
            <FilterSelect
              id="fb-severity"
              label="Severity"
              value={filters.severity}
              options={SEVERITIES.map((s) => ({ value: s, label: humanize(s) }))}
              onChange={(severity) => apply({ severity: severity as FeedbackFilters["severity"] })}
            />
            <FilterSelect
              id="fb-status"
              label="Status"
              value={filters.status}
              options={COMMENT_STATUSES.map((s) => ({ value: s, label: COMMENT_STATUS_LABELS[s] }))}
              onChange={(status) => apply({ status: status as FeedbackFilters["status"] })}
            />
            <div>
              <Label htmlFor="fb-from">From</Label>
              <Input
                id="fb-from"
                type="date"
                className="mt-1"
                value={filters.from ?? ""}
                onChange={(e) => apply({ from: e.target.value || undefined })}
              />
            </div>
            <div>
              <Label htmlFor="fb-to">To</Label>
              <Input
                id="fb-to"
                type="date"
                className="mt-1"
                value={filters.to ?? ""}
                onChange={(e) => apply({ to: e.target.value || undefined })}
              />
            </div>
            <div className="flex items-end">
              <Button variant="secondary" onClick={clearAll} disabled={!hasFilters}>
                Clear filters
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {isError ? <Alert variant="error">{error instanceof Error ? error.message : "Could not load feedback."}</Alert> : null}

      <div aria-live="polite" className="text-sm text-zinc-600">
        {data ? (data.total ? `Showing ${firstRow}–${lastRow} of ${data.total}` : "No results") : "Loading…"}
        {isFetching ? <span className="ml-2 text-zinc-400">Updating…</span> : null}
      </div>

      {!data ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={hasFilters ? SearchX : MessageSquareText}
          title={hasFilters ? "No feedback matches these filters" : "No review feedback yet"}
          description={hasFilters ? "Try removing a filter or widening the date range." : undefined}
          action={
            hasFilters ? (
              <Button variant="secondary" size="sm" onClick={clearAll}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className={isPlaceholderData ? "opacity-60 transition-opacity" : undefined}>
          <FeedbackItemsTable items={data.items} basePath={basePath} showDeveloper={showDeveloperFilter} />
        </div>
      )}

      {data && data.total > 0 ? (
        <nav aria-label="Pagination" className="flex flex-col items-center justify-between gap-3 sm:flex-row">
          <div className="flex items-center gap-2 text-sm">
            <Label htmlFor="fb-page-size" className="font-normal text-zinc-600">
              Rows per page
            </Label>
            <Select
              id="fb-page-size"
              className="w-20"
              value={filters.pageSize}
              onChange={(e) => apply({ pageSize: Number(e.target.value) })}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={data.page <= 1 || isFetching}
              onClick={() => apply({ page: data.page - 1 })}
            >
              Previous
            </Button>
            <span className="text-sm text-zinc-600">
              Page {data.page} of {data.pageCount}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={data.page >= data.pageCount || isFetching}
              onClick={() => apply({ page: data.page + 1 })}
            >
              Next
            </Button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}

function FilterSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string | undefined;
  options: { value: string; label: string }[];
  onChange: (value: string | undefined) => void;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} className="mt-1" value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">All</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
}
