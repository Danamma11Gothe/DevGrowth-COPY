"use client";

import { useState, useTransition } from "react";
import type { PullRequestStatus } from "@prisma/client";
import { updatePullRequestStatusAction } from "@/actions/pull-request.actions";
import { PULL_REQUEST_STATUSES } from "@/validations/enums";
import { humanize } from "@/lib/format";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label, Select } from "@/components/ui/input";

/** Reviewers on the project can change only the status (not title/description). */
export function PullRequestStatusControl({ id, status }: { id: string; status: PullRequestStatus }) {
  const [value, setValue] = useState<PullRequestStatus>(status);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        setMessage(null);
        startTransition(async () => {
          const result = await updatePullRequestStatusAction({ id, status: value });
          setMessage(result.success ? { type: "success", text: "Status updated." } : { type: "error", text: result.error });
        });
      }}
    >
      <div>
        <Label htmlFor="pr-status-control">Pull request status</Label>
        <Select
          id="pr-status-control"
          className="mt-1 sm:w-56"
          value={value}
          onChange={(e) => setValue(e.target.value as PullRequestStatus)}
        >
          {PULL_REQUEST_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </Select>
      </div>
      <Button type="submit" variant="secondary" loading={pending} disabled={value === status}>
        Update status
      </Button>
      {message ? <Alert variant={message.type} className="sm:ml-2">{message.text}</Alert> : null}
    </form>
  );
}
