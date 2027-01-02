export type LegalSection = [heading: string, ...paragraphs: string[]];

export function LegalPage({ title, sections }: { title: string; sections: LegalSection[] }) {
  return (
    <article className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-3xl font-semibold">{title}</h1>
      <p className="mt-4 rounded-xl border border-border bg-muted p-4 text-sm font-medium">
        DRAFT, not yet in force. It is waiting for the owner and a UK legal professional. Items in [square brackets]
        are still to be decided.
      </p>
      {sections.map(([heading, ...paragraphs], index) => (
        <section key={heading} className="mt-8 space-y-3">
          <h2 className="text-lg font-semibold">
            {index + 1}. {heading}
          </h2>
          {paragraphs.map((text) => (
            <p key={text} className="leading-relaxed text-muted-foreground">
              {text}
            </p>
          ))}
        </section>
      ))}
    </article>
  );
}
