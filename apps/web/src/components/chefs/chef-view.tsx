import { CuisineFlag, OnlineDot } from "@/components/chefs/cuisine-flag";
import { DishThumb } from "@/components/menu/dish-photo";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, MapPin } from "lucide-react";
import { BookingForm } from "@/components/bookings/booking-form";
import { ChefGallery } from "@/components/chefs/chef-gallery";
import { ChefAvatar } from "@/components/listings/chef-avatar";
import { DemoBadge } from "@/components/listings/demo-badge";
import { ApiError } from "@/lib/api";
import { weekdayLabel } from "@/lib/chef-form";
import { formatPence } from "@/lib/format";
import { fetchChef, type ChefDetail } from "@/lib/listings-api";

export async function ChefView({ slug }: { slug: string }) {
  let chef: ChefDetail | null = null;

  try {
    chef = await fetchChef(slug);
  } catch (error) {
    // A missing, pending, rejected or suspended chef all give the same 404.
    if (error instanceof ApiError && error.status === 404) {
      notFound();
    }
    chef = null;
  }

  if (!chef) {
    return (
      <div className="mx-auto w-full max-w-4xl px-6 py-16">
        <div
          role="alert"
          className="rounded-2xl border border-destructive/40 bg-destructive/10 p-5 text-sm text-destructive"
        >
          We could not load this home visit chef right now. Please try again in
          a moment.
        </div>
      </div>
    );
  }

  const days = chef.availableWeekdays ?? [];

  return (
    <div className="mx-auto w-full max-w-5xl px-6 pb-16 pt-10">
      <Link
        href="/chefs"
        className="inline-flex items-center gap-2 text-sm font-medium text-primary-dark underline underline-offset-4"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All home visit chefs
      </Link>

      <header className="mt-6 flex flex-col items-center gap-6 rounded-3xl border border-border bg-card p-6 text-center sm:flex-row sm:items-start sm:p-8 sm:text-left">
        <ChefAvatar
          name={chef.displayName}
          photoUrl={chef.photoUrl}
          size="lg"
          alt={`Photo of ${chef.displayName}`}
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-center gap-3 sm:justify-start">
            <h1 className="text-3xl font-semibold sm:text-4xl">
              {chef.displayName}
            </h1>
            {chef.online ? <OnlineDot /> : null}
            <DemoBadge name={chef.displayName} />
          </div>
          <p className="mt-1 text-sm font-medium text-primary-dark">
            Home visit chef
          </p>

          {chef.serviceAreas.length > 0 ? (
            <p className="mt-3 flex items-center justify-center gap-1.5 text-sm text-muted-foreground sm:justify-start">
              <MapPin aria-hidden="true" className="size-4 shrink-0" />
              Covers {chef.serviceAreas.join(", ")}
            </p>
          ) : null}

          {chef.yearsOfExperience !== null ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {chef.yearsOfExperience}{" "}
              {chef.yearsOfExperience === 1 ? "year" : "years"} of experience
            </p>
          ) : null}

          {chef.cuisines.length > 0 ? (
            <ul className="mt-4 flex flex-wrap justify-center gap-2 sm:justify-start">
              {chef.cuisines.map((cuisine) => (
                <li
                  key={cuisine}
                  className="flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-sm font-medium"
                >
                  <CuisineFlag cuisine={cuisine} />
              {cuisine}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </header>

      <div className="mt-8 grid gap-8 lg:grid-cols-3">
        <div className="space-y-10 lg:col-span-2">
          {chef.bio ? (
            <section aria-labelledby="about-heading">
              <h2 id="about-heading" className="text-2xl font-semibold">
                About
              </h2>
              <p className="mt-3 text-lg text-muted-foreground">{chef.bio}</p>
            </section>
          ) : null}

          {chef.portfolio.length > 0 ? (
            <ChefGallery name={chef.displayName} images={chef.portfolio} />
          ) : null}

          {chef.specialities.length > 0 ? (
            <section aria-labelledby="specialities-heading">
              <h2 id="specialities-heading" className="text-2xl font-semibold">
                Specialities
              </h2>
              <ul className="mt-3 flex flex-wrap gap-2">
                {chef.specialities.map((speciality) => (
                  <li
                    key={speciality}
                    className="rounded-full border border-border bg-card px-4 py-1.5 text-sm font-medium"
                  >
                    {speciality}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="packages-heading">
            <h2 id="packages-heading" className="text-2xl font-semibold">
              Packages
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Prices are a guide only. The final price is agreed with the chef
              when you send a booking request. Booking is not available yet.
            </p>

            {chef.packages.length === 0 ? (
              <p className="mt-6 rounded-2xl border border-border bg-card p-6 text-muted-foreground">
                This chef has not added any packages yet.
              </p>
            ) : (
              <ul className="mt-6 divide-y divide-border rounded-2xl border border-border bg-card">
                {chef.packages.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start justify-between gap-4 p-4"
                  >
                    <DishThumb imageUrl={item.imageUrl} name={item.name} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{item.name}</p>
                      {item.description ? (
                        <p className="mt-1 text-sm text-muted-foreground">
                          {item.description}
                        </p>
                      ) : null}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-xs text-muted-foreground">
                        Guide price
                      </p>
                      <p className="font-semibold">
                        From {formatPence(item.indicativePriceInPence)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <BookingForm
            packages={chef.packages}
            weekdays={chef.availableWeekdays ?? []}
            noticeDays={chef.minimumNoticeDays}
          />
        </div>

        <aside className="lg:col-span-1">
          <section
            aria-labelledby="availability-heading"
            className="rounded-2xl border border-border bg-card p-5"
          >
            <h2
              id="availability-heading"
              className="flex items-center gap-2 text-lg font-semibold"
            >
              <CalendarDays aria-hidden="true" className="size-5" />
              Availability
            </h2>

            <p className="mt-4 text-sm text-muted-foreground">Takes bookings on</p>
            {days.length > 0 ? (
              <ul className="mt-2 flex flex-wrap gap-2">
                {days.map((day) => (
                  <li
                    key={day}
                    className="rounded-full border border-border bg-muted px-3 py-1 text-sm font-medium"
                  >
                    {weekdayLabel(day)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm">This chef has not set booking days yet.</p>
            )}

            <p className="mt-4 text-sm text-muted-foreground">Minimum notice</p>
            <p className="font-medium">
              {chef.minimumNoticeDays}{" "}
              {chef.minimumNoticeDays === 1 ? "day" : "days"}
            </p>

            <p className="mt-4 text-xs text-muted-foreground">
              Some dates may be unavailable. The chef&apos;s exact availability
              is checked when you send a booking request.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}