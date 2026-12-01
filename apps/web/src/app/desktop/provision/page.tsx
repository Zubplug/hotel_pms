'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLodgeCoreProvider as useLodgeCore } from '@/lib/desktop/DataProviderContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export default function ProvisionTerminalPage() {
  const router = useRouter();
  const { provider } = useLodgeCore();
  
  const [enrollmentKey, setEnrollmentKey] = useState('');
  const [outletId, setOutletId] = useState('');
  const [terminalName, setTerminalName] = useState('MAIN-POS-01');
  const [isProvisioning, setIsProvisioning] = useState(false);

  async function handleProvision(e: React.FormEvent) {
    e.preventDefault();
    setIsProvisioning(true);
    try {
      const res = await provider.system?.activateTerminal?.({
        enrollmentKey, outletId, terminalName
      });
      
      if (res && res.success === false) {
        throw new Error(res.error || 'Provisioning failed');
      }

      // Preserve the terminal's requested property while the first complete
      // synchronization is running. PropertyProvider validates this against
      // the local authorized property projection before Front Desk opens.
      // Redirect to the new Setup Sync screen to hydrate the database
      router.push('/desktop/setup-sync');
    } catch (err: any) {
      console.error('Provisioning failed:', err);
      alert(`Provisioning failed: ${err.message || 'Check logs'}`);
    } finally {
      setIsProvisioning(false);
    }
  }

  return (
    <div className="flex h-screen items-center justify-center bg-slate-100 p-8">
      <div className="w-full max-w-md bg-white rounded-xl shadow-lg p-6">
        <h1 className="text-2xl font-bold mb-2 text-center">Activate LodgeCore Terminal</h1>
        <p className="mb-6 text-center text-sm text-slate-500">Use the enrollment key issued for this property. The key does not replace the property subscription.</p>
        <form onSubmit={handleProvision} className="flex flex-col gap-4">
          <div>
            <label className="text-sm font-semibold text-slate-700">Property enrollment key</label>
            <Input value={enrollmentKey} onChange={e => setEnrollmentKey(e.target.value)} placeholder="LC-PROP-..." required />
          </div>
          <div>
            <label className="text-sm font-semibold text-slate-700">Outlet ID</label>
            <Input value={outletId} onChange={e => setOutletId(e.target.value)} required />
          </div>
          <div>
            <label className="text-sm font-semibold text-slate-700">Terminal Name</label>
            <Input value={terminalName} onChange={e => setTerminalName(e.target.value)} required />
          </div>
          <p className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs leading-relaxed text-blue-800">
            The terminal type is assigned automatically from the selected outlet so the terminal cannot be configured for the wrong POS type.
          </p>
          <Button type="submit" disabled={isProvisioning} className="mt-4">
            {isProvisioning ? 'Activating...' : 'Activate Terminal'}
          </Button>
        </form>
      </div>
    </div>
  );
}
