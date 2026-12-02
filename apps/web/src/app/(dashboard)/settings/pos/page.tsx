'use client';

import React, { useState, useEffect } from 'react';
import { Store, Plus, Loader2, CheckCircle2, XCircle, HandCoins, Calculator, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useSession } from 'next-auth/react';
import { toast } from 'sonner';
import { useProperty } from '@/components/PropertyProvider';

export default function PosSettingsPage() {
  const { status } = useSession();
  const { propertyId } = useProperty();

  const [outlets, setOutlets] = useState<any[]>([]);
  const [property, setProperty] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  
  const [showForm, setShowForm] = useState(false);
  const [newOutletName, setNewOutletName] = useState('');
  const [newOutletPosType, setNewOutletPosType] = useState('RESTAURANT_POS');
  const [newOutletPurpose, setNewOutletPurpose] = useState<'TERMINAL' | 'OPERATIONS'>('TERMINAL');
  const [newOutletType, setNewOutletType] = useState('RESTAURANT');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fetchData = async () => {
    if (!propertyId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const [outletsRes, propertyRes] = await Promise.all([
        fetch(`/api/v1/pos/outlets?propertyId=${propertyId}`),
        fetch(`/api/v1/properties/${propertyId}`)
      ]);
      
      const outletsJson = await outletsRes.json();
      const propertyJson = await propertyRes.json();
      
      if (outletsJson.data) setOutlets(outletsJson.data);
      if (propertyJson.data) setProperty(propertyJson.data);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (status === 'loading') return;
    if (!propertyId) {
      setIsLoading(false);
      return;
    }
    fetchData();
  }, [propertyId, status]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOutletName.trim()) return;
    
    setIsSubmitting(true);
    setError('');
    
    try {
      const res = await fetch('/api/v1/pos/outlets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId,
          name: newOutletName,
          type: newOutletType,
          posType: newOutletPurpose === 'TERMINAL' ? newOutletPosType : 'BACK_OFFICE',
          desktopTerminalEnabled: newOutletPurpose === 'TERMINAL',
        })
      });
      
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create outlet');
      
      setOutlets(prev => [...prev, json.data].sort((a, b) => a.name.localeCompare(b.name)));
      setShowForm(false);
      setNewOutletName('');
      setNewOutletPosType('RESTAURANT_POS');
      setNewOutletPurpose('TERMINAL');
      setNewOutletType('RESTAURANT');
      toast.success('Outlet created successfully');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateBankingModel = async (newModel: string) => {
    if (!propertyId || !property) return;
    
    const currentSettings = property.settings || {};
    const updatedSettings = {
      ...currentSettings,
      pos: {
        ...(currentSettings.pos || {}),
        bankingModel: newModel
      }
    };

    try {
      const res = await fetch(`/api/v1/properties/${propertyId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: updatedSettings })
      });
      
      if (!res.ok) throw new Error('Failed to update property settings');
      
      setProperty({ ...property, settings: updatedSettings });
      toast.success('Banking model updated successfully');
    } catch (err: any) {
      toast.error(err.message || 'An error occurred');
    }
  };

  const handleUpdateOutletBankingModel = async (outletId: string, newModel: string) => {
    const previous = outlets;
    setOutlets(items => items.map(item => item.id === outletId ? { ...item, bankingModel: newModel || null } : item));
    try {
      const res = await fetch('/api/v1/pos/outlets', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outletId, bankingModel: newModel || null }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update outlet banking model');
      setOutlets(items => items.map(item => item.id === outletId ? json.data : item));
      toast.success('Outlet banking model updated');
    } catch (err: any) {
      setOutlets(previous);
      toast.error(err.message || 'Failed to update outlet banking model');
    }
  };

  const handleUpdateOutletPolicy = async (outletId: string, policy: { taxMode?: string; serviceChargeRate?: number; roomServiceFee?: number }) => {
    const previous = outlets;
    setOutlets(items => items.map(item => item.id === outletId ? { ...item, ...policy } : item));
    try {
      const res = await fetch('/api/v1/pos/outlets', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outletId, ...policy }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update outlet tax policy');
      setOutlets(items => items.map(item => item.id === outletId ? json.data : item));
      toast.success('Outlet tax policy updated');
    } catch (err: any) {
      setOutlets(previous);
      toast.error(err.message || 'Failed to update outlet tax policy');
    }
  };

  const currentBankingModel = property?.settings?.pos?.bankingModel || 'CENTRAL_CASHIER';
  const isCustomerFacingOutlet = (outlet: any) =>
    Boolean(outlet.desktopTerminalEnabled) && String(outlet.posType || '').toUpperCase() !== 'BACK_OFFICE';
  const customerFacingOutlets = outlets.filter(isCustomerFacingOutlet);
  const operationalOutlets = outlets.filter((outlet) => !isCustomerFacingOutlet(outlet));

  return (
    <div className="p-8 max-w-5xl mx-auto space-y-8">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Point of Sale Settings</h1>
          <p className="text-muted-foreground mt-2">
            Manage POS configurations, banking models, and physical outlets.
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="space-y-8">
          {/* Banking Model Configuration */}
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="bg-slate-50 border-b border-slate-100 pb-4">
              <div className="flex items-start justify-between">
                <div>
                  <CardTitle className="text-lg flex items-center gap-2 text-slate-800">
                    <HandCoins className="w-5 h-5 text-indigo-500" /> Financial Banking Model
                  </CardTitle>
                  <CardDescription className="mt-1 text-slate-500">
                    Determine how cash accountability and shift reconciliation work across your F&B outlets.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="flex items-start gap-8">
                <div className="flex-1 space-y-4">
                  <div className={`p-4 rounded-xl border-2 transition-all ${currentBankingModel === 'SERVER_BANKING' ? 'border-indigo-500 bg-indigo-50/30' : 'border-slate-100 bg-white'}`}>
                    <h3 className="font-semibold text-slate-900">Server Banking (Waiters are Cashiers)</h3>
                    <p className="text-sm text-slate-500 mt-1">Waiters carry their own float. They are fully accountable for their cash sales and must drop physical cash to a manager at the end of their shift.</p>
                  </div>
                  <div className={`p-4 rounded-xl border-2 transition-all ${currentBankingModel === 'CENTRAL_CASHIER' ? 'border-indigo-500 bg-indigo-50/30' : 'border-slate-100 bg-white'}`}>
                    <h3 className="font-semibold text-slate-900">Central Cashier (Shared Outlet Bank)</h3>
                    <p className="text-sm text-slate-500 mt-1">One shared cashier bank operates per outlet and business date. POS terminals attach to the same outlet bank.</p>
                  </div>
                  <div className={`p-4 rounded-xl border-2 transition-all ${currentBankingModel === 'STATION_BANKING' ? 'border-indigo-500 bg-indigo-50/30' : 'border-slate-100 bg-white'}`}>
                    <h3 className="font-semibold text-slate-900">Station Banking (Per Terminal)</h3>
                    <p className="text-sm text-slate-500 mt-1">Each registered terminal opens its own outlet bank. This is recommended for fully offline POS operations.</p>
                  </div>
                </div>
                <div className="w-64 pt-2 shrink-0">
                    <label className="text-sm font-semibold text-slate-700 mb-2 block">Property fallback</label>
                  <Select value={currentBankingModel} onValueChange={handleUpdateBankingModel}>
                    <SelectTrigger className="h-12 bg-white">
                      <SelectValue placeholder="Select model" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="SERVER_BANKING">Server Banking</SelectItem>
                      <SelectItem value="CENTRAL_CASHIER">Central Cashier</SelectItem>
                      <SelectItem value="STATION_BANKING">Station Banking</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Outlets Configuration */}
          <div>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-bold text-slate-800">Physical Outlets</h2>
              <Button onClick={() => setShowForm(!showForm)} variant="outline" size="sm" className="gap-2">
                {showForm ? 'Cancel' : <><Plus className="w-4 h-4" /> Add Outlet</>}
              </Button>
            </div>

            {error && (
              <div className="p-4 bg-red-50 text-red-600 rounded-lg border border-red-100 mb-4">
                {error}
              </div>
            )}

            {showForm && (
              <Card className="border-indigo-100 bg-indigo-50/50 mb-6">
                <CardHeader>
                  <CardTitle className="text-lg">Create New Outlet</CardTitle>
                  <CardDescription>e.g., Main Restaurant, Pool Bar, Rooftop Lounge</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleCreate} className="flex flex-wrap gap-4 items-end">
                    <div className="min-w-[240px] flex-1 space-y-2">
                      <label className="text-sm font-medium">Outlet Name</label>
                      <input
                        type="text"
                        value={newOutletName}
                        onChange={(e) => setNewOutletName(e.target.value)}
                        className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                        placeholder="Enter outlet name..."
                        autoFocus
                      />
                    </div>
                    <div className="w-52 space-y-2">
                      <label className="text-sm font-medium">Outlet purpose</label>
                      <Select value={newOutletPurpose} onValueChange={(value) => setNewOutletPurpose((value || 'TERMINAL') as 'TERMINAL' | 'OPERATIONS')}>
                        <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="TERMINAL">Desktop terminal</SelectItem>
                          <SelectItem value="OPERATIONS">Operations only</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="w-48 space-y-2">
                      <label className="text-sm font-medium">Operational type</label>
                      <Select value={newOutletType} onValueChange={(value) => {
                        const next = value || 'RESTAURANT';
                        setNewOutletType(next);
                        if (next === 'FRONT_DESK') setNewOutletPosType('FRONT_DESK');
                        else if (next === 'BAR') setNewOutletPosType('BAR_POS');
                        else if (next === 'RECREATION') setNewOutletPosType('POOL_POS');
                        else if (newOutletPosType === 'FRONT_DESK' || newOutletPosType === 'BAR_POS' || newOutletPosType === 'POOL_POS') setNewOutletPosType('RESTAURANT_POS');
                      }}>
                        <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="RESTAURANT">Restaurant</SelectItem>
                          <SelectItem value="BAR">Bar</SelectItem>
                          <SelectItem value="FRONT_DESK">Front Desk</SelectItem>
                          <SelectItem value="HOUSEKEEPING">Housekeeping</SelectItem>
                          <SelectItem value="RECREATION">Recreation</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {newOutletPurpose === 'TERMINAL' && <div className="w-56 space-y-2">
                      <label className="text-sm font-medium">Terminal family</label>
                      <Select value={newOutletPosType} onValueChange={(value) => setNewOutletPosType(value || 'RESTAURANT_POS')}>
                        <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="RESTAURANT_POS">Restaurant POS</SelectItem>
                          <SelectItem value="BAR_POS">Bar POS</SelectItem>
                          <SelectItem value="POOL_POS">Pool POS</SelectItem>
                          <SelectItem value="CLUB_POS">Club POS</SelectItem>
                          <SelectItem value="FRONT_DESK">Front Desk</SelectItem>
                          <SelectItem value="KITCHEN_DISPLAY">Kitchen Display</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>}
                    <Button type="submit" disabled={isSubmitting || !newOutletName.trim()} className="bg-indigo-600 hover:bg-indigo-700 text-white">
                      {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save Outlet'}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            )}

            {outlets.length === 0 ? (
              <div className="py-12 text-center border rounded-xl bg-slate-50 border-dashed">
                <Store className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h3 className="text-lg font-medium text-slate-900">No outlets found</h3>
                <p className="text-slate-500 mt-1">Create your first POS outlet to get started.</p>
              </div>
            ) : (
              <>
              <div className="mb-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-indigo-950"><Calculator className="h-4 w-4 text-indigo-600" /> Customer-facing outlets</div>
                  <p className="mt-1 text-xs text-indigo-800/70">POS terminals that sell products, collect payment, or accept room-service orders.</p>
                  <p className="mt-3 text-2xl font-bold text-indigo-950">{customerFacingOutlets.length}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Wrench className="h-4 w-4 text-slate-600" /> Operational outlets</div>
                  <p className="mt-1 text-xs text-slate-600">Back-office locations for stock, housekeeping, laundry, and kitchen operations.</p>
                  <p className="mt-3 text-2xl font-bold text-slate-800">{operationalOutlets.length}</p>
                </div>
              </div>
              <div className="space-y-6">
                {[{ title: 'Customer-facing outlets', description: 'Configure pricing, tax, service charge, banking, and optional room-service fees.', items: customerFacingOutlets, customer: true }, { title: 'Operational outlets', description: 'These outlets do not sell to guests and do not calculate POS tax, service charge, or room-service fees.', items: operationalOutlets, customer: false }].map((section) => section.items.length > 0 && <section key={section.title}>
                  <div className="mb-3 flex items-center gap-2">
                    {section.customer ? <Calculator className="h-4 w-4 text-indigo-600" /> : <Wrench className="h-4 w-4 text-slate-500" />}
                    <div><h3 className="font-semibold text-slate-900">{section.title}</h3><p className="text-xs text-slate-500">{section.description}</p></div>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {section.items.map((outlet) => (
                  <Card key={outlet.id} className={`${section.customer ? 'hover:border-indigo-500/30' : 'border-slate-200 bg-slate-50/60'} transition-colors shadow-sm`}>
                    <CardContent className="p-6">
                      <div className="flex justify-between items-start">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center shrink-0">
                            <Store className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="font-semibold text-slate-900">{outlet.name}</h3>
                            <p className="text-xs text-slate-500 mt-1">{String(outlet.posType || 'RESTAURANT_POS').replace('_', ' ')}</p>
                            <p className="text-[10px] text-slate-400 font-mono" title="Outlet ID">{outlet.id.split('-')[0]}...</p>
                          </div>
                        </div>
                        {outlet.isActive ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                        ) : (
                          <XCircle className="w-5 h-5 text-rose-500" />
                        )}
                      </div>
                      <div className="mt-5 pt-4 border-t border-slate-100">
                        {section.customer ? <>
                        <label className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2 block">
                          Outlet banking model
                        </label>
                        <Select
                          value={outlet.bankingModel || '__PROPERTY_FALLBACK__'}
                          onValueChange={(value) => handleUpdateOutletBankingModel(outlet.id, value === '__PROPERTY_FALLBACK__' ? '' : value)}
                        >
                          <SelectTrigger className="bg-white">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__PROPERTY_FALLBACK__">Use property fallback ({currentBankingModel.replace('_', ' ')})</SelectItem>
                            <SelectItem value="SERVER_BANKING">Server Banking</SelectItem>
                            <SelectItem value="CENTRAL_CASHIER">Central Cashier</SelectItem>
                            <SelectItem value="STATION_BANKING">Station Banking</SelectItem>
                          </SelectContent>
                        </Select>
                        <p className="text-[11px] text-slate-400 mt-2">
                          This applies to every terminal registered to this outlet.
                        </p>
                        </> : null}
                        {section.customer ? <div className="mt-4 grid grid-cols-2 gap-3">
                          <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Price tax mode
                            <Select value={outlet.taxMode || 'INCLUSIVE'} onValueChange={(value) => handleUpdateOutletPolicy(outlet.id, { taxMode: value })}>
                              <SelectTrigger className="mt-2 bg-white normal-case tracking-normal"><SelectValue /></SelectTrigger>
                              <SelectContent><SelectItem value="INCLUSIVE">Tax included</SelectItem><SelectItem value="EXCLUSIVE">Tax added</SelectItem></SelectContent>
                            </Select>
                          </label>
                          <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Service charge %
                            <input type="number" min="0" max="100" step="0.01" defaultValue={Number(outlet.serviceChargeRate || 0)} onBlur={(event) => handleUpdateOutletPolicy(outlet.id, { serviceChargeRate: Number(event.target.value || 0) })} className="mt-2 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm font-normal tracking-normal text-slate-700" />
                          </label>
                          <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Optional room-service delivery / convenience fee
                            <input type="number" min="0" step="0.01" defaultValue={Number(outlet.roomServiceFee || 0)} onBlur={(event) => handleUpdateOutletPolicy(outlet.id, { roomServiceFee: Number(event.target.value || 0) })} className="mt-2 h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-normal tracking-normal text-slate-700" />
                            <span className="mt-1 block text-[11px] font-normal normal-case tracking-normal text-slate-400">Optional. Applied once only when this outlet accepts a room-service order, and kept separate from F&amp;B service charge.</span>
                          </label>
                        </div> : <div className="mt-4 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-600"><span className="font-semibold text-slate-800">Operational outlet</span><br />Tax, service charge, room-service fee, and guest POS pricing are not applicable. Use this outlet for internal stock or department operations.</div>}
                        <p className="mt-2 text-[11px] text-slate-400">{section.customer ? 'These settings apply to new POS, room-service, pool, and offline-sync calculations.' : 'Operational outlets are excluded from customer-facing POS calculations.'}</p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
                  </div>
                </section>)}
              </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
