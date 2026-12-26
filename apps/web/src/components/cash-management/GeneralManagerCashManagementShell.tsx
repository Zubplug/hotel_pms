import Link from 'next/link';
import { Eye, LockKeyhole } from 'lucide-react';

export function GeneralManagerCashManagementShell({ section, children }: { section: string; children: React.ReactNode }) {
  return <div className="min-h-full bg-[#f6f7f9] text-slate-900">
    <div className="border-b border-slate-200 bg-white px-3 py-3 sm:px-6 lg:px-8 print:hidden">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500"><LockKeyhole className="h-3.5 w-3.5 shrink-0 text-slate-500" /><span className="truncate">General Manager / Cash Management</span><span className="text-slate-300">/</span> <span className="shrink-0 text-slate-900">{section}</span></div>
        <div className="flex items-center justify-between gap-3 sm:justify-end"><span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-emerald-800"><Eye className="h-3 w-3" />Read-only analysis</span><Link href="/management/cash-management" className="text-[11px] font-semibold text-slate-600 transition hover:text-slate-900">Back to control center</Link></div>
      </div>
    </div>
    {children}
  </div>;
}
