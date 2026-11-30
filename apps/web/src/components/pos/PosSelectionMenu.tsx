'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

export type PosSelectionOption = { id: string; label: string; secondary?: string };

export function PosSelectionMenu({ value, onChange, options, placeholder, loading = false, searchPlaceholder = 'Search options…' }: { value: string; onChange: (value: string) => void; options: PosSelectionOption[]; placeholder: string; loading?: boolean; searchPlaceholder?: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.id === value);
  const filtered = options.filter((option) => `${option.label} ${option.secondary || ''}`.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return <div ref={containerRef} className="relative">
    <button type="button" onClick={() => setOpen((current) => !current)} aria-haspopup="listbox" aria-expanded={open} disabled={loading} className="flex h-12 w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 text-left text-sm font-semibold text-slate-700 outline-none transition hover:border-indigo-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:cursor-wait disabled:opacity-60"><span className={selected ? 'truncate text-slate-800' : 'truncate text-slate-400'}>{loading ? 'Loading…' : selected?.label || placeholder}</span><ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} /></button>
    {open && <div className="absolute left-0 right-0 z-40 mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl ring-1 ring-slate-950/5" role="listbox">
      <div className="relative p-1"><Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={searchPlaceholder} className="h-10 w-full rounded-xl bg-slate-50 pl-9 pr-3 text-sm outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-indigo-300" /></div>
      <div className="max-h-56 overflow-y-auto pt-1">{filtered.length ? filtered.map((option) => <button key={option.id} type="button" role="option" aria-selected={value === option.id} onClick={() => { onChange(option.id); setOpen(false); setQuery(''); }} className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-indigo-50 ${value === option.id ? 'bg-indigo-50' : ''}`}><span className="min-w-0"><span className="block truncate text-sm font-bold text-slate-800">{option.label}</span>{option.secondary && <span className="mt-1 block truncate text-[10px] font-bold uppercase tracking-wider text-slate-400">{option.secondary}</span>}</span>{value === option.id && <Check className="h-4 w-4 shrink-0 text-indigo-600" />}</button>) : <p className="p-5 text-center text-xs font-bold text-slate-500">No matching options.</p>}</div>
    </div>}
  </div>;
}
