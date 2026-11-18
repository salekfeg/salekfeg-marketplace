import { Button } from "@/components/ui/button";
import { siteConfig } from "@/config/site";

// TEMPORARY design check page. It will be replaced by the real homepage.
export default function DesignCheckPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
      <p className="text-sm font-semibold uppercase tracking-widest text-primary-dark">
        Temporary design check
      </p>
      <h1 className="mt-3 text-4xl font-semibold leading-tight sm:text-5xl">
        {siteConfig.name}
      </h1>
      <p className="mt-4 max-w-xl text-lg text-muted-foreground">
        {siteConfig.tagline}
      </p>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Button className="h-11 rounded-full px-6 text-base">Order food</Button>
        <Button variant="outline" className="h-11 rounded-full px-6 text-base">
          Find a home chef
        </Button>
        <Button variant="secondary" className="h-11 rounded-full px-6 text-base">
          Secondary
        </Button>
        <Button variant="ghost" className="h-11 rounded-full px-6 text-base">
          Ghost
        </Button>
        <Button variant="destructive" className="h-11 rounded-full px-6 text-base">
          Destructive
        </Button>
      </div>

      <div className="mt-12 grid gap-4 sm:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xl font-semibold">Restaurants</h2>
          <p className="mt-2 text-muted-foreground">
            Jollof rice, suya, jerk chicken and more, delivered.
          </p>
        </section>
        <section className="rounded-2xl border border-border bg-card p-6">
          <h2 className="text-xl font-semibold">Home chefs</h2>
          <p className="mt-2 text-muted-foreground">
            Book a professional chef to cook for your event at home.
          </p>
        </section>
      </div>

      <div className="mt-12 flex gap-2" aria-label="Brand colour swatches">
        <span className="h-10 w-10 rounded-full bg-primary" title="Primary orange" />
        <span className="h-10 w-10 rounded-full bg-secondary" title="Secondary orange" />
        <span className="h-10 w-10 rounded-full border border-border bg-background" title="Warm cream" />
        <span className="h-10 w-10 rounded-full bg-foreground" title="Charcoal" />
        <span className="h-10 w-10 rounded-full border border-border bg-card" title="White" />
      </div>
    </main>
  );
}