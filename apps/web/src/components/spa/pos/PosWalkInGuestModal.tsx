'use client';

import React, { useState } from 'react';
import { Cake, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

export function PosWalkInGuestModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (guest: { id: string; name: string; phone: string; dateOfBirth?: string | null }) => void;
}) {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim()) {
      toast.error('First name is required');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        firstName: firstName.trim(),
        lastName: lastName.trim() || 'Guest',
        phone: phone.trim() || null,
        email: email.trim() || null,
        dateOfBirth: dateOfBirth || null,
        notes: notes.trim() || null,
      };
      const res = isDesktopMode
        ? await provider.spa.registerCustomer(payload)
        : await provider.spa.mutateSetup('guests', 'POST', payload);
      if (res.error) throw new Error(res.error);
      const json = res.data || {};
      const g = json.customer || json.guest || json;
      const fullName = `${g.firstName || firstName} ${g.lastName || lastName || ''}`.trim();
      toast.success(isDesktopMode ? `Saved ${fullName} offline` : `Registered ${fullName}`);
      onCreated({
        id: g.id,
        name: fullName,
        phone: g.phone || phone.trim(),
        dateOfBirth: g.dateOfBirth || dateOfBirth || null,
      });
      setFirstName('');
      setLastName('');
      setPhone('');
      setEmail('');
      setDateOfBirth('');
      setNotes('');
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Unable to register customer');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0c1726] p-5 shadow-2xl space-y-4 text-xs"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <h3 className="flex items-center gap-2 text-base font-bold text-white">
            <UserPlus className="h-4 w-4 text-teal-400" />
            Register Walk-In Customer
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">First Name *</label>
            <input
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="e.g. Chidinma"
              className="w-full rounded-xl border border-white/10 bg-[#060d17] px-3 py-2 text-white focus:border-teal-400/50 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">Last Name</label>
            <input
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="e.g. Obi"
              className="w-full rounded-xl border border-white/10 bg-[#060d17] px-3 py-2 text-white focus:border-teal-400/50 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">Phone</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0803 000 0000"
              className="w-full rounded-xl border border-white/10 bg-[#060d17] px-3 py-2 text-white focus:border-teal-400/50 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="guest@example.com"
              className="w-full rounded-xl border border-white/10 bg-[#060d17] px-3 py-2 text-white focus:border-teal-400/50 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Cake className="h-3.5 w-3.5 text-[#e5c176]" />
              Date of Birth
            </span>
            <span className="text-[10px] text-slate-500">For birthday emails &amp; SMS</span>
          </label>
          <input
            type="date"
            value={dateOfBirth}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setDateOfBirth(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-[#060d17] px-3 py-2 text-white focus:border-teal-400/50 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-slate-400">Preferences / Allergies Note</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Allergies, preferred therapist, pressure level…"
            className="w-full rounded-xl border border-white/10 bg-[#060d17] px-3 py-2 text-white focus:border-teal-400/50 focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/10 px-4 py-2 text-slate-300 hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-teal-500 px-4 py-2 font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Register & Select'}
          </button>
        </div>
      </form>
    </div>
  );
}
