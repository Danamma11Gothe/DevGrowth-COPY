/**
 * GitHub repository cell/link for a project.
 * The URL comes from the database (Project.repositoryUrl) and was validated
 * on save to be https://github.com/<owner>/<repository>, so it is safe to use
 * as an href. Projects without one show "Not Connected" instead of a link.
 */
export function RepositoryLink({ url }: { url: string | null }) {
  if (!url) {
    // zinc-500 (not 400): keeps WCAG AA contrast on white and on table hover rows.
    return <span className="text-zinc-500">Not Connected</span>;
  }
  return (
    <a
      href={url}
      target="_blank"
      // noopener: the new tab cannot control this page; noreferrer: no Referer header.
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 rounded-sm font-medium text-blue-600 hover:text-blue-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      title={url}
    >
      GitHub <span aria-hidden>↗</span>
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
