"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { updateUserSchema } from "@/validations/developer.schema";
import { updateUserAction } from "@/actions/developer.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

// The id is not editable: the page passes it, and the service only allows
// editing yourself (or anyone, for admins).
const formSchema = updateUserSchema.omit({ id: true });
type FormValues = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

/**
 * Edit name and email.
 * `isSelf`: when you edit YOUR OWN account and change the email, a "Current
 * password" field appears; the server requires it (D4). Admins editing other
 * users do not see it.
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
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues, unknown, FormOutput>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: user.name, email: user.email, currentPassword: "" },
  });

  const emailChanged = (watch("email") ?? "").trim().toLowerCase() !== user.email;
  const needsPassword = isSelf && emailChanged;

  async function onSubmit(values: FormOutput) {
    setSaved(null);
    const result = await updateUserAction({
      ...values,
      id: user.id,
      currentPassword: needsPassword ? values.currentPassword : undefined,
    });
    if (!result.success) {
      applyServerErrors(setError, result, ["name", "email", "currentPassword"]);
      return;
    }
    setValue("currentPassword", "");
    setSaved(emailChanged && isSelf ? "Saved. Use your new email next time you log in." : "Saved.");
    onDone?.();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="max-w-md space-y-4">
      <FormField id={`${prefix}-name`} label="Full name" error={errors.name?.message}>
        <Input autoComplete={isSelf ? "name" : "off"} {...describedBy(`${prefix}-name`, errors.name?.message)} {...register("name")} />
      </FormField>
      <FormField id={`${prefix}-email`} label="Email" error={errors.email?.message}>
        <Input
          type="email"
          autoComplete={isSelf ? "email" : "off"}
          {...describedBy(`${prefix}-email`, errors.email?.message)}
          {...register("email")}
        />
      </FormField>
      {needsPassword ? (
        <FormField
          id={`${prefix}-current-password`}
          label="Current password"
          hint="Required to change the email you log in with."
          error={errors.currentPassword?.message}
        >
          <Input
            type="password"
            autoComplete="current-password"
            {...describedBy(`${prefix}-current-password`, errors.currentPassword?.message)}
            {...register("currentPassword")}
          />
        </FormField>
      ) : null}
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <Button type="submit" loading={isSubmitting}>
        Save
      </Button>
    </form>
  );
}
