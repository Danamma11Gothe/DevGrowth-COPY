"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Tags } from "lucide-react";
import {
  createCategorySchema,
  type CategoryFormValues,
  type CreateCategoryInput,
} from "@/validations/category.schema";
import { createCategoryAction, deleteCategoryAction, updateCategoryAction } from "@/actions/category.actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Textarea } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cardSurface } from "@/components/ui/card";
import { cn } from "@/lib/cn";

export type CategoryRow = {
  id: string;
  name: string;
  description: string | null;
  comments: number;
  resources: number;
  progress: number;
};

function CategoryForm({
  category,
  onDone,
}: {
  category?: { id: string; name: string; description: string | null };
  onDone?: () => void;
}) {
  const prefix = category ? `cat-${category.id}` : "cat-new";
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CategoryFormValues, unknown, CreateCategoryInput>({
    resolver: zodResolver(createCategorySchema),
    defaultValues: { name: category?.name ?? "", description: category?.description ?? "" },
  });

  async function onSubmit(values: CreateCategoryInput) {
    setSaved(null);
    const result = category
      ? await updateCategoryAction({ ...values, id: category.id })
      : await createCategoryAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["name", "description"]);
      return;
    }
    if (!category) reset({ name: "", description: "" });
    setSaved(category ? "Category saved." : `Category "${result.data.name}" created.`);
    onDone?.();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
      <FormField id={`${prefix}-name`} label="Name" error={errors.name?.message}>
        <Input {...describedBy(`${prefix}-name`, errors.name?.message)} {...register("name")} />
      </FormField>
      <FormField id={`${prefix}-description`} label="Description (optional)" error={errors.description?.message}>
        <Textarea rows={2} {...describedBy(`${prefix}-description`, errors.description?.message)} {...register("description")} />
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <Button type="submit" size="sm" loading={isSubmitting}>
        {category ? "Save" : "Add category"}
      </Button>
    </form>
  );
}

/** Admin category management. Delete is refused by the server while anything uses the category. */
export function CategoryManager({ categories }: { categories: CategoryRow[] }) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  /** Runs after the user confirms. An error message keeps the dialog open and is shown there. */
  async function remove(category: CategoryRow): Promise<string | null> {
    setMessage(null);
    const result = await deleteCategoryAction({ id: category.id });
    if (!result.success) return result.error;
    setMessage({ type: "success", text: `"${category.name}" was deleted.` });
    return null;
  }

  return (
    <div className="space-y-6">
      <div className={cn(cardSurface, "max-w-md p-6")}>
        <h2 className="mb-3 text-sm font-semibold text-zinc-900">New category</h2>
        <CategoryForm />
      </div>

      {message ? <Alert variant={message.type}>{message.text}</Alert> : null}

      {categories.length === 0 ? (
        <EmptyState icon={Tags} title="No categories yet" />
      ) : (
        <Table>
          <TableCaption>Mistake categories</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Comments</TableHead>
              <TableHead className="text-right">Resources</TableHead>
              <TableHead className="text-right">Progress records</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {categories.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="min-w-56">
                  {editingId === c.id ? (
                    <CategoryForm category={c} onDone={() => setEditingId(null)} />
                  ) : (
                    <>
                      <span className="font-medium text-zinc-900">{c.name}</span>
                      {c.description ? <span className="block text-xs text-zinc-500">{c.description}</span> : null}
                    </>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{c.comments}</TableCell>
                <TableCell className="text-right tabular-nums">{c.resources}</TableCell>
                <TableCell className="text-right tabular-nums">{c.progress}</TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant={editingId === c.id ? "secondary" : "edit"}
                      aria-label={editingId === c.id ? `Close editing ${c.name}` : `Edit ${c.name}`}
                      onClick={() => setEditingId(editingId === c.id ? null : c.id)}
                    >
                      {editingId === c.id ? "Close" : "Edit"}
                    </Button>
                    <ConfirmButton
                      size="sm"
                      variant="dangerSoft"
                      aria-label={`Delete ${c.name}`}
                      title={c.comments + c.resources + c.progress > 0 ? "In use: it can be renamed but not deleted." : undefined}
                      dialog={{
                        title: "Delete category?",
                        description: `"${c.name}" will be permanently deleted.`,
                        confirmLabel: "Delete",
                        tone: "danger",
                      }}
                      onConfirm={() => remove(c)}
                    >
                      Delete
                    </ConfirmButton>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
