import type { Metadata } from "next";
import { SignupForm } from "@/components/auth/signup-form";
import { PageIntro } from "@/components/layout/page-intro";

export const metadata: Metadata = {
  title: "Sign up",
  description: "Create your account to order food and book home chefs.",
};

export default function SignupPage() {
  return (
    <>
      <PageIntro
        eyebrow="Sign up"
        title="Create your account"
        text="One account for ordering food and booking home chefs."
      />
      <div className="mx-auto w-full max-w-xl px-6 pb-16">
        <SignupForm />
      </div>
    </>
  );
}