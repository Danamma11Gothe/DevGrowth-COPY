"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { updateUserSchema } from "@/validations/developer.schema";
import { updateUserAction } from "@/actions/developer.actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

// The id is not editable: the page passes it, and the service only allows
// editing yourself (or anyone, for admins).
const formSchema = updateUserSchema.omit({ id: true });
type FormValues = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

/**
 * Edit a user's name. The email is shown read-only: it can't be changed
 * (the server ignores any email sent with an update).
 * `isSelf`: editing your own account (enables browser autofill for the name).
 */
export function EditProfileForm({
  user,
  isSelf = true,
  onDone,
}: {
  user: { id: string; name: string; email: string };
  isSelf?: boolean;
  onDone?: () => void;
}) {
  const prefix = `profile-${user.id}`;
  const emailHintId = `${prefix}-email-hint`;
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues, unknown, FormOutput>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: user.name },
  });

  async function onSubmit(values: FormOutput) {
    setSaved(null);
    const result = await updateUserAction({ id: user.id, name: values.name });
    if (!result.success) {
      applyServerErrors(setError, result, ["name"]);
      return;
    }
    setSaved("Saved.");
    onDone?.();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="max-w-md space-y-4">
      <FormField id={`${prefix}-name`} label="Full name" error={errors.name?.message}>
        <Input autoComplete={isSelf ? "name" : "off"} {...describedBy(`${prefix}-name`, errors.name?.message)} {...register("name")} />
      </FormField>
      {/* Read-only: not registered with the form, so it is never sent. */}
      <div>
        <Label htmlFor={`${prefix}-email`}>Email</Label>
        <Input
          id={`${prefix}-email`}
          type="email"
          value={user.email}
          readOnly
          aria-readonly="true"
          aria-describedby={emailHintId}
          className="mt-1"
        />
        <p id={emailHintId} className="mt-1 text-xs text-zinc-600">
          Email can&apos;t be changed.
        </p>
      </div>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <Button type="submit" loading={isSubmitting}>
        Save
      </Button>
    </form>
  );
}
