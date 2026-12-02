'use client';

import { useState, useEffect } from 'react';
import { useProperty } from '@/components/PropertyProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AmountInput } from '@/components/ui/amount-input';
import { ArrowLeft, CheckCircle2, Pencil, Plus, Shirt, X, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { formatCurrency } from '@/lib/utils';
import { useSession } from 'next-auth/react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { goBack } from '@/lib/frontdesk-navigation';
import {
  FrontDeskHeroHeader,
  FrontDeskPanel,
} from '@/components/frontdesk/frontdesk-ui';
import { FRONTDESK_INPUT_CLASS } from '@/components/frontdesk/frontdesk-modal-shell';

export function LaundryCatalogClient({ managementMode = false }: { managementMode?: boolean }) {
  const { propertyId } = useProperty();
  const { provider } = useLodgeCoreProvider();
  const router = useRouter();
  const { data: session } = useSession();
  const [items, setItems] = useState<any[]>([]);
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [editingItem, setEditingItem] = useState<any | null>(null);

  const role = (session?.user as any)?.role || 'STAFF';
  const isSuperAdmin = (session?.user as any)?.isSuperAdmin;
  const canManageCatalog = managementMode || isSuperAdmin || ['CEO', 'MANAGER', 'GENERAL_MANAGER', 'DIRECTOR', 'SUPER_ADMIN'].includes(role);

  const fetchItems = async () => {
    if (!propertyId) return;
    const res = await provider.laundry.getItems(propertyId);
    setItems(res.data || []);
  };

  useEffect(() => {
    fetchItems();
  }, [propertyId]);

  const handleAddItem = async (e: any) => {
    e.preventDefault();
    if (!newItemName || !newItemPrice) return;

    const payload = { propertyId, name: newItemName, basePrice: parseFloat(newItemPrice) };
    const response = editingItem
      ? await provider.laundry.updateItem?.(editingItem.id, payload)
      : await provider.laundry.createItem?.(payload);
    if (!response || response.error) throw new Error(response?.error || 'Unable to save catalog item');
    setNewItemName('');
    setNewItemPrice('');
    setEditingItem(null);
    fetchItems();
  };

  const startEditing = (item: any) => {
    setEditingItem(item);
    setNewItemName(item.name);
    setNewItemPrice(String(item.basePrice));
  };

  if (!propertyId) return <div className="min-h-screen bg-[#060b16] p-8 text-center text-slate-400">Select property</div>;

  return (
    <div className="min-h-screen bg-[#060b16] text-slate-100 pb-20">
      <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6 lg:px-8 space-y-6">
        <FrontDeskHeroHeader
          eyebrow="Guest Services · Pricing"
          title="Laundry Catalog"
          description="Configure laundry garment types and standard per-item tariffs."
          pulseTone="cyan"
          statusBadge={`${items.length} catalog item${items.length === 1 ? '' : 's'}`}
          actions={
            <button
              type="button"
              onClick={() => goBack(router, managementMode ? '/management/laundry' : '/laundry')}
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] hover:text-white transition-colors"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Dashboard
            </button>
          }
        />

        {canManageCatalog && (
          <FrontDeskPanel
            eyebrow={editingItem ? 'Edit Garment' : 'Add Garment'}
            title={editingItem ? 'Update Catalog Item' : 'New Catalog Item'}
            icon={<Shirt className="w-4 h-4" />}
            tone="cyan"
          >
            <form onSubmit={handleAddItem} className="flex flex-col sm:flex-row gap-4 sm:items-end">
              <div className="flex-1 space-y-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300">Item Name</label>
                <Input required value={newItemName} onChange={e => setNewItemName(e.target.value)} placeholder="e.g. Silk Shirt" className={FRONTDESK_INPUT_CLASS} />
              </div>
              <div className="sm:w-40 space-y-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300">Base Price</label>
                <AmountInput required min="0" value={newItemPrice} onValueChange={setNewItemPrice} placeholder="0.00" className={`${FRONTDESK_INPUT_CLASS} tabular-nums`} />
              </div>
              <div className="flex items-center gap-2">
                <Button type="submit" className="h-11 px-5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold">
                  {editingItem ? <Pencil className="w-4 h-4 mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
                  {editingItem ? 'Save changes' : 'Add item'}
                </Button>
                {editingItem && (
                  <Button type="button" variant="outline" className="h-11 rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]" onClick={() => { setEditingItem(null); setNewItemName(''); setNewItemPrice(''); }}>
                    <X className="w-4 h-4 mr-1" /> Cancel
                  </Button>
                )}
              </div>
            </form>
          </FrontDeskPanel>
        )}

        <FrontDeskPanel
          eyebrow="Tariff Sheet"
          title="Garment Pricing"
          icon={<Shirt className="w-4 h-4" />}
          tone="indigo"
          bodyClassName="p-0"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#060b16] border-b border-white/[0.08] text-slate-400 uppercase text-[11px] font-semibold tracking-wider">
                <tr>
                  <th className="px-6 py-3.5">Item Name</th>
                  <th className="px-6 py-3.5">Base Price</th>
                  <th className="px-6 py-3.5">Status</th>
                  {canManageCatalog && <th className="px-6 py-3.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {items.length === 0 ? (
                  <tr><td colSpan={canManageCatalog ? 4 : 3} className="text-center p-12 text-slate-400">No items in catalog.</td></tr>
                ) : items.map(item => (
                  <tr key={item.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-6 py-4 font-bold text-white">{item.name}</td>
                    <td className="px-6 py-4 font-semibold text-cyan-200 tabular-nums">{formatCurrency(Number(item.basePrice), item.currency)}</td>
                    <td className="px-6 py-4">
                      {item.isActive ? (
                        <span className="border border-emerald-400/30 bg-emerald-500/15 text-emerald-200 font-semibold text-xs inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full w-fit"><CheckCircle2 className="w-3 h-3"/> Active</span>
                      ) : (
                        <span className="border border-rose-400/30 bg-rose-500/15 text-rose-200 font-semibold text-xs inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full w-fit"><XCircle className="w-3 h-3"/> Inactive</span>
                      )}
                    </td>
                    {canManageCatalog && (
                      <td className="px-6 py-4 text-right">
                        <Button type="button" variant="outline" size="sm" className="rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]" onClick={() => startEditing(item)}>
                          <Pencil className="mr-1.5 h-3.5 w-3.5" />Edit
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </FrontDeskPanel>
      </div>
    </div>
  );
}
