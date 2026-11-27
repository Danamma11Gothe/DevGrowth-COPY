"use client";

import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartFrame } from "@/components/charts/chart-frame";
import { formatMonth } from "@/lib/format";

export type MonthlyValue = { month: string; value: number };

/**
 * Bars per month (e.g. distinct pull requests that received feedback).
 * Data flow: SQLite -> Prisma -> analytics service (counts per month)
 *            -> Server Component page -> this client chart (props only).
 */
export function MonthlyTrendChart({
  title,
  data,
  footnote,
  valueLabel = "Pull requests with feedback",
}: {
  title: string;
  data: MonthlyValue[];
  /** One short visible line (only My Progress and Team Insights use it). */
  footnote?: string;
  valueLabel?: string;
}) {
  const rows = data.map((d) => ({ label: formatMonth(d.month), value: d.value }));
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  const peak = rows.reduce<(typeof rows)[number] | null>((best, r) => (!best || r.value > best.value ? r : best), null);
  const summary =
    rows.length === 0
      ? "No data yet."
      : `${rows[0]?.label} to ${rows.at(-1)?.label}: ${total} in total${
          peak && peak.value > 0 ? `; highest month ${peak.label} with ${peak.value}` : ""
        }. These are counts only; a month with 0 does not mean an issue is fixed.`;

  return (
    <ChartFrame title={title} summary={summary} footnote={footnote} rows={rows} valueLabel={valueLabel} labelHeader="Month">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart accessibilityLayer={false} data={rows} margin={{ top: 16, right: 8, bottom: 0, left: -16 }}>
          <CartesianGrid vertical={false} stroke="#e4e4e7" />
          <XAxis dataKey="label" tick={{ fontSize: 12, fill: "#52525b" }} tickLine={false} axisLine={{ stroke: "#d4d4d8" }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#52525b" }} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ fill: "#f4f4f5" }} formatter={(value) => [value, valueLabel]} />
          <Bar dataKey="value" name={valueLabel} fill="#4f46e5" radius={[3, 3, 0, 0]} isAnimationActive={false}>
            <LabelList dataKey="value" position="top" fontSize={11} fill="#3f3f46" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
