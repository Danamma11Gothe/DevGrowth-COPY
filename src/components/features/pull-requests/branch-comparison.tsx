/**
 * "feature/login → main". Pull requests created before branches were recorded
 * have neither, and show "Not recorded" instead.
 */
export function BranchComparison({ source, target }: { source: string | null; target: string | null }) {
  if (!source || !target) {
    return <span className="text-zinc-500">Not recorded</span>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <code className="break-all rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs text-zinc-800">{source}</code>
      <span aria-hidden className="text-zinc-500">
        →
      </span>
      <span className="sr-only">into</span>
      <code className="break-all rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs text-zinc-800">{target}</code>
    </span>
  );
}
