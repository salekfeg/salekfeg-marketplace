import { TwoFactorGate } from "@/components/admin/two-factor-gate";
import { VerifyBanner } from "@/components/auth/verify-banner";
import type { Metadata } from "next";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import { AuthProvider } from "@/components/auth/auth-provider";
import { Greeter } from "@/components/layout/greeter";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { siteConfig } from "@/config/site";
import "./globals.css";

const bodyFont = Plus_Jakarta_Sans({
  variable: "--font-body",
  subsets: ["latin"],
});

const headingFont = Fraunces({
  variable: "--font-display",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: siteConfig.name,
    template: `%s | ${siteConfig.name}`,
  },
  description: siteConfig.description,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${bodyFont.variable} ${headingFont.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <AuthProvider>
          <SiteHeader />
          {/* Every page renders inside this one <main>. Pages must not add their own. */}
          <main id="main-content" className="flex flex-1 flex-col">
            <VerifyBanner />
            <TwoFactorGate>{children}</TwoFactorGate>
          </main>
          <SiteFooter />
          <Greeter />
        </AuthProvider>
      </body>
    </html>
  );
}