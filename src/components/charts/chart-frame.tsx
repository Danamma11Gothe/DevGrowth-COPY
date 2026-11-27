import { useId, type ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export type ChartRow = { label: string; value: number };

/**
 * Accessible wrapper for every chart, kept visually quiet:
 * - a visible title and the chart (the SVG is aria-hidden and inert)
 * - a plain-English summary for screen readers only (sr-only figcaption)
 * - an optional one-line muted footnote (used only where a safeguard matters)
 * - a small "Show data table" toggle with the exact numbers
 * Meaning never depends on colour: there is one series and values are labelled.
 */
export function ChartFrame({
  title,
  summary,
  footnote,
  rows,
  valueLabel,
  labelHeader,
  children,
}: {
  title: string;
  summary: string;
  footnote?: string;
  rows: ChartRow[];
  valueLabel: string;
  labelHeader: string;
  children: ReactNode;
}) {
  const summaryId = useId();
  // Nothing to draw (e.g. a brand-new developer): one short line instead of an empty chart.
  const hasData = rows.some((row) => row.value > 0);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {!hasData ? (
          <p className="py-6 text-center text-sm text-zinc-600">No data yet.</p>
        ) : (
          <>
            <figure aria-describedby={summaryId} className="m-0">
              {/* The picture is decorative for assistive tech: hidden AND inert, so nothing in it can take focus. */}
              <div aria-hidden="true" inert className="h-56 w-full">
                {children}
              </div>
              <figcaption id={summaryId} className="sr-only">
                {summary}
              </figcaption>
            </figure>
            {footnote ? <p className="text-xs text-zinc-600">{footnote}</p> : null}
            <details className="text-xs">
              <summary className="inline-block cursor-pointer rounded-sm text-zinc-600 underline-offset-2 hover:text-indigo-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
                Show data table
              </summary>
              <table className="mt-2 w-full text-left text-sm">
                <caption className="sr-only">{title}</caption>
                <thead>
                  <tr className="border-b border-zinc-300 text-xs uppercase text-zinc-600">
                    <th scope="col" className="py-1 font-medium">
                      {labelHeader}
                    </th>
                    <th scope="col" className="py-1 text-right font-medium">
                      {valueLabel}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.label} className="border-b border-zinc-200">
                      <td className="py-1">{row.label}</td>
                      <td className="py-1 text-right tabular-nums">{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        )}
      </CardContent>
    </Card>
  );
}
