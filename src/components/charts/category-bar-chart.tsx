"use client";

import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartFrame } from "@/components/charts/chart-frame";

export type CategoryValue = { name: string; value: number };

/**
 * Horizontal bars per mistake category (counts only — categories, never people).
 * Each bar carries its number as a label, so nothing depends on colour.
 */
export function CategoryBarChart({
  title,
  description,
  data,
  valueLabel = "Pull requests with feedback",
}: {
  title: string;
  description?: string;
  data: CategoryValue[];
  valueLabel?: string;
}) {
  const rows = data.map((d) => ({ label: d.name, value: d.value }));
  const summary =
    rows.length === 0
      ? "No feedback recorded yet."
      : `${rows.length} categor${rows.length === 1 ? "y" : "ies"}: ${rows
          .map((r) => `${r.label} ${r.value}`)
          .join(", ")}.`;

  return (
    <ChartFrame title={title} description={description} summary={summary} rows={rows} valueLabel={valueLabel} labelHeader="Category">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart accessibilityLayer={false} data={rows} layout="vertical" margin={{ top: 0, right: 32, bottom: 0, left: 8 }}>
          <XAxis type="number" allowDecimals={false} hide />
          <YAxis
            type="category"
            dataKey="label"
            width={130}
            tick={{ fontSize: 12, fill: "#3f3f46" }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip cursor={{ fill: "#f4f4f5" }} formatter={(value) => [value, valueLabel]} />
          <Bar dataKey="value" name={valueLabel} fill="#4f46e5" radius={[0, 3, 3, 0]} barSize={18} isAnimationActive={false}>
            <LabelList dataKey="value" position="right" fontSize={11} fill="#3f3f46" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
