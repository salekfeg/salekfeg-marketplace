"use client";

import { CuisineFlag } from "@/components/chefs/cuisine-flag";
import { CalendarCheck, Eye, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { ChefDaysOff } from "@/components/chef/chef-days-off";
import { ChefPackages } from "@/components/chef/chef-packages";
import { Button } from "@/components/ui/button";
import { cuisineOptions } from "@/config/listings";
import { ApiError } from "@/lib/api";
import { ChefPhoto } from "@/components/chef/chef-photo";
import { ChefPortfolio } from "@/components/chef/chef-portfolio";
import {
  createMyChef,
  fetchMyChef,
  submitMyChef,
  updateMyChef,
  type ChefInput,
  type OwnChef,
} from "@/lib/chef-api";
import {
  PLACE_NAME_PATTERN,
  WEEKDAYS,
  listToText,
  parseCommaList,
  parseWholeNumber,
} from "@/lib/chef-form";
import type { ListingStatus } from "@/lib/restaurant-api";
import { withNext } from "@/lib/safe-redirect";

const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const PAGE_PATH = "/dashboard/chef";

const inputClass =
  "mt-1 block w-full rounded-xl border border-input bg-card px-4 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-3 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60";

type FormValues = {
  displayName: string;
  bio: string;
  years: string;
  specialities: string;
  cuisines: string[];
  serviceAreas: string;
  weekdays: number[];
  notice: string;
};

type FieldName =
  | "displayName"
  | "bio"
  | "years"
  | "specialities"
  | "serviceAreas"
  | "weekdays"
  | "notice";
type FieldErrors = Partial<Record<FieldName, string>>;

const emptyValues: FormValues = {
  displayName: "",
  bio: "",
  years: "",
  specialities: "",
  cuisines: [],
  serviceAreas: "",
  weekdays: [],
  notice: "2",
};

function valuesFrom(chef: OwnChef): FormValues {
  return {
    displayName: chef.displayName,
    bio: chef.bio ?? "",
    years: chef.yearsOfExperience === null ? "" : String(chef.yearsOfExperience),
    specialities: listToText(chef.specialities),
    cuisines: chef.cuisines,
    serviceAreas: listToText(chef.serviceAreas),
    weekdays: chef.availableWeekdays ?? [],
    notice: String(chef.minimumNoticeDays),
  };
}

// Quick checks for fast feedback. The API repeats them, and the API is the one that counts.
function validate(values: FormValues): {
  errors: FieldErrors;
  input: ChefInput | null;
} {
  const errors: FieldErrors = {};

  const name = values.displayName.trim();
  if (name.length < 2 || name.length > 100) {
    errors.displayName = "Enter a name of 2 to 100 characters.";
  }
  if (values.bio.trim().length > 1500) {
    errors.bio = "Use no more than 1500 characters.";
  }

  const years = parseWholeNumber(values.years, 0, 60, true);
  if (!years.ok) errors.years = years.error;

  const specialities = parseCommaList(values.specialities);
  if (specialities.length > 10) {
    errors.specialities = "List no more than 10 specialities.";
  } else if (specialities.some((item) => item.length < 2 || item.length > 40)) {
    errors.specialities = "Each speciality must be 2 to 40 characters.";
  }

  const areas = parseCommaList(values.serviceAreas);
  if (areas.length > 20) {
    errors.serviceAreas = "List no more than 20 areas.";
  } else if (areas.some((item) => !PLACE_NAME_PATTERN.test(item))) {
    errors.serviceAreas =
      "Use place names made of letters, for example Manchester, Salford.";
  }

  const notice = parseWholeNumber(values.notice, 0, 60, false);
  if (!notice.ok) errors.notice = notice.error;

  if (
    Object.keys(errors).length > 0 ||
    !years.ok ||
    !notice.ok ||
    notice.value === null
  ) {
    return { errors, input: null };
  }

  return {
    errors,
    input: {
      displayName: name,
      bio: values.bio.trim(),
      yearsOfExperience: years.value,
      specialities,
      cuisines: values.cuisines,
      serviceAreas: areas,
      availableWeekdays: [...values.weekdays].sort((a, b) => a - b),
      minimumNoticeDays: notice.value,
    },
  };
}

type LoadResult =
  | { kind: "ok"; chef: OwnChef | null }
  | { kind: "unauthorized" }
  | { kind: "error"; message: string };

// Fetches the chef's profile. It only fetches. It never sets state.
async function load(): Promise<LoadResult> {
  try {
    const { chef } = await fetchMyChef();
    return { kind: "ok", chef };
  } catch (caught) {
    if (caught instanceof ApiError && caught.status === 401) {
      return { kind: "unauthorized" };
    }
    return {
      kind: "error",
      message: caught instanceof ApiError ? caught.message : GENERIC_MESSAGE,
    };
  }
}

const statusInfo: Record<ListingStatus, { label: string; text: string }> = {
  DRAFT: {
    label: "Draft",
    text: "Your profile is not visible to customers yet. Fill in the details, then submit it for review.",
  },
  PENDING_APPROVAL: {
    label: "Being reviewed",
    text: "We are reviewing your application. You cannot edit it while we do. We will update this page when there is a decision.",
  },
  APPROVED: {
    label: "Approved",
    text: "Your profile is live. Changes you save here go live straight away.",
  },
  REJECTED: {
    label: "Changes needed",
    text: "Your application was not approved yet. Make the changes below, then submit it again.",
  },
  SUSPENDED: {
    label: "Suspended",
    text: "Your profile is not visible to customers right now. You cannot edit it. Please contact support.",
  },
};

function TextField({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  optional,
  multiline,
  inputMode,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  optional?: boolean;
  multiline?: boolean;
  inputMode?: "numeric";
}) {
  const describedBy =
    [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
      .filter(Boolean)
      .join(" ") || undefined;
  const common = {
    id,
    name: id,
    value,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    className: inputClass,
  };

  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {optional ? (
          <span className="font-normal text-muted-foreground"> (optional)</span>
        ) : null}
      </label>
      {multiline ? (
        <textarea
          {...common}
          rows={4}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          {...common}
          type="text"
          inputMode={inputMode}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type Loaded = { chef: OwnChef | null } | { error: string };

export function ChefApplication() {
  const { status, refresh } = useAuth();
  const router = useRouter();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [values, setValues] = useState<FormValues>(emptyValues);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState<"save" | "submit" | null>(null);

  // Logged-out visitors are sent to Log in, and come back here afterwards.
  // This is only a convenience. The API is what refuses to share anything with them.
  useEffect(() => {
    if (status === "anonymous") router.replace(withNext("/login", PAGE_PATH));
  }, [status, router]);

  // Loads the chef's application once we know they are logged in.
  // State is set inside the callback, after the answer arrives.
  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    void load().then((result) => {
      if (cancelled) return;
      if (result.kind === "unauthorized") {
        void refresh();
      } else if (result.kind === "error") {
        setLoaded({ error: result.message });
      } else {
        setLoaded({ chef: result.chef });
        if (result.chef) setValues(valuesFrom(result.chef));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [status, refresh]);

  function update<K extends keyof FormValues>(field: K, value: FormValues[K]) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function toggleCuisine(cuisine: string) {
    setValues((current) => ({
      ...current,
      cuisines: current.cuisines.includes(cuisine)
        ? current.cuisines.filter((item) => item !== cuisine)
        : [...current.cuisines, cuisine],
    }));
  }

  function toggleWeekday(day: number) {
    setValues((current) => ({
      ...current,
      weekdays: current.weekdays.includes(day)
        ? current.weekdays.filter((item) => item !== day)
        : [...current.weekdays, day],
    }));
  }

  function showFailure(caught: unknown) {
    if (caught instanceof ApiError && caught.status === 401) {
      void refresh();
      return;
    }
    setFormErrors(
      caught instanceof ApiError ? caught.messages : [GENERIC_MESSAGE],
    );
  }

  // Saves the form (creating the draft the first time). Returns the saved profile, or null.
  async function save(existing: OwnChef | null): Promise<OwnChef | null> {
    const { errors, input } = validate(values);
    setFieldErrors(errors);
    if (!input) return null;

    const result = existing
      ? await updateMyChef(input)
      : await createMyChef(input);

    setLoaded({ chef: result.chef });
    // Shows the cleaned-up version the API saved, for example "Manchester" for "manchester".
    setValues(valuesFrom(result.chef));
    return result.chef;
  }

  async function onSave(
    event: React.FormEvent<HTMLFormElement>,
    existing: OwnChef | null,
  ) {
    event.preventDefault();
    setFormErrors([]);
    setNotice(null);
    setBusy("save");
    try {
      const saved = await save(existing);
      if (saved) setNotice("Saved.");
    } catch (caught) {
      showFailure(caught);
    } finally {
      setBusy(null);
    }
  }

  async function onSubmitForReview(existing: OwnChef | null) {
    setFormErrors([]);
    setNotice(null);

    if (!declared) {
      setFormErrors([
        "Please tick the food safety declaration before you submit.",
      ]);
      return;
    }

    setBusy("submit");
    try {
      // Saves your latest edits first, so the review sees what is on screen.
      const saved = await save(existing);
      if (!saved) return;

      const result = await submitMyChef();
      setLoaded({ chef: result.chef });
      setValues(valuesFrom(result.chef));
      setDeclared(false);
      setNotice("Submitted for review.");
    } catch (caught) {
      showFailure(caught);
    } finally {
      setBusy(null);
    }
  }

  if (status !== "authenticated" || loaded === null) {
    return (
      <p role="status" className="text-muted-foreground">
        Loading your application...
      </p>
    );
  }

  if ("error" in loaded) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
      >
        {loaded.error}
      </div>
    );
  }

  const chef = loaded.chef;
  const current = chef?.status ?? null;
  const locked = current === "PENDING_APPROVAL" || current === "SUSPENDED";
  const canSubmit = current === null || current === "DRAFT" || current === "REJECTED";
  const saveLabel = current === "APPROVED" ? "Save changes" : "Save draft";

  return (
    <div className="space-y-6">
      {chef ? (
        <section
          aria-labelledby="status-heading"
          className="rounded-2xl border border-border bg-card p-6"
        >
          <p className="text-sm text-muted-foreground">Status</p>
          <h2 id="status-heading" className="text-xl font-semibold">
            {statusInfo[chef.status].label}
          </h2>
          <p className="mt-2 text-muted-foreground">
            {statusInfo[chef.status].text}
          </p>
          {chef.rejectionReason &&
          (chef.status === "REJECTED" || chef.status === "SUSPENDED") ? (
            <p className="mt-3 rounded-xl border border-secondary bg-secondary/15 p-3 text-sm">
              <span className="font-semibold">Reason: </span>
              {chef.rejectionReason}
            </p>
          ) : null}
          {chef.status === "APPROVED" ? (
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <Link
                href={`/chefs/${encodeURIComponent(chef.slug)}`}
              
className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm font-semibold transition-colors hover:bg-muted">
<Eye aria-hidden="true" className="size-5 shrink-0" />
                View your public profile
              </Link>
              <Link href="/dashboard/chef/payments" className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm font-semibold transition-colors hover:bg-muted">
<Wallet aria-hidden="true" className="size-5 shrink-0" />
Payout setup
</Link>
<Link
                href="/dashboard/chef/bookings"
              
className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm font-semibold transition-colors hover:bg-muted">
<CalendarCheck aria-hidden="true" className="size-5 shrink-0" />
                Booking requests
              </Link>
              <span className="col-span-full text-sm text-muted-foreground">
                {" "}
                    Your photo, packages and days off are below.
              </span>
            </div>
          ) : null}
        </section>
      ) : (
        <section className="rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xl font-semibold">Start your application</h2>
          <p className="mt-2 text-muted-foreground">
            Add a name to save a draft. You can come back and finish it later.
            Nothing is shown to customers until we have approved it.
          </p>
        </section>
      )}

      {chef ? (
        <ChefPhoto
          photoUrl={chef.photoUrl}
          name={chef.displayName}
          status={chef.status}
          onChange={(photoUrl) =>
            setLoaded({ chef: { ...chef, photoUrl } })
          }
        />
      ) : null}

      <form
        onSubmit={(event) => onSave(event, chef)}
        noValidate
        className="space-y-5 rounded-2xl border border-border bg-card p-6"
      >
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
        {notice ? (
          <p
            role="status"
            className="rounded-xl border border-border bg-muted p-3 text-sm font-medium"
          >
            {notice}
          </p>
        ) : null}

        <fieldset disabled={locked || busy !== null} className="space-y-5">
          <legend className="sr-only">Home chef details</legend>

          <TextField
            id="displayName"
            label="Display name"
            value={values.displayName}
            onChange={(value) => update("displayName", value)}
            error={fieldErrors.displayName}
          />
          <TextField
            id="bio"
            label="Short bio"
            multiline
            value={values.bio}
            onChange={(value) => update("bio", value)}
            error={fieldErrors.bio}
            hint="Tell customers about your cooking and your experience."
          />
          <TextField
            id="years"
            label="Years of experience"
            optional
            inputMode="numeric"
            value={values.years}
            onChange={(value) => update("years", value)}
            error={fieldErrors.years}
          />
          <TextField
            id="specialities"
            label="Specialities"
            optional
            value={values.specialities}
            onChange={(value) => update("specialities", value)}
            error={fieldErrors.specialities}
            hint="Separate with commas, for example suya, jollof rice, egusi soup."
          />

          <div>
            <p className="text-sm font-medium">Cuisines</p>
            <div className="mt-2 flex flex-wrap gap-3">
              {cuisineOptions.map((cuisine) => (
                <label
                  key={cuisine}
                  className="flex cursor-pointer items-center gap-2 rounded-full border border-border bg-background px-4 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={values.cuisines.includes(cuisine)}
                    onChange={() => toggleCuisine(cuisine)}
                    className="size-4 accent-primary"
                  />
                  <CuisineFlag cuisine={cuisine} />
                  {cuisine}
                </label>
              ))}
            </div>
          </div>

          <TextField
            id="serviceAreas"
            label="Areas you cover"
            value={values.serviceAreas}
            onChange={(value) => update("serviceAreas", value)}
            error={fieldErrors.serviceAreas}
            hint="Separate with commas, for example Manchester, Salford. Capital letters are tidied up for you."
          />

          <div>
            <p className="text-sm font-medium">Days you take bookings</p>
            <div className="mt-2 flex flex-wrap gap-3">
              {WEEKDAYS.map((day) => (
                <label
                  key={day.value}
                  className="flex cursor-pointer items-center gap-2 rounded-full border border-border bg-background px-4 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={values.weekdays.includes(day.value)}
                    onChange={() => toggleWeekday(day.value)}
                    className="size-4 accent-primary"
                  />
                  {day.label}
                </label>
              ))}
            </div>
          </div>

          <TextField
            id="notice"
            label="Minimum notice, in days"
            inputMode="numeric"
            value={values.notice}
            onChange={(value) => update("notice", value)}
            error={fieldErrors.notice}
            hint="How many days ahead a customer must ask for a booking."
          />
        </fieldset>

        {canSubmit ? (
          <div className="rounded-xl border border-border bg-background p-4">
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={declared}
                disabled={busy !== null}
                onChange={(event) => setDeclared(event.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-primary"
              />
              <span>
                I confirm that I understand the food safety and food hygiene
                rules that apply to cooking for customers in the UK, and that I
                will follow them.
              </span>
            </label>
          </div>
        ) : null}

        {locked ? null : (
          <div className="flex flex-wrap gap-3">
            <Button
              type="submit"
              variant={canSubmit ? "outline" : "default"}
              disabled={busy !== null}
              className="h-12 rounded-full px-7 text-base"
            >
              {busy === "save" ? "Saving..." : saveLabel}
            </Button>
            {canSubmit ? (
              <Button
                type="button"
                disabled={busy !== null}
                onClick={() => onSubmitForReview(chef)}
                className="h-12 rounded-full px-7 text-base"
              >
                {busy === "submit" ? "Submitting..." : "Submit for review"}
              </Button>
            ) : null}
          </div>
        )}
      </form>
      {chef ? <ChefPackages status={chef.status} /> : null}

      {chef ? <ChefDaysOff status={chef.status} /> : null}
      {chef ? <ChefPortfolio status={chef.status} /> : null}
    </div>
  );
}