import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

type ThemeMode = "auto" | "light" | "dark";
const THEME_ORDER: ThemeMode[] = ["auto", "light", "dark"];
const THEME_LABEL: Record<ThemeMode, string> = { auto: "Match system", light: "Light", dark: "Dark" };

/** The header has one on wide screens and one, `labelled`, in the menu of small ones; they tell each other about a change. */
export function ThemeToggle({ labelled = false }: { labelled?: boolean }) {
  const [mode, setMode] = useState<ThemeMode>("auto");

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("fitwell-theme");
      if (stored === "light" || stored === "dark") setMode(stored);
    } catch {
      /* storage blocked: stay on the system theme */
    }
    const changed = (e: Event) => setMode((e as CustomEvent<ThemeMode>).detail);
    window.addEventListener("fitwell-theme", changed);
    return () => window.removeEventListener("fitwell-theme", changed);
  }, []);

  const choose = (next: ThemeMode) => {
    window.dispatchEvent(new CustomEvent("fitwell-theme", { detail: next }));
    if (next === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", next);
    try {
      if (next === "auto") window.localStorage.removeItem("fitwell-theme");
      else window.localStorage.setItem("fitwell-theme", next);
    } catch {
      /* ignore */
    }
  };

  const Icon = mode === "light" ? Sun : mode === "dark" ? Moon : Monitor;
  const next = THEME_ORDER[(THEME_ORDER.indexOf(mode) + 1) % THEME_ORDER.length] ?? "auto";
  return (
    <button
      type="button"
      onClick={() => choose(next)}
      aria-label={`Colour theme: ${THEME_LABEL[mode]}. Switch to ${THEME_LABEL[next]}.`}
      title={`Theme: ${THEME_LABEL[mode]}`}
      className={labelled ? "flex min-h-12 w-full items-center justify-between rounded-lg px-3 text-left font-semibold hover:bg-muted" : "inline-flex size-11 items-center justify-center rounded-lg hover:bg-muted"}
    >
      {labelled && <span>Theme: {THEME_LABEL[mode]}</span>}
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
