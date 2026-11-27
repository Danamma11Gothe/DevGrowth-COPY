import type { ReactNode } from "react";
import { TrendingUp } from "lucide-react";

const TAGLINE = "Code Review Learning & Developer Improvement Platform";

function Logo({ size }: { size: "lg" | "sm" }) {
  return (
    <span
      className={
        size === "lg"
          ? "flex size-14 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/25"
          : "flex size-9 items-center justify-center rounded-lg bg-indigo-700 text-white"
      }
    >
      <TrendingUp aria-hidden className={size === "lg" ? "size-7 text-white" : "size-5"} />
    </span>
  );
}

/**
 * Shared frame of /login and /register (Server Component, no data).
 *
 * - LEFT half (large screens only): deep indigo/navy gradient with the logo,
 *   name and tagline. White and indigo-100 text on indigo-900+ is well above
 *   the WCAG AA contrast ratio.
 * - RIGHT half: white, the form centered, at most 420px wide.
 * - Small screens: the left half is hidden and a compact brand header sits
 *   above the form instead.
 */
export function AuthSplitLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-white">
      <aside
        aria-label="DevGrowth"
        className="hidden w-1/2 flex-col items-center justify-center bg-linear-to-br from-indigo-950 via-indigo-900 to-slate-900 px-12 text-center text-white lg:flex"
      >
        <Logo size="lg" />
        <p className="mt-6 text-4xl font-semibold tracking-tight">DevGrowth</p>
        <p className="mt-3 max-w-sm text-lg leading-relaxed text-indigo-100">{TAGLINE}</p>
      </aside>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6">
        <div className="mb-8 flex items-center gap-3 lg:hidden">
          <Logo size="sm" />
          <div>
            <p className="text-lg font-semibold leading-tight text-zinc-900">DevGrowth</p>
            <p className="text-xs text-zinc-600">{TAGLINE}</p>
          </div>
        </div>
        <div className="w-full max-w-[420px]">{children}</div>
      </main>
    </div>
  );
}
