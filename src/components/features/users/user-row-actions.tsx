"use client";

import { useState, useTransition } from "react";
import type { Role } from "@prisma/client";
import { changeUserRoleAction } from "@/actions/account.actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { panelSurface } from "@/components/ui/card";
import { Label, Select } from "@/components/ui/input";
import { ROLE_LABEL } from "@/lib/navigation";
import { EditProfileForm } from "@/components/features/users/edit-profile-form";

const ROLES: Role[] = ["ADMIN", "DEVELOPER", "REVIEWER"];

/**
 * Admin controls for one user: edit name/email and change role.
 * You cannot change your own role (the server enforces it too), and the
 * server also refuses to demote the last admin.
 */
export function UserRowActions({
  user,
  isSelf,
}: {
  user: { id: string; name: string; email: string; role: Role };
  isSelf: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [role, setRole] = useState<Role>(user.role);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const selectId = `role-${user.id}`;

  function saveRole() {
    setMessage(null);
    startTransition(async () => {
      const result = await changeUserRoleAction({ userId: user.id, role });
      if (result.success) {
        setMessage({ type: "success", text: `${user.name} is now ${ROLE_LABEL[result.data.role]}. They will be asked to log in again.` });
      } else {
        setMessage({ type: "error", text: result.error });
        setRole(user.role);
      }
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <Label htmlFor={selectId} className="sr-only">
            Role for {user.name}
          </Label>
          <Select
            id={selectId}
            className="h-8 w-36"
            value={role}
            disabled={isSelf || pending}
            title={isSelf ? "You cannot change your own role." : undefined}
            onChange={(e) => setRole(e.target.value as Role)}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        </div>
        {!isSelf ? (
          <Button size="sm" variant="primary" loading={pending} disabled={role === user.role} onClick={saveRole}>
            Change role
          </Button>
        ) : (
          <span className="text-xs text-zinc-500">Your own role cannot be changed.</span>
        )}
        <Button
          size="sm"
          variant={editing ? "secondary" : "edit"}
          aria-label={editing ? `Close editing ${user.name}` : `Edit ${user.name}`}
          aria-expanded={editing}
          onClick={() => setEditing((v) => !v)}
        >
          {editing ? "Close" : "Edit"}
        </Button>
      </div>
      {message ? <Alert variant={message.type}>{message.text}</Alert> : null}
      {editing ? (
        <div className={panelSurface}>
          <EditProfileForm user={user} isSelf={isSelf} />
        </div>
      ) : null}
    </div>
  );
}
