'use client';

import { useEffect, useState } from 'react';
import { ArrowRightLeft, Calculator, GitMerge, Loader2, X } from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

type Tool = 'TRANSFER' | 'CALCULATOR' | 'MERGE';

function calculateExpression(expression: string): number {
  const tokens = expression.replace(/\s+/g, '').match(/\d*\.?\d+|[()+\-*/%]/g);
  if (!tokens || tokens.join('') !== expression.replace(/\s+/g, '')) throw new Error('Enter a valid calculation.');

  const values: number[] = [];
  const operators: string[] = [];
  const precedence: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2 };
  const apply = () => {
    const operator = operators.pop();
    const right = values.pop();
    const left = values.pop();
    if (!operator || left === undefined || right === undefined) throw new Error('Enter a valid calculation.');
    if (operator === '/' && right === 0) throw new Error('Cannot divide by zero.');
    values.push(operator === '+' ? left + right : operator === '-' ? left - right : operator === '*' ? left * right : operator === '/' ? left / right : left % right);
  };

  for (const token of tokens) {
    if (/^\d/.test(token) || token.startsWith('.')) values.push(Number(token));
    else if (token === '(') operators.push(token);
    else if (token === ')') {
      while (operators.at(-1) && operators.at(-1) !== '(') apply();
      if (operators.pop() !== '(') throw new Error('Enter a valid calculation.');
    } else {
      while (true) {
        const topOperator = operators.at(-1);
        if (!topOperator || topOperator === '(' || precedence[topOperator] === undefined || precedence[token] === undefined || precedence[topOperator] < precedence[token]) break;
        apply();
      }
      operators.push(token);
    }
  }
  while (operators.length) {
    if (operators.at(-1) === '(') throw new Error('Enter a valid calculation.');
    apply();
  }
  if (values.length !== 1 || !Number.isFinite(values[0])) throw new Error('Enter a valid calculation.');
  return values[0];
}

