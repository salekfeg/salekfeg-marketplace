// The heading block at the top of every inner page.
export function PageIntro({
  eyebrow,
  title,
  text,
}: {
  eyebrow?: string;
  title: string;
  text?: string;
}) {
  return (
    <header className="mx-auto w-full max-w-6xl px-6 pb-8 pt-14 sm:pt-20">
      {eyebrow ? (
        <p className="text-sm font-semibold uppercase tracking-widest text-primary-dark">
          {eyebrow}
        </p>
      ) : null}
      <h1 className="mt-3 max-w-3xl text-4xl font-semibold leading-tight sm:text-5xl">
        {title}
      </h1>
      {text ? (
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{text}</p>
      ) : null}
    </header>
  );
}