import { createFileRoute } from "@tanstack/react-router";

import { SitePage } from "@/components/landing-extras";
import { Strips } from "@/components/paper";
import { POSTS, SITE, fmtDate, postImage } from "@/lib/blog";

const TITLE = "Fitwell blog: tracking food, training and progress with your AI assistant";
const DESC =
  "Guides on tracking calories, planning workouts and measuring progress by talking to Claude or ChatGPT, and how Fitwell does it.";

export const Route = createFileRoute("/blog/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE}/blog` },
      { property: "og:image", content: `${SITE}/og.png` },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESC },
      { name: "twitter:image", content: `${SITE}/og.png` },
    ],
    links: [{ rel: "canonical", href: `${SITE}/blog` }],
  }),
  component: BlogIndex,
});

function BlogIndex() {
  return (
    <SitePage page="/blog">
      <div className="mx-auto max-w-4xl px-5 pb-28 pt-12 sm:px-8 md:pt-16">
        <Strips as="h1" lines={[{ text: "The blog." }, { text: "Now with paper cuts.", tone: "hot" }]} />
        <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
          Plain guides on tracking food, training and progress by talking to your AI assistant, and release notes with a dated history of what Fitwell shipped.
        </p>
        <ul className="mt-12 space-y-5">
          {POSTS.map((p) => (
            <li key={p.slug}>
              <article className="grid gap-5 sheet p-5 sm:grid-cols-[240px_1fr] sm:p-6">
                <a href={`/blog/${p.slug}`} tabIndex={-1} aria-hidden>
                  <img src={postImage(p.slug)} alt="" width={1200} height={630} loading="lazy" decoding="async" className="shot-light h-auto w-full rounded-xl border" />
                  <img src={postImage(p.slug, true)} alt="" width={1200} height={630} loading="lazy" decoding="async" className="shot-dark h-auto w-full rounded-xl border" />
                </a>
                <div>
                <p className="text-sm text-muted-foreground">
                  {p.tag ?? "Guide"} · <time dateTime={p.date}>{fmtDate(p.date)}</time> · {p.minutes} min read
                </p>
                <h2 className="mt-2 text-2xl">
                  <a href={`/blog/${p.slug}`} className="hover:underline underline-offset-4">
                    {p.title}
                  </a>
                </h2>
                <p className="mt-3 leading-relaxed text-muted-foreground">{p.description}</p>
                </div>
              </article>
            </li>
          ))}
        </ul>
      </div>
    </SitePage>
  );
}
