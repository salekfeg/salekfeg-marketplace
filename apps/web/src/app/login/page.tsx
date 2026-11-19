import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
import { PageIntro } from "@/components/layout/page-intro";

export const metadata: Metadata = {
  title: "Log in",
  description: "Log in to order food and book home chefs.",
};

export default function LoginPage() {
  return (
    <>
      <PageIntro eyebrow="Log in" title="Welcome back" />
      <div className="mx-auto w-full max-w-xl px-6 pb-16">
        <LoginForm />
      </div>
    </>
  );
}