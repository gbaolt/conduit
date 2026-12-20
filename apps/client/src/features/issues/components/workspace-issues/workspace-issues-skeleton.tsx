import { Skeleton } from '@conduit/ui/components/skeleton';

const TITLE_WIDTHS = ['w-48', 'w-64', 'w-40', 'w-56', 'w-44', 'w-60'];

/** The issue rows while the first page loads, sized like `IssueListRow`. */
export function WorkspaceIssuesSkeleton() {
  return (
    <div role="status" aria-label="Loading issues">
      {TITLE_WIDTHS.map((width) => (
        <div key={width} className="flex h-11 items-center gap-3 border-b px-6">
          <Skeleton className="size-4 shrink-0" />
          <Skeleton className="h-4 w-12 shrink-0" />
          <Skeleton className={`h-4 max-w-full ${width}`} />
        </div>
      ))}
    </div>
  );
}

/** The tab strip while the search params resolve. */
export function WorkspaceIssuesTabsSkeleton() {
  return <div className="h-11 shrink-0 border-b" />;
}
