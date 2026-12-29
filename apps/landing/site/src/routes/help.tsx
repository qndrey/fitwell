import { createFileRoute } from "@tanstack/react-router";
import { Mail } from "lucide-react";

import { FAQS, TROUBLES } from "@/lib/help";
import { EMAIL, OG_ALT, OG_IMAGE } from "@/lib/site";
import { SitePage } from "@/components/landing-extras";
import { Cutout, Questions, Strips } from "@/components/paper";

const TITLE = "Fitwell help: questions and troubleshooting";
const DESC = "Answers about signing in, food data, allergies, friends, coaching, emails and privacy in Fitwell, and what to do when something doesn't work.";

function jsonLd(): string {
  const mainEntity = [...TROUBLES, ...FAQS].map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: Array.isArray(f.a) ? f.a.join(" ") : f.a } }));
  return JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity }).replace(/</g, "\\u003c");
}

export const Route = createFileRoute("/help")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://fitwell.fyi/help" },
      { property: "og:image", content: OG_IMAGE },
      { property: "og:image:alt", content: OG_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESC },
      { name: "twitter:image", content: OG_IMAGE },
    ],
    links: [{ rel: "canonical", href: "https://fitwell.fyi/help" }],
    scripts: [{ type: "application/ld+json", children: jsonLd() }],
  }),
  component: Help,
});

function Help() {
  return (
    <SitePage page="/help">
      <div className="mx-auto max-w-6xl px-5 pb-28 pt-12 sm:px-8 md:pt-16">
        <div className="flex items-end justify-between gap-6">
          <div className="min-w-0 flex-1 md:pb-8">
            <Strips as="h1" lines={[{ text: "Something's" }, { text: "not working?", tone: "hot" }]} />
            <p className="mt-6 max-w-lg text-xl font-semibold leading-snug">It's probably one of these. If not, write to me and I'll look at it, the right way up.</p>
          </div>
          <Cutout name="squint" priority className="hidden h-[340px] w-auto sm:block" />
        </div>
        <div className="mt-10 grid items-start gap-x-10 gap-y-14 lg:grid-cols-2">
          <section id="troubleshooting" className="scroll-mt-24">
            <h2 className="text-3xl">When something doesn't work</h2>
            <Questions items={TROUBLES} className="mt-6" />
            <p className="sheet mt-5 flex items-start gap-3 p-5 leading-relaxed">
              <Mail className="mt-1 size-5 shrink-0 text-amber" aria-hidden />
              <span>
                Still stuck? Email{" "}
                <a href={`mailto:${EMAIL}`} className="font-bold underline underline-offset-4">
                  {EMAIL}
                </a>{" "}
                with what you see.
              </span>
            </p>
          </section>
          <section id="questions" className="scroll-mt-24">
            <h2 className="text-3xl">Good questions</h2>
            <Questions items={FAQS} className="mt-6" />
          </section>
        </div>
      </div>
    </SitePage>
  );
}
