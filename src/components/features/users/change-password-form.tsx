"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  changePasswordSchema,
  type ChangePasswordFormValues,
  type ChangePasswordInput,
} from "@/validations/developer.schema";
import { changeOwnPasswordAction } from "@/actions/account.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

/** Change your own password. The server checks the current password first. */
export function ChangePasswordForm() {
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordFormValues, unknown, ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });

  async function onSubmit(values: ChangePasswordInput) {
    setSaved(null);
    const result = await changeOwnPasswordAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["currentPassword", "newPassword", "confirmPassword"]);
      return;
    }
    reset();
    setSaved("Password changed. Use the new password next time you log in.");
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="max-w-md space-y-4">
      <FormField id="pw-current" label="Current password" error={errors.currentPassword?.message}>
        <Input type="password" autoComplete="current-password" {...describedBy("pw-current", errors.currentPassword?.message)} {...register("currentPassword")} />
      </FormField>
      <FormField id="pw-new" label="New password" hint="At least 8 characters." error={errors.newPassword?.message}>
        <Input type="password" autoComplete="new-password" {...describedBy("pw-new", errors.newPassword?.message)} {...register("newPassword")} />
      </FormField>
      <FormField id="pw-confirm" label="Repeat new password" error={errors.confirmPassword?.message}>
        <Input type="password" autoComplete="new-password" {...describedBy("pw-confirm", errors.confirmPassword?.message)} {...register("confirmPassword")} />
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <Button type="submit" loading={isSubmitting}>
        Change password
      </Button>
    </form>
  );
}
