"use client";

import { useState } from "react";
import type { ResourceType } from "@prisma/client";
import { deleteLearningResourceAction } from "@/actions/learning-resource.actions";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { panelSurface } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { LearningResourceForm } from "@/components/features/learning/learning-resource-form";

/** Admin-only Edit / Delete controls for one resource. The page refreshes via revalidatePath. */
export function ResourceAdminActions({
  resource,
  categories,
}: {
  resource: { id: string; title: string; description: string | null; url: string; resourceType: ResourceType; categoryId: string };
  categories: { id: string; name: string }[];
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <div className={cn(panelSurface, "mt-3")}>
        <LearningResourceForm
          resource={resource}
          categories={categories}
          onSuccess={() => setEditing(false)}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <Button size="sm" variant="edit" onClick={() => setEditing(true)} aria-label={`Edit ${resource.title}`}>
        Edit
      </Button>
      <ConfirmButton
        size="sm"
        variant="dangerSoft"
        aria-label={`Delete ${resource.title}`}
        dialog={{
          title: "Delete resource?",
          description: `"${resource.title}" will be permanently deleted.`,
          confirmLabel: "Delete",
          tone: "danger",
        }}
        onConfirm={async () => {
          // An error keeps the dialog open and is shown inside it.
          const result = await deleteLearningResourceAction({ id: resource.id });
          return result.success ? null : result.error;
        }}
      >
        Delete
      </ConfirmButton>
    </div>
  );
}
