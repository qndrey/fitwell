import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { SitePage } from "../components/landing-extras";
import { ButtonLink, Cutout, Strips } from "../components/paper";
import { reportLovableError } from "../lib/lovable-error-reporting";

export function NotFoundComponent() {
  return (
    <SitePage>
      <div className="mx-auto flex max-w-4xl flex-col items-center gap-8 px-5 pb-28 pt-14 sm:px-8 md:flex-row md:justify-center md:gap-16 md:pt-20">
        <Cutout name="trip" priority className="h-[300px] w-auto md:h-[400px]" />
        <div className="w-full md:max-w-[480px]">
          <Strips as="h1" lines={[{ text: "I tripped.", tone: "hot" }, { text: "The page is gone." }]} />
          <p className="mt-6 max-w-sm text-lg leading-relaxed">There is nothing at this address. The rest of the site is still standing.</p>
          <ButtonLink href="/" className="mt-7">
            Back to the start
          </ButtonLink>
        </div>
      </div>
    </SitePage>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-5">
      <div className="sheet max-w-md p-8 text-center">
        <h1 className="text-2xl">This page didn't load</h1>
        <p className="mt-2 text-muted-foreground">That was me, not you.</p>
        <button
          type="button"
          onClick={() => {
            router.invalidate();
            reset();
          }}
          className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-primary px-5 font-bold text-primary-foreground"
        >
          Try again
        </button>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "#ebe5d8", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#2c2620", media: "(prefers-color-scheme: dark)" },
      { property: "og:site_name", content: "Fitwell" },
    ],
    // Applies a theme the visitor chose earlier before the first paint (no flash); the page's CSP lists this script by hash.
    scripts: [
      {
        children:
          'try{var t=localStorage.getItem("fitwell-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}',
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", sizes: "48x48" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
    </QueryClientProvider>
  );
}
