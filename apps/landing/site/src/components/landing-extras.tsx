import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Menu, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { Footer } from "@/components/site-footer";
import { ThemeToggle } from "@/components/theme-toggle";

const prefersReduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Drops things in as they scroll into view. Content stays visible without JS or with reduced motion. */
function useReveal() {
  useEffect(() => {
    if (prefersReduced() || !("IntersectionObserver" in window)) return;
    const root = document.documentElement;
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    // What is on the screen already stays where it is: hiding it now would make it blink.
    for (const el of els) if (el.getBoundingClientRect().top < window.innerHeight) el.classList.add("is-in");
    root.classList.add("motion-ok");
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0 },
    );
    els.forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      root.classList.remove("motion-ok");
    };
  }, []);
}

const NAV = [
  { href: "/#features", label: "What it does" },
  { href: "/tools", label: "Tools" },
  { href: "/blog", label: "Blog" },
  { href: "/help", label: "Help" },
];

/** The same links behind a button on screens too narrow for the row. A `details`, so it also opens before the scripts have loaded or without them. */
function SmallMenu({ page }: { page: string }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => menu.current?.removeAttribute("open");
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !menu.current?.open) return;
      close();
      menu.current.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  return (
    <details ref={menu} className="group md:hidden">
      <summary aria-label="Menu" className="inline-flex size-11 cursor-pointer list-none items-center justify-center rounded-lg hover:bg-muted [&::-webkit-details-marker]:hidden">
        <Menu className="size-5 group-open:hidden" aria-hidden />
        <X className="hidden size-5 group-open:block" aria-hidden />
      </summary>
      <nav aria-label="Pages" className="sheet absolute inset-x-0 top-full mt-2 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl p-2">
        <ul>
          {NAV.map((n) => (
            <li key={n.href}>
              <a
                href={n.href}
                onClick={close}
                aria-current={page === n.href ? "page" : undefined}
                className={cn("flex min-h-12 items-center rounded-lg px-3 text-lg font-bold underline-offset-4 hover:bg-muted", page === n.href && "underline decoration-2")}
              >
                {n.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="mt-1 border-t pt-1">
          <ThemeToggle labelled />
        </div>
      </nav>
    </details>
  );
}

function SiteHeader({ page }: { page: string }) {
  return (
    <header className="pointer-events-none sticky top-0 z-40 px-3 pt-3 sm:px-6">
      <div className="sheet pointer-events-auto relative mx-auto flex max-w-6xl items-center gap-2 rounded-2xl py-2 pl-3 pr-2 sm:pl-4">
        <a href="/#top" className="mr-auto flex min-h-11 items-center gap-2.5 text-xl font-extrabold tracking-tight">
          <img src="/icon-512.png" alt="" width={32} height={32} className="size-8 rounded-[22%]" />
          <span className="max-[359px]:sr-only">Fitwell</span>
        </a>
        <nav aria-label="Pages" className="hidden md:block">
          <ul className="flex items-center gap-1">
            {NAV.map((n) => (
              <li key={n.href}>
                <a
                  href={n.href}
                  aria-current={page === n.href ? "page" : undefined}
                  className={cn("flex min-h-11 items-center rounded-lg px-3 font-semibold underline-offset-4 hover:underline", page === n.href && "underline decoration-2")}
                >
                  {n.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="hidden md:block">
          <ThemeToggle />
        </div>
        <a href="/#join" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-xl bg-primary px-4 font-bold text-primary-foreground hover:opacity-90">
          Add Fitwell
        </a>
        <SmallMenu page={page} />
      </div>
    </header>
  );
}

function BackToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > window.innerHeight * 1.5);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <button
      type="button"
      aria-label="Back to top"
      tabIndex={show ? 0 : -1}
      aria-hidden={!show}
      onClick={() => window.scrollTo({ top: 0, behavior: prefersReduced() ? "instant" : "smooth" })}
      className={cn("sheet fixed bottom-5 right-5 z-40 inline-flex size-12 items-center justify-center transition-opacity duration-300", show ? "opacity-100" : "pointer-events-none opacity-0")}
    >
      <ArrowUp className="size-5" aria-hidden />
    </button>
  );
}

/** The frame of every page: skip link, header, content and footer. `page` is the path of a page that is in the menu, e.g. "/tools". */
export function SitePage({ page = "", demo = false, children }: { page?: string; /** The page shows screenshots: say that their data is made up. */ demo?: boolean; children: ReactNode }) {
  useReveal();
  return (
    <div id="top" className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground">
        Skip to content
      </a>
      <SiteHeader page={page} />
      <main id="main">{children}</main>
      <Footer demo={demo} />
      <BackToTop />
    </div>
  );
}
