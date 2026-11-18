export type Step = { title: string; text: string };

// A numbered list of steps. The homepage still has its own copy of this;
// we will point it at this shared one in a later small edit.
export function Steps({
  heading,
  steps,
}: {
  heading: string;
  steps: readonly Step[];
}) {
  return (
    <div>
      <h2 className="text-2xl font-semibold">{heading}</h2>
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