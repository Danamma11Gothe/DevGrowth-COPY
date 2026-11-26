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
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField, FormMessage } from "@/components/ui/form-controls";

/** Admin form: creates a Developer or Reviewer with an initial password. */
export function CreateUserForm({
  defaultRole = "DEVELOPER",
  onSuccess,
}: {
  defaultRole?: CreateUserInput["role"];
  onSuccess?: (user: SafeUser) => void;
}) {
  const [saved, setSaved] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserFormValues, unknown, CreateUserInput>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { name: "", email: "", password: "", role: defaultRole },
  });

  async function onSubmit(values: CreateUserInput) {
    setSaved(null);
    const result = await createUserAction(values);
    if (!result.success) {
      applyServerErrors(setError, result, ["name", "email", "password", "role"]);
      return;
    }
    reset({ name: "", email: "", password: "", role: defaultRole });
    setSaved(`${result.data.name} (${result.data.role.toLowerCase()}) created.`);
    onSuccess?.(result.data);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="user-name" label="Full name" error={errors.name?.message}>
          <Input autoComplete="off" {...describedBy("user-name", errors.name?.message)} {...register("name")} />
        </FormField>
        <FormField id="user-email" label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="off" {...describedBy("user-email", errors.email?.message)} {...register("email")} />
        </FormField>
        <FormField id="user-password" label="Initial password" hint="At least 8 characters." error={errors.password?.message}>
          <Input
            type="password"
            autoComplete="new-password"
            {...describedBy("user-password", errors.password?.message)}
            {...register("password")}
          />
        </FormField>
        <FormField id="user-role" label="Role" error={errors.role?.message}>
          <Select {...describedBy("user-role", errors.role?.message)} {...register("role")}>
            <option value="DEVELOPER">Developer</option>
            <option value="REVIEWER">Reviewer</option>
          </Select>
        </FormField>
      </div>
      <FormMessage type="error" message={errors.root?.server?.message} />
      <FormMessage type="success" message={saved} />
      <Button type="submit" loading={isSubmitting}>
        Create user
      </Button>
    </form>
  );
}
