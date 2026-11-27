"use client";

import { useState, useTransition } from "react";
import type { ResourceType } from "@prisma/client";
import { deleteLearningResourceAction } from "@/actions/learning-resource.actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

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
      <Button
        size="sm"
        variant="dangerSoft"
        disabled={pending}
        aria-label={`Delete ${resource.title}`}
        onClick={() => {
          if (!window.confirm(`Delete "${resource.title}"?`)) return;
          setError(null);
          startTransition(async () => {
            const result = await deleteLearningResourceAction({ id: resource.id });
            if (!result.success) setError(result.error);
          });
        }}
      >
        Delete
      </Button>
      {error ? <Alert variant="error">{error}</Alert> : null}
    </div>
  );
}
