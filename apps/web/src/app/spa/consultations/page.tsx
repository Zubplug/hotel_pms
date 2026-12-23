'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

type Room = {
  id: string;
  status: string;
  channel: string;
  scheduledStart: string;
  scheduledEnd: string;
  consultant: { id: string; displayName: string } | null;
  appointment: { id: string; appointmentNumber: string; customerName: string; customerPhone: string | null } | null;
};

export default function SpaConsultationsPage() {
  const { provider } = useLodgeCoreProvider();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await provider.spa.mutateSetup('consultations', 'GET');
      const json = res.data || {};
      if (res.error) throw new Error(res.error);
      setRooms(json.rooms || []);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to load consultations');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Virtual Consultations</h1>
        <button onClick={load} className="px-3 py-1.5 rounded border text-sm">Refresh</button>
      </div>
      {loading ? (
        <div>Loading...</div>
      ) : rooms.length === 0 ? (
        <div className="text-muted-foreground">No consultations yet.</div>
      ) : (
        <div className="grid gap-3">
          {rooms.map((r) => (
            <Link key={r.id} href={`/spa/consultations/${r.id}/room`} className="border rounded-lg p-4 hover:bg-muted/40">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">{r.appointment?.customerName || 'Customer'}</div>
                  <div className="text-sm text-muted-foreground">
                    {r.consultant?.displayName || 'Consultant'} · {r.channel} · {new Date(r.scheduledStart).toLocaleString()}
                  </div>
                </div>
                <span className="text-xs px-2 py-1 rounded bg-muted">{r.status}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}