export function PosQuickToolsModal({
  isOpen, onClose, currentOrderId, currentTableId, currentTableName, outletId,
  sessionId, operatorToken, onComplete,
}: {
  isOpen: boolean;
  onClose: () => void;
  currentOrderId?: string | null;
  currentTableId?: string | null;
  currentTableName?: string | null;
  outletId: string;
  sessionId?: string | null;
  operatorToken?: string | null;
  onComplete: () => void;
}) {
  const { provider } = useLodgeCoreProvider();
  const [tool, setTool] = useState<Tool>('TRANSFER');
  const [tables, setTables] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [targetTableId, setTargetTableId] = useState('');
  const [targetOrderId, setTargetOrderId] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [expression, setExpression] = useState('');
  const [calculatorResult, setCalculatorResult] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setTool('TRANSFER'); setTargetTableId(''); setTargetOrderId(''); setError('');
    setExpression(''); setCalculatorResult('');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || tool !== 'TRANSFER' || !outletId) return;
    let cancelled = false;
    const load = async () => {
      setIsLoading(true); setError('');
      try {
        const plans = await provider.pos.getFloorPlans(outletId, operatorToken);
        const allTables: any[] = [];
        for (const plan of plans.data ?? []) {
          const result = await provider.pos.getTables(plan.id, operatorToken);
          allTables.push(...(result.data ?? []));
        }
        if (!cancelled) setTables(allTables);
      } catch (e: any) { if (!cancelled) setError(e.message || 'Could not load tables.'); }
      finally { if (!cancelled) setIsLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [isOpen, tool, outletId, operatorToken, provider]);

  useEffect(() => {
    if (!isOpen || tool !== 'MERGE' || !sessionId) return;
    let cancelled = false;
    const load = async () => {
      setIsLoading(true); setError('');
      try {
        const result = await provider.pos.getActiveOrders(sessionId, operatorToken || '', 'all_open', 1, 100);
        if (!cancelled) setOrders((result.data ?? []).filter((order: any) => order.id !== currentOrderId));
      } catch (e: any) { if (!cancelled) setError(e.message || 'Could not load open orders.'); }
      finally { if (!cancelled) setIsLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [isOpen, tool, sessionId, operatorToken, currentOrderId, provider]);

  const eligibleTables = tables.filter(table => !table.currentOrderId && table.id !== currentTableId);
  const selectedOrder = orders.find(order => order.id === targetOrderId);
  const submit = async () => {
    setIsSubmitting(true); setError('');
    try {
      if (tool === 'TRANSFER') {
        if (!currentOrderId) throw new Error('Open an active table order before transferring it.');
        if (!targetTableId) throw new Error('Select an available destination table.');
        const result = await provider.pos.transferOrderToTable(currentOrderId, targetTableId);
        if (result.error) throw new Error(result.error);
        onComplete(); onClose(); return;
      }
      if (tool === 'MERGE') {
        if (!currentOrderId) throw new Error('Open the order that should receive the items first.');
        if (!targetOrderId) throw new Error('Select an eligible open order to merge.');
        const result = await provider.pos.mergeOpenOrders(targetOrderId, currentOrderId);
        if (result.error) throw new Error(result.error);
        onComplete(); onClose(); return;
      }
    } catch (e: any) { setError(e.message || 'Operation could not be completed.'); }
    finally { setIsSubmitting(false); }
  };

  if (!isOpen) return null;
  const tabs: Array<{ id: Tool; label: string; icon: any }> = [
    { id: 'TRANSFER', label: 'Table Transfer', icon: ArrowRightLeft },
    { id: 'CALCULATOR', label: 'Quick Calculator', icon: Calculator },
    { id: 'MERGE', label: 'Order Merge', icon: GitMerge },
  ];

  return (
    <div className="fixed inset-0 z-[170] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-indigo-500">POS tools</p><h2 className="text-xl font-black text-slate-900">Service workspace</h2></div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>
        <div className="grid grid-cols-3 gap-2 border-b border-slate-100 bg-slate-50 p-3">
          {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => { setTool(id); setError(''); }} className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold ${tool === id ? 'bg-indigo-600 text-white shadow' : 'text-slate-500 hover:bg-white'}`}><Icon className="h-4 w-4" />{label}</button>)}
        </div>

        <div className="min-h-[280px] overflow-y-auto p-5">
          {tool === 'TRANSFER' && <>
            <p className="text-sm text-slate-600">Move the active order from <strong>{currentTableName || 'the current table'}</strong> to an available table. The order and table occupancy update together.</p>
            <label className="mt-5 block text-xs font-black uppercase tracking-wider text-slate-500">Destination table</label>
            <select value={targetTableId} onChange={e => setTargetTableId(e.target.value)} disabled={isLoading} className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 outline-none focus:border-indigo-500">
              <option value="">{isLoading ? 'Loading tables…' : 'Select an available table'}</option>
              {eligibleTables.map(table => <option key={table.id} value={table.id}>{table.name} · {table.capacity} seats</option>)}
            </select>
            {!isLoading && eligibleTables.length === 0 && <p className="mt-3 text-xs font-semibold text-amber-600">No available destination tables are currently open.</p>}
          </>}
          {tool === 'MERGE' && <>
            <p className="text-sm text-slate-600">Select another active unpaid order to add into the currently open order. Paid, pending-payment, split-bill, closed, and cross-shift orders are blocked.</p>
            <label className="mt-5 block text-xs font-black uppercase tracking-wider text-slate-500">Order to merge into this order</label>
            <select value={targetOrderId} onChange={e => setTargetOrderId(e.target.value)} disabled={isLoading} className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 outline-none focus:border-indigo-500">
              <option value="">{isLoading ? 'Loading open orders…' : 'Select an eligible open order'}</option>
              {orders.map(order => <option key={order.id} value={order.id}>{order.orderNumber || order.id.slice(0, 8)} · {order.tableNumber || 'Walk-in'} · {formatCurrency(Number(order.total || 0))}</option>)}
            </select>
            {selectedOrder && <div className="mt-4 rounded-xl bg-indigo-50 p-3 text-xs font-semibold text-indigo-800">This order will be absorbed into the active order. Its items and audit history are preserved.</div>}
          </>}
          {tool === 'CALCULATOR' && <div className="mx-auto max-w-md">
            <p className="text-sm text-slate-600">Use standard arithmetic for quick operational calculations. Nothing is posted to an order or folio.</p>
            <input aria-label="Calculator expression" inputMode="decimal" value={expression} onChange={e => { setExpression(e.target.value); setCalculatorResult(''); }} onKeyDown={e => { if (e.key === 'Enter') { try { setCalculatorResult(String(calculateExpression(expression))); setError(''); } catch (error: any) { setError(error.message); } } }} placeholder="Example: 50000 + 3375" className="mt-5 h-14 w-full rounded-2xl border border-slate-200 px-4 text-right text-2xl font-black text-slate-900 outline-none focus:border-indigo-500" />
            <div className="mt-2 min-h-10 rounded-xl bg-slate-900 px-4 py-2 text-right text-xl font-black text-white">{calculatorResult || '0'}</div>
            <div className="mt-4 grid grid-cols-4 gap-2">
              {['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '0', '.', '(', ')', '%', 'C', '⌫', '+'].map(key => <button key={key} type="button" onClick={() => { if (key === 'C') { setExpression(''); setCalculatorResult(''); setError(''); } else if (key === '⌫') setExpression(value => value.slice(0, -1)); else if (key === '+') setExpression(value => `${value}+`); else setExpression(value => `${value}${key}`); }} className={`h-12 rounded-xl text-sm font-black ${key === 'C' ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-700 hover:bg-indigo-100'}`}>{key}</button>)}
              <button type="button" onClick={() => { try { setCalculatorResult(String(calculateExpression(expression))); setError(''); } catch (error: any) { setError(error.message); } }} className="col-span-4 h-12 rounded-xl bg-indigo-600 text-sm font-black text-white hover:bg-indigo-700">Calculate</button>
            </div>
            <p className="mt-4 text-xs text-slate-400">Reference only — it never creates a payment, changes an order, or affects accounting.</p>
          </div>}
          {error && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</div>}
        </div>
        {tool !== 'CALCULATOR' && <div className="flex justify-end gap-3 border-t border-slate-100 bg-slate-50 px-5 py-4"><button type="button" onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-600">Cancel</button><button type="button" onClick={() => void submit()} disabled={isSubmitting || isLoading} className="flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-black text-white shadow hover:bg-indigo-700 disabled:opacity-50">{isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}{tool === 'TRANSFER' ? 'Transfer order' : 'Merge orders'}</button></div>}
      </div>
    </div>
  );
}
