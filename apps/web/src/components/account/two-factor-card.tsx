"use client";

import { ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { TwoFactorGate } from "@/components/admin/two-factor-gate";
import { useAuth } from "@/components/auth/auth-provider";
import { useActionDialog } from "@/components/ui/action-dialog";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";

export function TwoFactorCard() {
  const { user } = useAuth();
  const isAdmin = user?.roles.includes("ADMIN") ?? false;
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const { open, dialog } = useActionDialog();

  useEffect(() => {
    apiRequest<{ enabled: boolean }>("/auth/two-factor")
      .then((s) => setEnabled(s.enabled))
      .catch(() => {});
  }, []);

  const remove = (action: "reset" | "disable") =>
    open({
      title: action === "reset" ? "Set up a new device" : "Turn off two-step sign-in",
      description: "Enter a code from your app, or one of your backup codes.",
      confirmLabel: action === "reset" ? "Continue" : "Turn off",
      destructive: action === "disable",
      fields: [{ name: "code", label: "Code", kind: "text" }],
      onConfirm: async ({ code }) => {
        await apiRequest(`/auth/two-factor/${action}`, { method: "POST", body: { code: code.trim() } });
        setEnabled(false);
        setSettingUp(action === "reset");
      },
    });

  if (enabled === null) return null;

  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      {dialog}
      <h2 className="flex items-center gap-3 text-lg font-semibold">
        <ShieldCheck aria-hidden="true" className="size-5 shrink-0" />
        Two-step sign-in
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {enabled ? "On. We ask for a code from your app each time you sign in." : "Add a code from your phone to keep your account safe."}
      </p>
      {settingUp && !enabled ? (
        <TwoFactorSetup />
      ) : (
        <div className="mt-4 flex flex-wrap gap-3">
          {enabled ? (
            <>
              <Button variant="outline" onClick={() => remove("reset")}>Set up a new device</Button>
              {isAdmin ? null : <Button variant="outline" onClick={() => remove("disable")}>Turn off</Button>}
            </>
          ) : (
            <Button onClick={() => setSettingUp(true)}>Turn on</Button>
          )}
        </div>
      )}
    </section>
  );
}

function TwoFactorSetup() {
  return (
    <TwoFactorGate setupNow>
      <p className="mt-4 text-sm font-medium">Two-step sign-in is on.</p>
    </TwoFactorGate>
  );
}
