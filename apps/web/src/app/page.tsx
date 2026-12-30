import Link from "next/link";
import { ChefHat, UtensilsCrossed } from "lucide-react";
import { Reveal } from "@/components/ui/reveal";
import { Button } from "@/components/ui/button";
import { homeContent } from "@/config/home";

type Step = { title: string; text: string };

function Steps({ heading, steps }: { heading: string; steps: readonly Step[] }) {
  return (
    <div>
      <h3 className="text-xl font-semibold">{heading}</h3>
      <ol className="mt-5 space-y-5">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-4">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground"
            >
              {index + 1}
            </span>
            <div>
              <p className="font-semibold">{step.title}</p>
              <p className="text-muted-foreground">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function HomePage() {
  const { hero, services, restaurantSteps, chefSteps, cuisines } = homeContent;

  return (
    <div className="overflow-x-clip">
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-secondary/25 blur-3xl"
        />
        <div className="relative mx-auto w-full max-w-6xl px-6 py-16 sm:py-24">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary-dark">
            {hero.eyebrow}
          </p>
          <Reveal from="left">
<h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-tight sm:text-6xl">
            {hero.title}
          </h1>
</Reveal>
          <p className="mt-6 max-w-2xl text-lg text-muted-foreground sm:text-xl">
            {hero.text}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild className="h-12 rounded-full px-7 text-base">
              <Link href={services.restaurants.href}>Order food</Link>
            </Button>
            <Button
              asChild
              variant="outline"
              className="h-12 rounded-full px-7 text-base"
            >
              <Link href={services.chefs.href}>Find home visit chefs</Link>
            </Button>
          </div>
        </div>
      </section>

      {/* The two services */}
      <section className="mx-auto w-full max-w-6xl px-6 pb-16">
        <Reveal from="left">
<h2 className="sr-only">Our two services</h2>
</Reveal>
        <div className="grid gap-6 md:grid-cols-2">
          <Reveal from="left" className="*:h-full">
<article className="flex flex-col rounded-3xl border border-border bg-card p-8">
            <UtensilsCrossed
              aria-hidden="true"
              className="size-10 text-primary-dark"
            />
            <h3 className="mt-5 text-2xl font-semibold">
              {services.restaurants.title}
            </h3>
            <p className="mt-3 flex-1 text-muted-foreground">
              {services.restaurants.text}
            </p>
            <Button asChild className="mt-6 h-11 w-fit rounded-full px-6">
              <Link href={services.restaurants.href}>
                {services.restaurants.cta}
              </Link>
            </Button>
          </article>
</Reveal>

          <Reveal from="right" className="*:h-full">
<article className="flex flex-col rounded-3xl border border-border bg-card p-8">
            <ChefHat aria-hidden="true" className="size-10 text-primary-dark" />
            <h3 className="mt-5 text-2xl font-semibold">
              {services.chefs.title}
            </h3>
            <p className="mt-3 flex-1 text-muted-foreground">
              {services.chefs.text}
            </p>
            <Button asChild className="mt-6 h-11 w-fit rounded-full px-6">
              <Link href={services.chefs.href}>{services.chefs.cta}</Link>
            </Button>
          </article>
</Reveal>
        </div>
      </section>

      {/* How it works */}
      <section className="border-y border-border bg-card">
<Reveal>
        <div className="mx-auto w-full max-w-6xl px-6 py-16">
          <Reveal from="left">
<h2 className="text-3xl font-semibold">How it works</h2>
</Reveal>
          <div className="mt-10 grid gap-12 md:grid-cols-2">
            <Steps heading="Ordering from a restaurant" steps={restaurantSteps} />
            <Steps heading="Booking a home chef" steps={chefSteps} />
          </div>
        </div>
      </Reveal>
</section>

      {/* Cuisines */}
      <section className="mx-auto w-full max-w-6xl px-6 py-16">
<Reveal>
        <Reveal from="left">
<h2 className="text-3xl font-semibold">{cuisines.title}</h2>
</Reveal>
        <p className="mt-3 max-w-2xl text-muted-foreground">{cuisines.text}</p>
        <ul className="mt-6 flex flex-wrap gap-3">
          {cuisines.list.map((cuisine) => (
            <li
              key={cuisine}
              className="rounded-full border border-border bg-card px-5 py-2 font-medium"
            >
              {cuisine}
            </li>
          ))}
        </ul>
      </Reveal>
</section>
    </div>
  );
}