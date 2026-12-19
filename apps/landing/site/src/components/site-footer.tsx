import type { ReactNode } from "react";

export function Footer({ demo = false }: { demo?: boolean }): ReactNode {
  return (
    <footer className="border-t">
      <div className="mx-auto max-w-6xl space-y-4 px-5 py-12 text-sm text-muted-foreground sm:px-8">
        {demo && <p className="font-semibold text-foreground">Screenshots show made-up demo data.</p>}
        <p>
          Food data: Frida 5.5, DTU National Food Institute (CC BY 4.0), and Open Food Facts contributors (ODbL). Exercises: free-exercise-db (public domain). Typeface: Figtree (SIL OFL).
        </p>
        <p>Fitwell is an independent project by Andrii Balokha and is not affiliated with Anthropic or OpenAI.</p>
        <p className="flex flex-wrap gap-x-6 gap-y-2">
          <a href="/" className="underline underline-offset-4 hover:text-foreground">Home</a>
          <a href="/tools" className="underline underline-offset-4 hover:text-foreground">Tools</a>
          <a href="/blog" className="underline underline-offset-4 hover:text-foreground">Blog</a>
          <a href="https://github.com/qndrey/fitwell" className="underline underline-offset-4 hover:text-foreground">Open source on GitHub</a>
          <a href="https://mcp.fitwell.fyi/privacy" className="underline underline-offset-4 hover:text-foreground">Privacy notice</a>
          <a href="mailto:hello@fitwell.fyi" className="underline underline-offset-4 hover:text-foreground">hello@fitwell.fyi</a>
        </p>
      </div>
    </footer>
  );
}
