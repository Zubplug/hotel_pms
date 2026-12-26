import React from 'react';

export default function HubLoading() {
  return (
    <div className="flex min-h-screen flex-col bg-[#f6f7f9] text-slate-900" aria-busy="true">
      <div className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 animate-pulse rounded-xl bg-slate-200" />
            <div className="h-4 w-24 animate-pulse rounded bg-slate-200" />
          </div>
          <div className="flex items-center gap-3">
            <div className="h-7 w-16 animate-pulse rounded-full bg-slate-100" />
            <div className="h-10 w-32 animate-pulse rounded-xl bg-slate-100" />
          </div>
        </div>
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <div className="space-y-2.5">
          <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-4 w-80 max-w-full animate-pulse rounded bg-slate-200/70" />
        </div>

        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="flex min-h-[192px] flex-col rounded-2xl border border-slate-200/80 bg-white p-6"
            >
              <div className="flex items-start justify-between">
                <div className="h-11 w-11 animate-pulse rounded-xl bg-slate-100" />
                <div className="h-5 w-20 animate-pulse rounded-full bg-slate-100" />
              </div>
              <div className="mt-5 space-y-2">
                <div className="h-5 w-36 animate-pulse rounded bg-slate-200" />
                <div className="h-3.5 w-full animate-pulse rounded bg-slate-100" />
                <div className="h-3.5 w-4/5 animate-pulse rounded bg-slate-100" />
              </div>
              <div className="mt-auto flex items-center justify-between border-t border-slate-100 pt-4">
                <div className="h-3 w-20 animate-pulse rounded bg-slate-100" />
                <div className="h-3.5 w-24 animate-pulse rounded bg-slate-200/80" />
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
