"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createUserSchema,
  type CreateUserFormValues,
  type CreateUserInput,
} from "@/validations/developer.schema";
import { createUserAction } from "@/actions/developer.actions";
import type { SafeUser } from "@/services/developer.service";
import {
  applyServerErrors,
  FormField,
  FormMessage,
  inputClass,
  SubmitButton,
} from "@/components/ui/form-controls";

/** Admin form: creates a Developer (default) or Reviewer with an initial password. */
export function CreateDeveloperForm({ onSuccess }: { onSuccess?: (user: SafeUser) => void }) {
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserFormValues, unknown, CreateUserInput>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { name: "", email: "", password: "", role: "DEVELOPER" },
  });

  async function onSubmit(values: CreateUserInput) {
    setSaved(null);
    const result = await createUserAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["name", "email", "password", "role"]);
      return;
    }
    reset();
    setSaved(`${result.data.name} (${result.data.role.toLowerCase()}) created.`);
    onSuccess?.(result.data);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="max-w-md space-y-4">
      <FormField id="user-name" label="Full name" error={errors.name?.message}>
        <input id="user-name" className={inputClass} autoComplete="off" {...register("name")} />
      </FormField>
      <FormField id="user-email" label="Email" error={errors.email?.message}>
        <input id="user-email" type="email" className={inputClass} autoComplete="off" {...register("email")} />
      </FormField>
      <FormField id="user-password" label="Initial password (min. 8 characters)" error={errors.password?.message}>
        <input
          id="user-password"
          type="password"
          className={inputClass}
          autoComplete="new-password"
          {...register("password")}
        />
      </FormField>
      <FormField id="user-role" label="Role" error={errors.role?.message}>
        <select id="user-role" className={inputClass} {...register("role")}>
          <option value="DEVELOPER">Developer</option>
          <option value="REVIEWER">Reviewer</option>
        </select>
      </FormField>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <SubmitButton pending={isSubmitting}>Create user</SubmitButton>
    </form>
  );
}
