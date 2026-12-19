import { createFileRoute, notFound } from "@tanstack/react-router";

import { BackToTop, SiteHeader, useReveal } from "@/components/landing-extras";
import { ThemeToggle } from "@/components/theme-toggle";
import { Footer } from "@/components/site-footer";
import { POSTS, SITE, fmtDate, postBySlug, postImage, type Block, type Post } from "@/lib/blog";

/** Structured data: what search engines and AI crawlers read to know this is an article, who wrote it and when. */
function jsonLd(p: Post) {
  const url = `${SITE}/blog/${p.slug}`;
  const graph: object[] = [
    {
      "@type": "BlogPosting",
      headline: p.title,
      description: p.description,
      datePublished: p.date,
      dateModified: p.updated ?? p.date,
      mainEntityOfPage: url,
      image: `${SITE}${postImage(p.slug)}`,
      author: { "@type": "Person", name: "Andrii Balokha" },
      publisher: { "@type": "Organization", name: "Fitwell", url: SITE, logo: { "@type": "ImageObject", url: `${SITE}/icon-512.png` } },
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Fitwell", item: SITE },
        { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE}/blog` },
        { "@type": "ListItem", position: 3, name: p.title, item: url },
      ],
    },
  ];
  if (p.faq?.length) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: p.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });
  }
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}

export const Route = createFileRoute("/blog/$slug")({
  loader: ({ params }) => {
    const post = postBySlug(params.slug);
    if (!post) throw notFound();
    return post;
  },
  head: ({ loaderData }) => {
    const p = loaderData;
    if (!p) return {};
    const url = `${SITE}/blog/${p.slug}`;
    return {
      meta: [
        { title: `${p.title} | Fitwell` },
        { name: "description", content: p.description },
        { property: "og:title", content: p.title },
        { property: "og:description", content: p.description },
        { property: "og:type", content: "article" },
        { property: "og:url", content: url },
        { property: "og:image", content: `${SITE}${postImage(p.slug)}` },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { property: "og:image:alt", content: `${p.title}: Fitwell` },
        { property: "article:published_time", content: p.date },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: p.title },
        { name: "twitter:description", content: p.description },
        { name: "twitter:image", content: `${SITE}${postImage(p.slug)}` },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [{ type: "application/ld+json", children: jsonLd(p) }],
    };
  },
  component: PostPage,
});

function Render({ b }: { b: Block }) {
  switch (b.t) {
    case "h2":
      return <h2 className="mt-12 text-2xl sm:text-3xl">{b.text}</h2>;
    case "p":
      return <p className="mt-5 text-lg leading-relaxed text-muted-foreground">{b.text}</p>;
    case "ul":
      return (
        <ul className="mt-5 list-disc space-y-2 pl-6 text-lg leading-relaxed text-muted-foreground marker:text-amber">
          {b.items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol className="mt-5 list-decimal space-y-2 pl-6 text-lg leading-relaxed text-muted-foreground marker:text-amber">
          {b.items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ol>
      );
    case "say":
      return (
        <blockquote className="mt-5 rounded-2xl border-l-4 border-amber bg-card px-5 py-4 text-lg font-semibold">
          <span className="sr-only">Say: </span>“{b.text}”
        </blockquote>
      );
    case "note":
      return <p className="mt-8 rounded-2xl border border-dashed p-4 text-sm leading-relaxed text-muted-foreground">{b.text}</p>;
  }
}

function PostPage() {
  useReveal();
  const p = Route.useLoaderData();
  const more = POSTS.filter((x) => x.slug !== p.slug).slice(0, 3);
  return (
    <div id="top" className="min-h-screen">
      <SiteHeader page="/blog">
        <a href="/#join" className="whitespace-nowrap rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
          How to join
        </a>
        <ThemeToggle />
      </SiteHeader>
      <main id="main" className="mx-auto max-w-3xl px-5 pb-20 pt-12 sm:px-8 md:pt-20">
        <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
          <a href="/blog" className="underline underline-offset-4 hover:text-foreground">Blog</a>
        </nav>
        <article>
          <h1 className="mt-4 text-4xl sm:text-5xl">{p.title}</h1>
          <p className="mt-4 text-sm text-muted-foreground">
            By Andrii Balokha · <time dateTime={p.date}>{fmtDate(p.date)}</time>
            {p.updated && <> · updated <time dateTime={p.updated}>{fmtDate(p.updated)}</time></>} · {p.minutes} min read
          </p>
          <figure className="mt-8">
            <img src={postImage(p.slug)} alt={`${p.title}: screens from Fitwell with made-up demo data`} width={1200} height={630} decoding="async" className="shot-light h-auto w-full rounded-2xl border" />
            <img src={postImage(p.slug, true)} alt="" aria-hidden width={1200} height={630} decoding="async" className="shot-dark h-auto w-full rounded-2xl border" />
          </figure>
          <div className="mt-8 rounded-2xl border bg-card/60 p-5">
            <p className="text-sm font-semibold uppercase tracking-wide text-amber">The short answer</p>
            <p className="mt-2 text-lg leading-relaxed">{p.answer}</p>
          </div>
          {p.body.map((b, i) => (
            <Render key={i} b={b} />
          ))}
          {p.faq && p.faq.length > 0 && (
            <section aria-labelledby="faq">
              <h2 id="faq" className="mt-12 text-2xl sm:text-3xl">Questions</h2>
              <dl className="mt-5 space-y-5">
                {p.faq.map((f) => (
                  <div key={f.q}>
                    <dt className="font-bold">{f.q}</dt>
                    <dd className="mt-1 leading-relaxed text-muted-foreground">{f.a}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </article>
        <section className="mt-14 rounded-3xl border bg-card/60 p-8">
          <h2 className="text-2xl">Try Fitwell: free, and always will be</h2>
          <p className="mt-3 leading-relaxed text-muted-foreground">
            A fitness and nutrition coach inside Claude, ChatGPT and Cursor. Add the connector, sign in with an emailed code and say hello. Your records are stored in the EU.
          </p>
          <p className="mt-5">
            <a href="/#join" className="inline-block rounded-full bg-primary px-6 py-3 font-semibold text-primary-foreground hover:opacity-90">
              How to join
            </a>
          </p>
        </section>
        {more.length > 0 && (
          <section className="mt-14">
            <h2 className="text-xl">More from the blog</h2>
            <ul className="mt-4 space-y-2">
              {more.map((m) => (
                <li key={m.slug}>
                  <a href={`/blog/${m.slug}`} className="underline underline-offset-4 hover:text-foreground">{m.title}</a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <Footer />
      <BackToTop />
    </div>
  );
}
