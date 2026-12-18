export default function SiteFooter() {
  return (
    <footer className="container mt-20 pb-10">
      <div className="border-t border-foreground pt-6 text-sm text-muted-foreground">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <p className="max-w-xl">
            MisinforAI looks at <em>how</em> an article is written, not whether its claims are true. Treat the score as a
            nudge to look closer, never as the final word.
          </p>
          <p className="flex gap-5">
            <a
              className="underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-foreground"
              href="https://github.com/aadhityamenon/MisinforAI"
              target="_blank"
              rel="noreferrer"
            >
              Source code
            </a>
            <a
              className="underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-foreground"
              href="https://docs.google.com/document/d/1OAHky6uaVVYbb084GjncF5apxJc-1xMG/edit?usp=sharing"
              target="_blank"
              rel="noreferrer"
            >
              Read the paper
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
