'use client';

import { useEffect, useState } from 'react';
import { X, ArrowRight, FileText, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

interface CheckSplitModalProps {
  isOpen: boolean;
  onClose: () => void;
  orderId: string;
  items: any[];
  checks?: any[];
  onSplitComplete: () => void;
  userId: string;
}

export function CheckSplitModal({ isOpen, onClose, orderId, items, checks = [], onSplitComplete, userId }: CheckSplitModalProps) {
  const { provider } = useLodgeCoreProvider();
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [showMergeConfirmation, setShowMergeConfirmation] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setSelectedItemIds(new Set());
      setErrorMessage('');
      setShowMergeConfirmation(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const availableItems = items.filter(item => !String(item.voidReason ?? item.VoidReason ?? '').trim());
  const checkById = new Map(checks.map((check: any) => [check.id ?? check.Id, check]));
  const getItemId = (item: any) => item.id ?? item.Id;
  const isLocked = (item: any) => {
    const checkId = item.checkId ?? item.CheckId;
    const check = checkId ? checkById.get(checkId) : null;
    return String(check?.status ?? check?.Status ?? '').toUpperCase() === 'PAID';
  };

  const toggleItem = (itemId: string) => {
    const selectedItem = availableItems.find(item => getItemId(item) === itemId);
    if (!selectedItem || isLocked(selectedItem)) return;
    setErrorMessage('');
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  const handleSplit = async () => {
    if (selectedItemIds.size === 0) {
      setErrorMessage('Select at least one unpaid item to create a separate bill.');
      return;
    }
    setIsProcessing(true);
    setErrorMessage('');
    try {
      const result = await provider.pos.splitCheck(orderId, Array.from(selectedItemIds), userId);
      if (result?.error) throw new Error(result.error);
      onSplitComplete();
      onClose();
    } catch (e) {
      console.error("Failed to split check", e);
      setErrorMessage(e instanceof Error ? e.message : 'The bill could not be split. Refresh and try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleMerge = async () => {
    setIsProcessing(true);
    setErrorMessage('');
    try {
      const result = await provider.pos.undoSplitCheck(orderId, userId);
      if (result?.error) throw new Error(result.error);
      onSplitComplete();
      onClose();
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'The bills could not be recombined. Refresh and try again.');
    } finally {
      setIsProcessing(false);
      setShowMergeConfirmation(false);
    }
  };

  const selectedTotal = availableItems
    .filter(i => selectedItemIds.has(getItemId(i)))
    .reduce((sum, i) => sum + Number(i.total ?? i.Total ?? ((i.price ?? i.unitPrice ?? i.UnitPrice ?? 0) * (i.quantity ?? i.Quantity ?? 0))), 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-white/95 backdrop-blur-xl rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between p-4 border-b border-slate-100 bg-slate-50">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-indigo-600" />
            <div>
              <h3 className="font-bold text-slate-800 text-lg">Split bill</h3>
              <p className="text-xs text-slate-500">Move unpaid items to a separate check for independent settlement.</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:bg-slate-200 rounded-full transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-hidden flex">
          {/* Main Check */}
          <div className="flex-1 border-r border-slate-100 flex flex-col">
            <div className="p-3 bg-slate-50 font-semibold text-slate-600 text-sm border-b border-slate-100 text-center">
              Original Order
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-white">
              {availableItems.map(item => {
                const itemId = getItemId(item);
                const itemPrice = Number(item.price ?? item.unitPrice ?? item.UnitPrice ?? 0);
                const itemQuantity = Number(item.quantity ?? item.Quantity ?? 0);
                const locked = isLocked(item);
                const itemCheck = checkById.get(item.checkId ?? item.CheckId);
                return (
                <div 
                  key={itemId}
                  onClick={() => toggleItem(itemId)}
                  className={
                    'p-3 rounded-lg border transition-all flex justify-between items-center ' +
                    (locked ? 'cursor-not-allowed border-slate-200 bg-slate-100 opacity-60' : 'cursor-pointer ') +
                    (selectedItemIds.has(itemId)
                      ? 'border-indigo-200 bg-indigo-50/50 opacity-50' 
                      : 'border-slate-200 hover:border-slate-300')
                  }
                >
                  <div>
                    <span className="font-medium">{item.name ?? item.productName ?? item.ProductName}</span>
                    <div className="text-xs text-slate-500">Qty: {itemQuantity} · {locked ? 'Paid check' : (itemCheck ? `Check ${String(itemCheck.checkNumber ?? itemCheck.CheckNumber ?? '').split('-').pop()}` : 'Unassigned')}</div>
                  </div>
                  <span className="font-semibold">{formatCurrency(Number(item.total ?? item.Total ?? (itemPrice * itemQuantity)))}</span>
                </div>
                );
              })}
            </div>
          </div>

          {/* New Check */}
          <div className="flex-1 flex flex-col bg-slate-50/50">
            <div className="p-3 bg-indigo-50 text-indigo-800 font-semibold text-sm border-b border-indigo-100 text-center flex items-center justify-center gap-2">
              <ArrowRight className="w-4 h-4" />
              New Check B
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {availableItems.filter(i => selectedItemIds.has(getItemId(i))).map(item => (
                <div key={getItemId(item)} className="p-3 rounded-lg border border-indigo-200 bg-white flex justify-between items-center shadow-sm">
                  <div>
                    <span className="font-medium text-indigo-900">{item.name ?? item.productName ?? item.ProductName}</span>
                    <div className="text-xs text-indigo-500">Qty: {item.quantity ?? item.Quantity}</div>
                  </div>
                  <span className="font-semibold text-indigo-700">{formatCurrency(Number(item.total ?? item.Total ?? ((item.price ?? item.unitPrice ?? item.UnitPrice ?? 0) * (item.quantity ?? item.Quantity ?? 0))))}</span>
                </div>
              ))}
              {selectedItemIds.size === 0 && (
                <div className="h-full flex items-center justify-center text-slate-400 text-sm p-8 text-center">
                  Select items from the original order to move them to a new check.
                </div>
              )}
            </div>
            
            {/* Total Footer */}
            <div className="p-4 border-t border-slate-200 bg-white">
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Paid checks are locked. Splitting changes only bill ownership; it does not post a payment.</span>
              </div>
              {errorMessage && (
                <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold leading-5 text-rose-700" role="alert">
                  {errorMessage}
                </div>
              )}
              <div className="flex justify-between items-center mb-4">
                <span className="text-slate-500 font-medium">New Check Total</span>
                <span className="font-bold text-xl text-indigo-700">{formatCurrency(selectedTotal)}</span>
              </div>
              <Button 
                onClick={handleSplit}
                disabled={selectedItemIds.size === 0 || isProcessing}
                className="w-full bg-indigo-600 hover:bg-indigo-700 h-12 text-base font-bold"
              >
                {isProcessing ? 'Creating check…' : <><CheckCircle2 className="mr-2 h-4 w-4" />Create separate check</>}
              </Button>
              {checks.some((check: any) => String(check.status ?? check.Status).toUpperCase() === 'OPEN') && (
                <div className="mt-3">
                  {!showMergeConfirmation ? (
                    <button
                      type="button"
                      onClick={() => setShowMergeConfirmation(true)}
                      disabled={isProcessing}
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 hover:border-indigo-200 hover:bg-indigo-50 disabled:opacity-50"
                    >
                      Recombine open bills
                    </button>
                  ) : (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                      <p className="font-bold">Return this order to one bill?</p>
                      <p className="mt-1">Only open, unpaid checks will be merged. Paid or pending-payment checks remain locked for audit protection.</p>
                      <div className="mt-3 flex gap-2">
                        <button type="button" onClick={() => setShowMergeConfirmation(false)} className="flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 font-bold">Keep split</button>
                        <button type="button" onClick={handleMerge} disabled={isProcessing} className="flex-1 rounded-lg bg-amber-600 px-3 py-2 font-bold text-white disabled:opacity-50">{isProcessing ? 'Merging…' : 'Merge bills'}</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
