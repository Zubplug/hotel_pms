'use client';

import { useEffect, useState } from 'react';
import { ArrowRightLeft, Loader2, X } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { PosSelectionMenu } from '@/components/pos/PosSelectionMenu';

export function PosTableTransferModal({
  isOpen, onClose, currentOrderId, currentTableId, currentTableName, outletId, operatorToken, onComplete,
}: { isOpen: boolean; onClose: () => void; currentOrderId?: string | null; currentTableId?: string | null; currentTableName?: string | null; outletId: string; operatorToken?: string | null; onComplete: () => void }) {
  const { provider } = useLodgeCoreProvider();
  const [tables, setTables] = useState<any[]>([]);
  const [targetTableId, setTargetTableId] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !outletId) return;
    let cancelled = false;
    const load = async () => {
      setIsLoading(true); setError(''); setTargetTableId('');
      try {
        const plans = await provider.pos.getFloorPlans(outletId, operatorToken);
        const allTables: any[] = [];
        for (const plan of plans.data ?? []) {
          const result = await provider.pos.getTables(plan.id, operatorToken);
          allTables.push(...(result.data ?? []));
        }
        if (!cancelled) setTables(allTables);
      } catch (caught: any) { if (!cancelled) setError(caught.message || 'Could not load available tables.'); }
      finally { if (!cancelled) setIsLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [isOpen, operatorToken, outletId, provider]);

  if (!isOpen) return null;
  const eligibleTables = tables.filter((table) => !table.currentOrderId && table.id !== currentTableId);
  const tableOptions = eligibleTables.map((table) => ({ id: table.id, label: String(table.name || 'Unnamed table'), secondary: `${table.capacity || 0} seats` }));
  const submit = async () => {
    setIsSubmitting(true); setError('');
    try {
      if (!currentOrderId) throw new Error('Open an active table order before transferring it.');
      if (!targetTableId) throw new Error('Select an available destination table.');
      const result = await provider.pos.transferOrderToTable(currentOrderId, targetTableId);
      if (result.error) throw new Error(result.error);
      onComplete(); onClose();
    } catch (caught: any) { setError(caught.message || 'Table transfer could not be completed.'); }
    finally { setIsSubmitting(false); }
  };

  return <div className="fixed inset-0 z-[170] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="table-transfer-title">
    <section className="w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl">
      <header className="flex items-center justify-between bg-slate-950 px-5 py-4 text-white"><div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-500/20 text-indigo-300"><ArrowRightLeft className="h-5 w-5" /></span><div><p className="text-[10px] font-black uppercase tracking-[.18em] text-indigo-300">POS utility</p><h2 id="table-transfer-title" className="text-lg font-black">Table Transfer</h2></div></div><button type="button" onClick={onClose} aria-label="Close table transfer" className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button></header>
      <div className="p-5"><p className="text-sm leading-6 text-slate-600">Move the active order from <strong>{currentTableName || 'the current table'}</strong> to another available table. The order and table occupancy update together.</p><label className="mt-5 block text-xs font-black uppercase tracking-wider text-slate-500">Destination table</label><div className="mt-2"><PosSelectionMenu value={targetTableId} onChange={setTargetTableId} options={tableOptions} loading={isLoading} placeholder="Select an available table" searchPlaceholder="Search tables…" /></div>{!isLoading && eligibleTables.length === 0 && <p className="mt-3 text-xs font-semibold text-amber-600">No available destination tables are currently open.</p>}{error && <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p>}</div>
      <footer className="flex justify-end gap-3 border-t border-slate-100 bg-slate-50 px-5 py-4"><button type="button" onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-600">Cancel</button><button type="button" onClick={() => void submit()} disabled={isSubmitting || isLoading} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-black text-white shadow hover:bg-indigo-700 disabled:opacity-50">{isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}Transfer order</button></footer>
    </section>
  </div>;
}
