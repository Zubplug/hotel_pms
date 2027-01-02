'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { Ban, Building2, CheckCircle2, Clock3, MailPlus, Pencil, Percent, X } from 'lucide-react';
import {
  activateOrganizationTrial,
  addOrganizationProperty,
  inviteOrganizationPortalUser,
  saveOrganizationDiscount,
  suspendOrganizationProperty,
  unsuspendOrganizationProperty,
  updateOrganization,
  updateOrganizationPortalUser,
  updateOrganizationProperty,
} from '../actions';

type Property = {
  id: string;
  name: string;
  city: string;
  country: string;
  isActive: boolean;
  suspendedAt?: string | null;
  suspensionReason?: string | null;
};
type Price = { amount: number; currency: string; interval: string };
type Target = { id: string; name: string; code: string; prices: Price[] };

const money = (amount: number, currency: string) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: 0 }).format(amount / 100);

function DiscountSubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={disabled || pending} className="rounded-xl bg-cyan-300 px-4 py-2.5 text-xs font-bold text-[#06202a] hover:bg-cyan-200 disabled:cursor-wait disabled:opacity-60">{pending ? 'Saving…' : 'Save discount'}</button>;
}

export default function OrganizationDetailActions({
  organization,
  plans,
  addOns,
  properties,
  portalUsers,
  trialEligible,
}: {
  organization: { id: string; name: string; slug: string; defaultCurrency: string; defaultTimezone: string };
  plans: Target[];
  addOns: Target[];
  properties: Property[];
  portalUsers: { id: string; email: string; firstName: string | null; lastName: string | null; emailVerifiedAt: string | null }[];
  trialEligible: boolean;
}) {
  const [modal, setModal] = useState<'discount' | 'organization' | 'property' | 'add-property' | 'invite' | 'portal-user' | 'trial' | 'suspend' | 'unsuspend' | null>(null);
  const [selectedPropertyId, setSelectedPropertyId] = useState(properties[0]?.id ?? '');
  const [targetType, setTargetType] = useState<'PLAN' | 'ADDON'>('PLAN');
  const [selectedTargetId, setSelectedTargetId] = useState(plans[0]?.id ?? '');
  const [discountPercentage, setDiscountPercentage] = useState('');
  const targets = targetType === 'PLAN' ? plans : addOns;
  const selectedTarget = targets.find((target) => target.id === selectedTargetId) ?? targets[0];
  const percentage = Number(discountPercentage);
  const activeProperties = properties.filter((p) => p.isActive);
  const suspendedProperties = properties.filter((p) => !p.isActive);
  const selectedProperty = properties.find((p) => p.id === selectedPropertyId) ?? properties[0];

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setModal('discount')} className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-4 py-2.5 text-xs font-bold text-[#06202a] shadow-[0_10px_30px_rgba(103,232,249,.14)] transition hover:bg-cyan-200"><Percent className="size-4" /> Apply discount</button>
        {trialEligible && <button type="button" onClick={() => setModal('trial')} className="inline-flex items-center gap-2 rounded-xl border border-amber-300/20 bg-amber-300/10 px-4 py-2.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-300/20"><Clock3 className="size-3.5" /> Activate trial</button>}
        {!portalUsers.some((user) => user.emailVerifiedAt) && <button type="button" onClick={() => setModal('invite')} className="inline-flex items-center gap-2 rounded-xl border border-emerald-300/20 bg-emerald-300/10 px-4 py-2.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-300/20"><MailPlus className="size-3.5" /> {portalUsers.length ? 'Resend portal invite' : 'Invite portal user'}</button>}
        {portalUsers.length > 0 && <button type="button" onClick={() => setModal('portal-user')} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.05] px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[.1]"><Pencil className="size-3.5" /> Edit portal user</button>}
        <button type="button" onClick={() => setModal('organization')} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.05] px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[.1]"><Pencil className="size-3.5" /> Edit organisation</button>
        <button type="button" onClick={() => setModal('add-property')} className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition ${properties.length ? 'border-white/10 bg-white/[.05] text-slate-200 hover:bg-white/[.1]' : 'border-cyan-300/25 bg-cyan-300/10 text-cyan-100 shadow-[0_10px_30px_rgba(103,232,249,.1)] hover:bg-cyan-300/20'}`}><Building2 className="size-3.5" /> {properties.length ? 'Add property' : 'Add first property'}</button>
        <button type="button" onClick={() => setModal('property')} disabled={!properties.length} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.05] px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[.1] disabled:cursor-not-allowed disabled:opacity-40"><Pencil className="size-3.5" /> Edit property</button>
        {activeProperties.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setSelectedPropertyId(activeProperties[0].id);
              setModal('suspend');
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20"
          >
            <Ban className="size-3.5" /> Suspend property
          </button>
        )}
        {suspendedProperties.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setSelectedPropertyId(suspendedProperties[0].id);
              setModal('unsuspend');
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
          >
            <CheckCircle2 className="size-3.5" /> Unsuspend property
          </button>
        )}
      </div>

      {modal && <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#020713]/80 p-0 backdrop-blur-md sm:items-center sm:p-5" role="dialog" aria-modal="true">
        <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-white/10 bg-[#101b2f] p-5 shadow-[0_30px_100px_rgba(0,0,0,.55)] sm:rounded-3xl sm:p-7">
          <div className="flex items-start justify-between gap-4 border-b border-white/8 pb-5"><div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300">HQ control</p><h2 className="mt-2 text-xl font-semibold tracking-tight text-white">{modal === 'discount' ? 'Apply organisation discount' : modal === 'trial' ? 'Activate trial subscription' : modal === 'organization' ? 'Edit organisation' : modal === 'invite' ? 'Invite portal user' : modal === 'portal-user' ? 'Edit portal user' : modal === 'add-property' ? 'Add property' : modal === 'suspend' ? 'Suspend property' : modal === 'unsuspend' ? 'Unsuspend property' : 'Edit property'}</h2><p className="mt-1 text-xs leading-5 text-slate-500">{modal === 'discount' ? 'Choose a plan or add-on and set the commercial rate for future checkouts.' : modal === 'trial' ? 'Start the organisation’s one-time 7-day trial. This cannot be repeated after use.' : modal === 'organization' ? 'Keep the organisation identity and billing defaults accurate.' : modal === 'invite' ? 'Create customer portal access and send a secure password setup link.' : modal === 'portal-user' ? 'Update the organisation’s single customer portal account.' : modal === 'add-property' ? 'Create the first property profile and prepare it for operational onboarding.' : modal === 'suspend' ? 'Pause all PMS, Spa, and synced offline desktop access for this property with a documented reason.' : modal === 'unsuspend' ? 'Restore full PMS, Spa, and offline desktop access for this property.' : 'Update the property profile and operational availability.'}</p></div><button type="button" onClick={() => setModal(null)} aria-label="Close" className="rounded-xl p-2 text-slate-500 hover:bg-white/5 hover:text-white"><X className="size-5" /></button></div>

          {modal === 'suspend' && (
            <form action={suspendOrganizationProperty} className="mt-6 space-y-4" onSubmit={() => setTimeout(() => setModal(null), 300)}>
              <input type="hidden" name="organizationId" value={organization.id} />
              <div className="rounded-2xl border border-rose-400/20 bg-rose-500/[.07] p-4 text-xs leading-5 text-rose-100">
                Suspending a property immediately displays a <strong>Property Suspended</strong> screen with your reason across PMS, Spa Admin, Reception Desk, POS, and synced offline desktop terminals.
              </div>
              <label className="block text-xs font-medium text-slate-400">
                Property to suspend
                <select name="propertyId" value={selectedPropertyId} onChange={(e) => setSelectedPropertyId(e.target.value)} required className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none">
                  {activeProperties.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} · {p.city}</option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-400">
                Suspension reason (shown to property admins &amp; staff)
                <textarea
                  name="reason"
                  required
                  minLength={5}
                  rows={3}
                  placeholder="e.g. Outstanding invoice #INV-2027-014 overdue by 14 days. Contact billing to restore access."
                  className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 py-2.5 text-sm text-white outline-none"
                />
              </label>
              <div className="flex justify-end gap-2 border-t border-white/8 pt-5">
                <button type="button" onClick={() => setModal(null)} className="rounded-xl border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button>
                <button type="submit" className="rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-bold text-white hover:bg-rose-400">Confirm suspension</button>
              </div>
            </form>
          )}

          {modal === 'unsuspend' && (
            <form action={unsuspendOrganizationProperty} className="mt-6 space-y-4" onSubmit={() => setTimeout(() => setModal(null), 300)}>
              <input type="hidden" name="organizationId" value={organization.id} />
              <label className="block text-xs font-medium text-slate-400">
                Property to unsuspend
                <select name="propertyId" value={selectedPropertyId} onChange={(e) => setSelectedPropertyId(e.target.value)} required className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none">
                  {suspendedProperties.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} · {p.city}</option>
                  ))}
                </select>
              </label>
              {selectedProperty?.suspensionReason && (
                <div className="rounded-2xl border border-white/10 bg-white/[.03] p-4 text-xs text-slate-300">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Previous suspension reason</p>
                  <p className="mt-1.5 leading-5 text-slate-200">{selectedProperty.suspensionReason}</p>
                </div>
              )}
              <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/[.07] p-4 text-xs leading-5 text-emerald-100">
                Restoring this property immediately clears the suspension screen on web and on offline desktops after their next sync.
              </div>
              <div className="flex justify-end gap-2 border-t border-white/8 pt-5">
                <button type="button" onClick={() => setModal(null)} className="rounded-xl border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button>
                <button type="submit" className="rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-bold text-[#032415] hover:bg-emerald-300">Restore property</button>
              </div>
            </form>
          )}

          {modal === 'trial' && <form action={activateOrganizationTrial} className="mt-6 space-y-4" onSubmit={() => setTimeout(() => setModal(null), 300)}><input type="hidden" name="organizationId" value={organization.id} /><div className="rounded-2xl border border-amber-300/15 bg-amber-300/[.06] p-4 text-xs leading-5 text-amber-100">The trial lasts 7 days and uses the selected plan’s monthly product prices. The organisation can use this lifetime trial only once.</div><label className="block text-xs font-medium text-slate-400">Trial plan<select name="planCode" defaultValue={plans.find((plan) => plan.code === 'ESSENTIAL')?.code ?? plans[0]?.code} required className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none">{plans.length ? plans.map((plan) => <option key={plan.id} value={plan.code}>{plan.name} · {plan.code}</option>) : <option value="">No active plans available</option>}</select></label><div className="flex justify-end gap-2 border-t border-white/8 pt-5"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button><button type="submit" disabled={!plans.length} className="rounded-xl bg-amber-300 px-4 py-2.5 text-xs font-bold text-[#261800] hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-50">Activate 7-day trial</button></div></form>}

          {modal === 'discount' && <form action={saveOrganizationDiscount} className="mt-6 space-y-4">
            <input type="hidden" name="organizationId" value={organization.id} />
            <div className="rounded-2xl border border-cyan-300/15 bg-cyan-300/[.06] p-4 text-xs leading-5 text-cyan-100">This discount is scoped to <strong>{organization.name}</strong> and will be applied by the secure checkout service.</div>
            <div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-medium text-slate-400">Applies to<select name="targetType" value={targetType} onChange={(event) => { const nextType = event.target.value as 'PLAN' | 'ADDON'; setTargetType(nextType); setSelectedTargetId((nextType === 'PLAN' ? plans : addOns)[0]?.id ?? ''); }} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none"><option value="PLAN">Subscription plan</option><option value="ADDON">Add-on</option></select></label><label className="text-xs font-medium text-slate-400">Discount percentage<input name="percentage" required type="number" min="0.01" max="99.99" step="0.01" placeholder="10" value={discountPercentage} onChange={(event) => setDiscountPercentage(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label></div>
            <label className="block text-xs font-medium text-slate-400">Select {targetType === 'PLAN' ? 'plan' : 'add-on'}<select name="targetId" required value={selectedTarget?.id ?? ''} onChange={(event) => setSelectedTargetId(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none">{targets.length ? targets.map((target) => <option key={target.id} value={target.id}>{target.name} · {target.code}</option>) : <option value="">No active {targetType === 'PLAN' ? 'plans' : 'add-ons'} available</option>}</select></label>
            {selectedTarget && <div className="rounded-2xl border border-white/8 bg-white/[.025] p-4"><div className="mb-3 flex items-center justify-between gap-3"><div><p className="text-xs font-semibold text-white">Discount preview</p><p className="mt-1 text-[10px] text-slate-500">Estimated checkout pricing for {selectedTarget.name}</p></div><span className="rounded-full bg-emerald-300/10 px-2.5 py-1 text-[10px] font-semibold text-emerald-300">{Number.isFinite(percentage) && percentage > 0 ? `${percentage}% off` : 'Enter a percentage'}</span></div>{selectedTarget.prices.length ? <div className="space-y-2">{selectedTarget.prices.map((price) => { const discountAmount = Number.isFinite(percentage) && percentage > 0 ? Math.round(price.amount * percentage / 100) : 0; return <div key={`${price.currency}-${price.interval}`} className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-xl border border-white/8 bg-[#0b1628] px-3 py-2.5"><div><p className="text-[10px] uppercase tracking-wider text-slate-500">{price.interval === 'one_time' ? 'One-time' : price.interval} price</p><p className="mt-1 text-xs text-slate-400">Original <span className="font-semibold text-slate-200">{money(price.amount, price.currency)}</span></p></div><div className="text-right"><p className="text-sm font-bold text-emerald-300">{money(price.amount - discountAmount, price.currency)}</p><p className="mt-1 text-[10px] text-slate-500">Save {money(discountAmount, price.currency)}</p></div></div>; })}</div> : <p className="text-xs text-amber-200">No current catalogue price is configured for this target.</p>}</div>}
            <div className="flex justify-end gap-2 border-t border-white/8 pt-5"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button><DiscountSubmitButton disabled={!targets.length} /></div>
          </form>}

          {modal === 'organization' && <form action={updateOrganization} className="mt-6 space-y-4" onSubmit={() => setTimeout(() => setModal(null), 300)}><input type="hidden" name="organizationId" value={organization.id} /><div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-medium text-slate-400">Organisation name<input name="name" required defaultValue={organization.name} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">Slug<input name="slug" required defaultValue={organization.slug} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">Currency<input name="defaultCurrency" required defaultValue={organization.defaultCurrency} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">Timezone<input name="defaultTimezone" required defaultValue={organization.defaultTimezone} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label></div><div className="flex justify-end gap-2 border-t border-white/8 pt-5"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button><button type="submit" className="rounded-xl bg-cyan-300 px-4 py-2.5 text-xs font-bold text-[#06202a] hover:bg-cyan-200">Save changes</button></div></form>}

          {modal === 'invite' && <form action={inviteOrganizationPortalUser} className="mt-6 space-y-4" onSubmit={() => setTimeout(() => setModal(null), 300)}><input type="hidden" name="organizationId" value={organization.id} /><div className="rounded-2xl border border-emerald-300/15 bg-emerald-300/[.06] p-4 text-xs leading-5 text-emerald-100">The invitee will receive a one-time link valid for 72 hours. They create their own password; HQ never needs to see it.</div><label className="block text-xs font-medium text-slate-400">Email address<input name="email" required type="email" placeholder="owner@hotel.com" className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-medium text-slate-400">First name<input name="firstName" placeholder="Optional" className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">Last name<input name="lastName" placeholder="Optional" className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label></div>{portalUsers.length > 0 && <p className="text-xs text-slate-500">Existing portal access: {portalUsers.map((user) => user.email).join(', ')}</p>}<div className="flex justify-end gap-2 border-t border-white/8 pt-5"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button><button type="submit" className="rounded-xl bg-emerald-300 px-4 py-2.5 text-xs font-bold text-[#06202a] hover:bg-emerald-200">Send invitation</button></div></form>}

          {modal === 'portal-user' && portalUsers[0] && <form action={updateOrganizationPortalUser} className="mt-6 space-y-4" onSubmit={() => setTimeout(() => setModal(null), 300)}><input type="hidden" name="organizationId" value={organization.id} /><input type="hidden" name="userId" value={portalUsers[0].id} /><div className="rounded-2xl border border-cyan-300/15 bg-cyan-300/[.06] p-4 text-xs leading-5 text-cyan-100">There is one customer portal user per organisation. Changing the email address will require that user to verify the new address again.</div><label className="block text-xs font-medium text-slate-400">Email address<input name="email" required type="email" defaultValue={portalUsers[0].email} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-medium text-slate-400">First name<input name="firstName" defaultValue={portalUsers[0].firstName ?? ''} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">Last name<input name="lastName" defaultValue={portalUsers[0].lastName ?? ''} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label></div><div className="flex justify-end gap-2 border-t border-white/8 pt-5"><button type="button" onClick={() => setModal(null)} className="rounded-xl border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button><button type="submit" className="rounded-xl bg-cyan-300 px-4 py-2.5 text-xs font-bold text-[#06202a] hover:bg-cyan-200">Save user</button></div></form>}

          {(modal === 'property' || modal === 'add-property') && <>{modal === 'property' && <label className="mt-6 block text-xs font-medium text-slate-400">Property to edit<select value={selectedPropertyId} onChange={(event) => setSelectedPropertyId(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 py-3 text-sm text-white outline-none">{properties.map((property) => <option key={property.id} value={property.id}>{property.name} · {property.city}</option>)}</select></label>}<PropertyForm property={modal === 'property' ? properties.find((property) => property.id === selectedPropertyId) : undefined} organizationId={organization.id} onClose={() => setModal(null)} /></>}
        </div>
      </div>}
    </>
  );
}

function PropertyForm({ property, organizationId, onClose }: { property?: Property; organizationId: string; onClose: () => void }) {
  if (!property) return <form action={addOrganizationProperty} className="mt-6 space-y-4" onSubmit={() => setTimeout(onClose, 300)}><input type="hidden" name="organizationId" value={organizationId} /><div className="rounded-2xl border border-cyan-300/15 bg-cyan-300/[.06] p-4 text-xs leading-5 text-cyan-100">This property will be attached to the organisation and created as active with an open operational audit.</div><div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-medium text-slate-400">Property name<input name="name" required placeholder="e.g. Stanzel Grand Resort" className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">Property email<input name="email" required type="email" placeholder="frontdesk@hotel.com" className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="sm:col-span-2 text-xs font-medium text-slate-400">Address<input name="address" required placeholder="Street address" className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">City<input name="city" required className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">State<input name="state" required className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">Country<input name="country" required defaultValue="Nigeria" className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">Phone<input name="phone" required placeholder="+234…" className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">Base currency<input name="baseCurrency" required defaultValue="NGN" className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">Timezone<input name="timezone" required defaultValue="Africa/Lagos" className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="sm:col-span-2 text-xs font-medium text-slate-400">Website <span className="font-normal text-slate-600">optional</span><input name="website" type="url" placeholder="https://" className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label></div><div className="flex justify-end gap-2 border-t border-white/8 pt-5"><button type="button" onClick={onClose} className="rounded-xl border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button><button type="submit" className="rounded-xl bg-cyan-300 px-4 py-2.5 text-xs font-bold text-[#06202a] hover:bg-cyan-200">Create property</button></div></form>;
  return <form action={updateOrganizationProperty} className="mt-6 space-y-4" onSubmit={() => setTimeout(onClose, 300)}><input type="hidden" name="organizationId" value={organizationId} /><input type="hidden" name="propertyId" value={property.id} /><label className="block text-xs font-medium text-slate-400">Property name<input name="name" required defaultValue={property.name} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-medium text-slate-400">City<input name="city" required defaultValue={property.city} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label><label className="text-xs font-medium text-slate-400">Country<input name="country" required defaultValue={property.country} className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-[#0b1628] px-3 text-sm text-white outline-none" /></label></div><label className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[.03] p-3 text-xs text-slate-300"><input type="checkbox" name="isActive" value="true" defaultChecked={property.isActive} className="size-4 accent-cyan-300" /> Property is active</label><div className="flex justify-end gap-2 border-t border-white/8 pt-5"><button type="button" onClick={onClose} className="rounded-xl border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button><button type="submit" className="rounded-xl bg-cyan-300 px-4 py-2.5 text-xs font-bold text-[#06202a] hover:bg-cyan-200">Save property</button></div></form>;
}
