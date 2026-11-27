"use client";

import { useState, useTransition } from "react";
import type { Role } from "@prisma/client";
import { UserPlus, Users } from "lucide-react";
import { addProjectMemberAction, removeProjectMemberAction } from "@/actions/project.actions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Label, Select } from "@/components/ui/input";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROLE_LABEL } from "@/lib/navigation";

export type MemberRow = {
  userId: string;
  name: string;
  /** Only sent to admins. */
  email?: string;
  role: Role;
  pullRequestCount: number;
};

/**
 * Members of a project. Admins can add/remove members. After an action the
 * server calls revalidatePath, and Next.js sends the refreshed page back with
 * the action result, so the table updates by itself.
 */
export function ProjectMembersCard({
  projectId,
  members,
  canManage,
  candidates,
}: {
  projectId: string;
  members: MemberRow[];
  canManage: boolean;
  candidates: { id: string; name: string; role: Role }[];
}) {
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<{ success: boolean; error?: string }>, successText: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await action();
      setMessage(result.success ? { type: "success", text: successText } : { type: "error", text: result.error ?? "" });
      if (result.success) setSelected("");
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Members</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {message ? <Alert variant={message.type}>{message.text}</Alert> : null}

        {members.length === 0 ? (
          <EmptyState icon={Users} title="No members yet" description="Add developers and reviewers to this project." />
        ) : (
          <Table>
            <TableCaption>Project members</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="text-right">Pull requests</TableHead>
                {canManage ? <TableHead className="text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.userId}>
                  <TableCell>
                    <span className="font-medium text-zinc-900">{m.name}</span>
                    {m.email ? <span className="block text-xs text-zinc-500">{m.email}</span> : null}
                  </TableCell>
                  <TableCell>
                    <Badge variant={m.role === "REVIEWER" ? "success" : "info"}>{ROLE_LABEL[m.role]}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{m.pullRequestCount}</TableCell>
                  {canManage ? (
                    <TableCell className="text-right">
                      <ConfirmButton
                        size="sm"
                        variant="dangerSoft"
                        disabled={pending}
                        aria-label={`Remove ${m.name} from the project`}
                        dialog={{
                          title: "Remove member?",
                          description: `${m.name} will leave this project. Their pull requests are kept.`,
                          confirmLabel: "Remove",
                          tone: "danger",
                        }}
                        onConfirm={async () => {
                          // An error keeps the dialog open and is shown inside it.
                          setMessage(null);
                          const result = await removeProjectMemberAction({ projectId, userId: m.userId });
                          if (!result.success) return result.error;
                          setMessage({ type: "success", text: `${m.name} was removed.` });
                          return null;
                        }}
                      >
                        Remove
                      </ConfirmButton>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {canManage ? (
          <form
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              if (!selected) return;
              const name = candidates.find((c) => c.id === selected)?.name ?? "Member";
              run(() => addProjectMemberAction({ projectId, userId: selected }), `${name} was added.`);
            }}
          >
            <div className="flex-1">
              <Label htmlFor="add-member">Add a member</Label>
              <Select
                id="add-member"
                className="mt-1"
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                disabled={candidates.length === 0}
              >
                <option value="">{candidates.length ? "Choose a developer or reviewer…" : "Everyone is already a member"}</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({ROLE_LABEL[c.role]})
                  </option>
                ))}
              </Select>
            </div>
            <Button type="submit" loading={pending} disabled={!selected}>
              <UserPlus aria-hidden className="size-4" />
              Add
            </Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
