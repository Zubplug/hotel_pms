import "./spa-portal.css";

export default function SpaPortalLoading() {
  return (
    <div className="spa-portal min-h-[100dvh]">
      <div className="border-b border-[color:var(--line)] bg-[var(--surface-glass)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="spa-skeleton h-9 w-9 rounded-full" />
            <div className="space-y-1.5">
              <div className="spa-skeleton h-2.5 w-20" />
              <div className="spa-skeleton h-4 w-32" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="spa-skeleton h-9 w-9 rounded-full" />
            <div className="spa-skeleton h-9 w-9 rounded-full" />
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <div className="spa-skeleton h-56 w-full rounded-[28px] sm:h-72" />
        <div className="flex gap-2 overflow-hidden">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="spa-skeleton h-9 w-28 shrink-0 rounded-full" />
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="spa-skeleton h-72 rounded-[24px]" />
          ))}
        </div>
      </div>
    </div>
  );
}
