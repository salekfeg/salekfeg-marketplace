"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { registerAccount } from "@/lib/auth-api";
import { withNext } from "@/lib/safe-redirect";

const inputClass =
  "mt-1 block w-full rounded-xl border border-input bg-card px-4 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-3 focus:ring-ring/30";

type FieldErrors = Partial<
  Record<"firstName" | "lastName" | "email" | "phone" | "password", string>
>;

// Quick checks for fast feedback. The API repeats them, and the API is the one that counts.
function validate(values: {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  password: string;
}): FieldErrors {
  const errors: FieldErrors = {};

  if (values.firstName.trim().length < 1) errors.firstName = "Enter your first name.";
  if (values.lastName.trim().length < 1) errors.lastName = "Enter your last name.";
  if (!/^\S+@\S+\.\S+$/.test(values.email.trim())) {
    errors.email = "Enter a valid email address.";
  }
  if (values.phone.trim() && !/^\+?[0-9 ()-]{7,20}$/.test(values.phone.trim())) {
    errors.phone = "Enter a valid phone number, or leave it empty.";
  }
  if (values.password.length < 10) {
    errors.password = "Use at least 10 characters.";
  } else if (values.password.length > 128) {
    errors.password = "Use no more than 128 characters.";
  }

  return errors;
}

export function SignupForm({ next }: { next: string }) {
  const [values, setValues] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    password: "",
  });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  function update(field: keyof typeof values, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormErrors([]);

    const errors = validate(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      await registerAccount({
        email: values.email.trim(),
        password: values.password,
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        // Leave the phone out entirely when empty. The API rejects an empty string.
        ...(values.phone.trim() ? { phone: values.phone.trim() } : {}),
      });
      setValues((current) => ({ ...current, password: "" }));
      setDone(true);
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

  if (done) {
    return (
      <div
        role="status"
        className="rounded-2xl border border-border bg-card p-6"
      >
        <h2 className="text-xl font-semibold">Thanks, we have your registration</h2>
        <p className="mt-2 text-muted-foreground">
          If this email can be registered, your account is ready. You can now log in.
        </p>
        <Button asChild className="mt-5 h-11 rounded-full px-6">
          <Link href={withNext("/login", next)}>Go to log in</Link>
        </Button>
      </div>
    );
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

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="firstName" className="text-sm font-medium">
            First name
          </label>
          <input
            id="firstName"
            name="firstName"
            type="text"
            autoComplete="given-name"
            value={values.firstName}
            onChange={(event) => update("firstName", event.target.value)}
            aria-invalid={fieldErrors.firstName ? true : undefined}
            aria-describedby={fieldErrors.firstName ? "firstName-error" : undefined}
            className={inputClass}
          />
          {fieldErrors.firstName ? (
            <p id="firstName-error" className="mt-1 text-sm text-destructive">
              {fieldErrors.firstName}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor="lastName" className="text-sm font-medium">
            Last name
          </label>
          <input
            id="lastName"
            name="lastName"
            type="text"
            autoComplete="family-name"
            value={values.lastName}
            onChange={(event) => update("lastName", event.target.value)}
            aria-invalid={fieldErrors.lastName ? true : undefined}
            aria-describedby={fieldErrors.lastName ? "lastName-error" : undefined}
            className={inputClass}
          />
          {fieldErrors.lastName ? (
            <p id="lastName-error" className="mt-1 text-sm text-destructive">
              {fieldErrors.lastName}
            </p>
          ) : null}
        </div>
      </div>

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
          onChange={(event) => update("email", event.target.value)}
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
        <label htmlFor="phone" className="text-sm font-medium">
          Phone <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <input
          id="phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          value={values.phone}
          onChange={(event) => update("phone", event.target.value)}
          aria-invalid={fieldErrors.phone ? true : undefined}
          aria-describedby={fieldErrors.phone ? "phone-error" : undefined}
          className={inputClass}
        />
        {fieldErrors.phone ? (
          <p id="phone-error" className="mt-1 text-sm text-destructive">
            {fieldErrors.phone}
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
          autoComplete="new-password"
          value={values.password}
          onChange={(event) => update("password", event.target.value)}
          aria-invalid={fieldErrors.password ? true : undefined}
          aria-describedby="password-help"
          className={inputClass}
        />
        <p
          id="password-help"
          className={`mt-1 text-sm ${
            fieldErrors.password ? "text-destructive" : "text-muted-foreground"
          }`}
        >
          {fieldErrors.password ?? "At least 10 characters. A long phrase works well."}
        </p>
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
        {submitting ? "Creating your account..." : "Create account"}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href={withNext("/login", next)}
          className="font-medium text-primary-dark underline underline-offset-4"
        >
          Log in
        </Link>
      </p>
    </form>
  );
}