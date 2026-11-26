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

// The id is not editable: the page passes the logged-in user's id, and the
// service only allows editing yourself (or anyone, for admins).
const formSchema = updateUserSchema.omit({ id: true });
type FormValues = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

export function EditProfileForm({ user }: { user: { id: string; name: string; email: string } }) {
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues, unknown, FormOutput>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: user.name, email: user.email },
  });

  async function onSubmit(values: FormOutput) {
    setSaved(null);
    const result = await updateUserAction({ ...values, id: user.id });
    if (!result.success) {
      applyServerErrors(setError, result, ["name", "email"]);
      return;
    }
    setSaved("Profile saved. Use the new email next time you log in.");
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="max-w-md space-y-4">
      <FormField id="profile-name" label="Full name" error={errors.name?.message}>
        <Input autoComplete="name" {...describedBy("profile-name", errors.name?.message)} {...register("name")} />
      </FormField>
      <FormField id="profile-email" label="Email" error={errors.email?.message}>
        <Input type="email" autoComplete="email" {...describedBy("profile-email", errors.email?.message)} {...register("email")} />
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <Button type="submit" loading={isSubmitting}>
        Save profile
      </Button>
    </form>
  );
}
