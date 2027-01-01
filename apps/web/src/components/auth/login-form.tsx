"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { logIn } from "@/lib/auth-api";
import { withNext } from "@/lib/safe-redirect";

const inputClass =
  "mt-1 block w-full rounded-xl border border-input bg-card px-4 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-3 focus:ring-ring/30";

type FieldErrors = Partial<Record<"email" | "password", string>>;

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const { refresh } = useAuth();
  const [values, setValues] = useState({ email: "", password: "" });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormErrors([]);

    const errors: FieldErrors = {};
    if (!/^\S+@\S+\.\S+$/.test(values.email.trim())) {
      errors.email = "Enter a valid email address.";
    }
    if (values.password.length === 0) {
      errors.password = "Enter your password.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      await logIn({ email: values.email.trim(), password: values.password });

      // Ask the API who is logged in. This also proves the browser kept the cookie.
      const user = await refresh();
      if (!user) {
        setFormErrors([
          "You were logged in, but your browser did not keep the session. Check that cookies are allowed for this site, then try again.",
        ]);
        return;
      }

      router.push(next);
    } catch (error) {
      setFormErrors(
        error instanceof ApiError
          ? error.messages
          : ["Something went wrong. Please try again."],
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {formErrors.length > 0 ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {formErrors.map((message) => (
            <p key={message}>{message}</p>
          ))}
        </div>
      ) : null}

      <div>
        <label htmlFor="email" className="text-sm font-medium">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={(event) =>
            setValues((current) => ({ ...current, email: event.target.value }))
          }
          aria-invalid={fieldErrors.email ? true : undefined}
          aria-describedby={fieldErrors.email ? "email-error" : undefined}
          className={inputClass}
        />
        {fieldErrors.email ? (
          <p id="email-error" className="mt-1 text-sm text-destructive">
            {fieldErrors.email}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="password" className="text-sm font-medium">
          Password
        </label>
        <input
          id="password"
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          value={values.password}
          onChange={(event) =>
            setValues((current) => ({
              ...current,
              password: event.target.value,
            }))
          }
          aria-invalid={fieldErrors.password ? true : undefined}
          aria-describedby={fieldErrors.password ? "password-error" : undefined}
          className={inputClass}
        />
        <Link href="/forgot-password" className="mt-2 inline-block text-sm underline">
          Forgot your password?
        </Link>
        {fieldErrors.password ? (
          <p id="password-error" className="mt-1 text-sm text-destructive">
            {fieldErrors.password}
          </p>
        ) : null}
        <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showPassword}
            onChange={(event) => setShowPassword(event.target.checked)}
            className="size-4 accent-primary"
          />
          Show password
        </label>
      </div>

      <Button
        type="submit"
        disabled={submitting}
        className="h-12 w-full rounded-full text-base"
      >
        {submitting ? "Logging in..." : "Log in"}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        New here?{" "}
        <Link
          href={withNext("/signup", next)}
          className="font-medium text-primary-dark underline underline-offset-4"
        >
          Create an account
        </Link>
      </p>
    </form>
  );
}