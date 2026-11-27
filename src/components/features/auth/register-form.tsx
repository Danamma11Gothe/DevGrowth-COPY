"use client";

import { useState } from "react";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff } from "lucide-react";
import { registerSchema, type RegisterFormValues, type RegisterInput } from "@/validations/auth.schema";
import { registerAction } from "@/actions/auth.actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { applyServerErrors, describedBy, FormField } from "@/components/ui/form-controls";

/** A password input with a Show/Hide toggle (the toggle never submits the form). */
function PasswordInput({
  id,
  error,
  autoComplete,
  shown,
  onToggle,
  label,
  ...field
}: UseFormRegisterReturn & {
  id: string;
  error?: string;
  autoComplete: string;
  shown: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <div className="relative">
      <Input
        type={shown ? "text" : "password"}
        autoComplete={autoComplete}
        className="pr-10"
        {...describedBy(id, error)}
        {...field}
      />
      <button
        type="button"
        onClick={onToggle}
        aria-label={shown ? `Hide ${label}` : `Show ${label}`}
        aria-pressed={shown}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-zinc-500 hover:text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        {shown ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
      </button>
    </div>
  );
}

/**
 * Self-registration form. There is no role field: every new account is a
 * Developer (the server enforces this too).
 * Data flow: zodResolver(registerSchema) in the browser -> registerAction
 * (validates again, rate limit, creates the user) -> redirect to
 * /login?registered=1. On failure: field errors, or one neutral message.
 */
export function RegisterForm() {
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues, unknown, RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: "", email: "", password: "", confirmPassword: "" },
  });

  async function onSubmit(values: RegisterInput) {
    // On success the action redirects, so it only returns on failure.
    const result = await registerAction(values);
    if (result && !result.success) {
      applyServerErrors(setError, { error: result.error, fieldErrors: result.fieldErrors }, [
        "name",
        "email",
        "password",
        "confirmPassword",
      ]);
      setValue("password", "");
      setValue("confirmPassword", "");
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {errors.root?.server?.message ? <Alert variant="error">{errors.root.server.message}</Alert> : null}

      <FormField id="register-name" label="Full name" error={errors.name?.message}>
        <Input autoComplete="name" {...describedBy("register-name", errors.name?.message)} {...register("name")} />
      </FormField>
      <FormField id="register-email" label="Email" error={errors.email?.message}>
        <Input
          type="email"
          autoComplete="email"
          {...describedBy("register-email", errors.email?.message)}
          {...register("email")}
        />
      </FormField>
      <FormField id="register-password" label="Password" hint="8 to 72 characters." error={errors.password?.message}>
        <PasswordInput
          id="register-password"
          label="password"
          autoComplete="new-password"
          error={errors.password?.message}
          shown={showPassword}
          onToggle={() => setShowPassword((v) => !v)}
          {...register("password")}
        />
      </FormField>
      <FormField id="register-confirm" label="Confirm password" error={errors.confirmPassword?.message}>
        <PasswordInput
          id="register-confirm"
          label="confirm password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          shown={showConfirm}
          onToggle={() => setShowConfirm((v) => !v)}
          {...register("confirmPassword")}
        />
      </FormField>

      <Button type="submit" loading={isSubmitting} className="w-full">
        {isSubmitting ? "Creating account…" : "Create account"}
      </Button>
    </form>
  );
}
