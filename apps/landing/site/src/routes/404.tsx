import { createFileRoute } from "@tanstack/react-router";

import { NotFoundComponent } from "./__root";

// Prerendered so that Cloudflare has a page to show for an address that does not exist (scripts/not-found.mjs turns it into 404.html).
export const Route = createFileRoute("/404")({
  head: () => ({ meta: [{ title: "Page not found | Fitwell" }, { name: "robots", content: "noindex" }] }),
  component: NotFoundComponent,
});
