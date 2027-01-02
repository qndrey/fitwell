import type { ReactNode } from "react";

import { EMAIL, GITHUB_URL, INSTAGRAM_URL, PRIVACY_URL, TIKTOK_URL } from "@/lib/site";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/tools", label: "Tools" },
  { href: "/blog", label: "Blog" },
  { href: "/help", label: "Help" },
  { href: "/roadmap", label: "Roadmap" },
  { href: "/#support", label: "Support Fitwell" },
  { href: INSTAGRAM_URL, label: "Instagram" },
  { href: TIKTOK_URL, label: "TikTok" },
  { href: GITHUB_URL, label: "Open source on GitHub" },
  { href: PRIVACY_URL, label: "Privacy notice" },
  { href: `mailto:${EMAIL}`, label: EMAIL },
];

export function Footer({ demo = false }: { demo?: boolean }): ReactNode {
  return (
    <footer className="torn bg-night text-on-night">
      <div className="mx-auto max-w-6xl space-y-5 px-5 py-12 text-sm leading-relaxed sm:px-8">
        <ul className="flex flex-wrap gap-x-6 gap-y-1 text-base font-semibold">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a href={l.href} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="space-y-3 opacity-85">
          {demo && <p className="font-semibold">Screenshots show made-up demo data. The paper person is real, in a way.</p>}
          <p>
            Food data: Frida 5.5, DTU National Food Institute (CC BY 4.0), and Open Food Facts contributors (ODbL). Exercises: free-exercise-db (public domain). Typeface: Figtree (SIL OFL).
          </p>
          <p>Fitwell is an independent project by Andrii Balokha and is not affiliated with Anthropic or OpenAI.</p>
        </div>
      </div>
    </footer>
  );
}
