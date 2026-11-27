import { useId, type ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export type ChartRow = { label: string; value: number };

/**
 * Accessible wrapper for every chart:
 * - a visible title and description
 * - a text summary (screen readers read this; the SVG itself is aria-hidden)
 * - a "Show data table" disclosure with the exact numbers
 * Meaning never depends on colour: there is one series and values are labelled.
 */
export function ChartFrame({
  title,
  description,
  summary,
  rows,
  valueLabel,
  labelHeader,
  children,
}: {
  title: string;
  description?: string;
  summary: string;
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
        {description ? <CardDescription>{description}</CardDescription> : null}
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
          <figcaption id={summaryId} className="mt-2 text-sm text-zinc-600">
            {summary}
          </figcaption>
        </figure>
        <details className="text-sm">
          <summary className="cursor-pointer rounded-sm font-medium text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
            Show data table
          </summary>
          <table className="mt-2 w-full text-left">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-b border-zinc-200 text-xs uppercase text-zinc-500">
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
                <tr key={row.label} className="border-b border-zinc-100">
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
