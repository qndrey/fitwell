import { Fragment, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";

import { cn } from "@/lib/utils";
import type { Question } from "@/lib/help";

// The pictures of the paper style, made by scripts/make-paper-images.mjs. Update the sizes when they are made again (the script prints them).
const files = import.meta.glob<string>("../assets/paper/*.webp", { eager: true, import: "default" });
const file = (name: string) => files[`../assets/paper/${name}.webp`];
const CUTOUTS = {
  phone: [304, 900],
  bowl: [332, 900],
  point: [438, 860],
  cow: [969, 940],
  portrait: [778, 860],
  team: [815, 640],
  jump: [341, 640],
  squint: [268, 760],
  rope: [267, 760],
  trip: [538, 760],
  spill: [508, 520],
  shrug: [479, 860],
} as const;
const SCREENS = { results: [640, 1476], swap: [640, 1322], food: [640, 708], dashboard: [640, 1473], crew: [720, 520], coach: [720, 520], household: [720, 520] } as const;

/** The size step for lines of this length: a strip never wraps, its letters shrink with the column instead (see .strips in styles.css). */
export function fitFor(texts: string[]) {
  const longest = Math.max(...texts.map((t) => t.length));
  return longest <= 15 ? "" : longest <= 20 ? "fit-20" : "fit-32";
}

/** A headline on paper strips: one line per strip. `hot` is the coloured strip, `contrast` the one that stands out most. It fills the width of its parent. */
export function Strips({ as: Tag = "h2", lines, className, boxClass }: { as?: "h1" | "h2"; lines: { text: string; tone?: "hot" | "contrast" }[]; className?: string; /** For the column around the strips. */ boxClass?: string }) {
  return (
    <div className={cn("strips-box", boxClass)}>
      <Tag className={cn("strips", fitFor(lines.map((l) => l.text)), className)}>
        {lines.map((l, i) => (
          <span key={l.text} className={l.tone}>
            {l.text}
            {i < lines.length - 1 && " "}
          </span>
        ))}
      </Tag>
    </div>
  );
}

/** The paper character (decoration, so no alt text: the words beside it say everything). */
export function Cutout({ name, className, priority = false }: { name: keyof typeof CUTOUTS; className?: string; priority?: boolean }) {
  const [width, height] = CUTOUTS[name];
  return <img src={file(name)} alt="" width={width} height={height} loading={priority ? "eager" : "lazy"} decoding="async" className={cn("cutout pointer-events-none max-w-none select-none", className)} />;
}

export function Squat({ className }: { className?: string }) {
  return (
    <div data-reveal className={cn("squat cutout pointer-events-none", className)} aria-hidden>
      <img src={file("squat")} alt="" width={2265} height={720} loading="lazy" decoding="async" />
    </div>
  );
}

/** A real app screen on a sheet of paper, in the light or dark version of the page's theme. */
export function Screen({ name, alt, className, priority = false }: { name: keyof typeof SCREENS; alt: string; className?: string; priority?: boolean }) {
  const [width, height] = SCREENS[name];
  const img = "h-auto w-full";
  return (
    <div className={cn("overflow-hidden rounded-[22px] bg-card p-2.5 shadow-phone", className)}>
      <div className="overflow-hidden rounded-[14px]">
        <img src={file(`screen-${name}-light`)} alt={alt} width={width} height={height} loading={priority ? "eager" : "lazy"} decoding="async" className={cn("shot-light", img)} />
        <img src={file(`screen-${name}-dark`)} alt="" aria-hidden width={width} height={height} loading="lazy" decoding="async" className={cn("shot-dark", img)} />
      </div>
    </div>
  );
}

export const reelCover = () => file("reel-cover");

const BUTTON = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-6 py-3 text-center text-lg font-bold leading-tight transition-transform hover:-translate-y-0.5 active:translate-y-0";
/** A link that looks like a button: straight, big and easy to hit. */
export function ButtonLink({ href, children, tone = "ink", className, external = false }: { href: string; children: ReactNode; tone?: "ink" | "paper"; className?: string; external?: boolean }) {
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={cn(BUTTON, tone === "ink" ? "bg-primary text-primary-foreground shadow-[0_3px_0_rgb(0_0_0/0.35),5px_9px_14px_rgb(0_0_0/0.18)]" : "sheet rounded-xl", className)}
    >
      {children}
    </a>
  );
}

export function CopyBox({ value, label }: { value: string; label: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "selected">("idle");
  const codeRef = useRef<HTMLSpanElement>(null);

  const selectCode = () => {
    const el = codeRef.current;
    if (!el || !window.getSelection()) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  };

  return (
    <div>
      <div className="flex items-center gap-2 rounded-xl bg-muted p-1.5 pl-3">
        <code ref={codeRef} className="min-w-0 flex-1 py-1 font-mono text-xs leading-snug sm:text-sm [overflow-wrap:anywhere]">
          {/* If an address has to break, then after "https://" and not in the middle of the name. */}
          {value.split(/(?<=:\/\/)/).map((part, i) => (
            <Fragment key={part}>
              {i > 0 && <wbr />}
              {part}
            </Fragment>
          ))}
        </code>
        <button
          type="button"
          aria-label={`Copy ${label}`}
          onClick={async () => {
            try {
              if (!navigator.clipboard) throw new Error("Clipboard unavailable");
              await navigator.clipboard.writeText(value);
              setStatus("copied");
              setTimeout(() => setStatus((s) => (s === "copied" ? "idle" : s)), 1800);
            } catch {
              selectCode();
              setStatus("selected");
            }
          }}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-sm font-bold text-primary-foreground hover:opacity-90"
        >
          {status === "copied" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
          <span>{status === "copied" ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <p aria-live="polite" className={status === "selected" ? "mt-1 text-sm text-muted-foreground" : "sr-only"}>
        {status === "copied" ? "Copied" : status === "selected" ? "Selected: press copy on your keyboard" : ""}
      </p>
    </div>
  );
}

export function Questions({ items, className }: { items: Question[]; className?: string }) {
  return (
    <div className={cn("space-y-3", className)}>
      {items.map((f) => (
        <details key={f.q} className="sheet group rounded-2xl px-5">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3.5 font-bold [&::-webkit-details-marker]:hidden">
            {f.q}
            <ChevronDown className="size-5 shrink-0 text-amber transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-2 pb-5 leading-relaxed text-muted-foreground">
            {(Array.isArray(f.a) ? f.a : [f.a]).map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
