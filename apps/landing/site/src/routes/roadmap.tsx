import { createFileRoute } from "@tanstack/react-router";

import { OG_ALT, OG_IMAGE } from "@/lib/site";
import { SitePage } from "@/components/landing-extras";
import { Cutout, Strips } from "@/components/paper";
import { Roadmap } from "@/components/roadmap";

const TITLE = "Fitwell roadmap: what is done and what comes next";
const DESC = "What Fitwell can do today, what is being built now and which ideas come later. Plans, not promises.";

export const Route = createFileRoute("/roadmap")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://fitwell.fyi/roadmap" },
      { property: "og:image", content: OG_IMAGE },
      { property: "og:image:alt", content: OG_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESC },
      { name: "twitter:image", content: OG_IMAGE },
    ],
    links: [{ rel: "canonical", href: "https://fitwell.fyi/roadmap" }],
  }),
  component: RoadmapPage,
});

function RoadmapPage() {
  return (
    <SitePage page="/roadmap">
      <div className="mx-auto max-w-6xl px-5 pb-28 pt-12 sm:px-8 md:pt-16">
        <div className="flex items-end justify-between gap-6">
          <div className="min-w-0 flex-1 md:pb-8">
            <Strips as="h1" lines={[{ text: "The plan." }, { text: "It has knots.", tone: "hot" }]} />
            <p className="mt-6 max-w-lg text-xl font-semibold leading-snug">Pick a stage to see what's in it. Anything about friends is opt-in: nothing is shared unless you turn it on.</p>
          </div>
          <Cutout name="rope" priority className="hidden h-[340px] w-auto sm:block" />
        </div>
        <Roadmap />
      </div>
    </SitePage>
  );
}
