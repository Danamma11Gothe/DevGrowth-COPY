"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ClipboardCheck, Code, Eye, EyeOff, ShieldCheck, type LucideIcon } from "lucide-react";
import {
  LOGIN_FAILED_MESSAGE,
  loginSchema,
  type LoginFormValues,
  type LoginInput,
} from "@/validations/auth.schema";
import { loginAction } from "@/actions/auth.actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/input";
import { cn } from "@/lib/cn";

type RoleOption = {
  value: LoginInput["role"];
  label: string;
  description: string;
  icon: LucideIcon;
};

const ROLE_OPTIONS: RoleOption[] = [
  { value: "ADMIN", label: "Admin", description: "Manage projects, people and learning resources.", icon: ShieldCheck },
  { value: "DEVELOPER", label: "Developer", description: "See your pull requests, feedback and progress.", icon: Code },
  { value: "REVIEWER", label: "Reviewer", description: "Review pull requests and guide developers.", icon: ClipboardCheck },
];

/**
 * Data flow:
 *   pick a role card -> type email + password -> zodResolver(loginSchema) checks the
 *   format in the browser -> loginAction (server) validates again and calls
 *   signIn -> on success the server redirects to the role's dashboard;
 *   on failure we show ONE generic message.
 */
export function LoginForm() {
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues, unknown, LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const selectedRole = watch("role");

  async function onSubmit(values: LoginInput) {
    setServerError(null);
    // On success the action redirects (the page changes), so it only returns on failure.
    const result = await loginAction(values);
    if (result && !result.success) {
      setServerError(result.error || LOGIN_FAILED_MESSAGE);
      setValue("password", "");
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6">
      <fieldset>
        <legend className="mb-3 text-sm font-medium text-zinc-800">Sign in as</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {ROLE_OPTIONS.map(({ value, label, description, icon: Icon }) => (
            <label
              key={value}
              className={cn(
                "relative flex cursor-pointer flex-col gap-2 rounded-lg border bg-white p-4 shadow-sm transition",
                "hover:border-indigo-300 hover:shadow",
                "has-checked:border-indigo-600 has-checked:ring-1 has-checked:ring-indigo-600",
                "has-focus-visible:ring-2 has-focus-visible:ring-indigo-500 has-focus-visible:ring-offset-2",
                "border-zinc-200"
              )}
            >
              {/* A real radio button: arrow keys and Space work out of the box. */}
              <input type="radio" value={value} className="sr-only" {...register("role")} />
              <span
                className={cn(
                  "flex size-9 items-center justify-center rounded-md",
                  selectedRole === value ? "bg-indigo-600 text-white" : "bg-zinc-100 text-zinc-600"
                )}
              >
                <Icon aria-hidden className="size-5" />
              </span>
              <span className="text-sm font-semibold text-zinc-900">{label}</span>
              <span className="text-xs leading-snug text-zinc-500">{description}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {selectedRole ? (
        <div className="space-y-4">
          {serverError ? <Alert variant="error">{serverError}</Alert> : null}

          <div>
            <Label htmlFor="login-email">Email</Label>
            <Input
              id="login-email"
              type="email"
              autoComplete="username"
              autoFocus
              className="mt-1"
              invalid={!!errors.email}
              aria-describedby={errors.email ? "login-email-error" : undefined}
              {...register("email")}
            />
            <FieldError id="login-email-error" message={errors.email?.message} />
          </div>

          <div>
            <Label htmlFor="login-password">Password</Label>
            <div className="relative mt-1">
              <Input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                className="pr-10"
                invalid={!!errors.password}
                aria-describedby={errors.password ? "login-password-error" : undefined}
                {...register("password")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-zinc-500 hover:text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                {showPassword ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
              </button>
            </div>
            <FieldError id="login-password-error" message={errors.password?.message} />
          </div>

          <Button type="submit" loading={isSubmitting} className="w-full">
            {isSubmitting ? "Signing in…" : "Log in"}
          </Button>
        </div>
      ) : (
        <p className="text-center text-sm text-zinc-500">Choose a role to continue.</p>
      )}
    </form>
  );
}
