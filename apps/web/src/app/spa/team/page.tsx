'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Mail,
  Pencil,
  Plus,
  Shield,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';
import type { SpaStaffRoleCode, SpaStaffRoleOption } from '@/lib/spa/staff-role-assignment';
import { SpaPageHeader, spaPrimaryBtnClass } from '@/components/spa/admin/SpaAdminPrimitives';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

const COMPENSATION_OPTIONS = [
  {
    value: 'SALARY_ONLY',
    label: 'Salary Only',
    description: 'Fixed monthly base salary paid via payroll',
  },
  {
    value: 'COMMISSION_ONLY',
    label: 'Commission Only',
    description: 'Percentage or flat rate on completed sessions',
  },
  {
    value: 'SALARY_PLUS_COMMISSION',
    label: 'Salary + Commission',
    description: 'Base salary plus commission percentage on completed work',
  },
];

type SpaTeamMember = {
  id: string;
  employeeId?: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  department: string;
  position: string;
  roleName: string;
  isActive: boolean;
  hasLoginPassword: boolean;
  hasPosPin: boolean;
  outlets: Array<{ id: string; name: string }>;
  compensationType?: 'COMMISSION_ONLY' | 'SALARY_ONLY' | 'SALARY_PLUS_COMMISSION' | string;
  monthlySalary?: number;
  housingAllowance?: number;
  transportAllowance?: number;
  otherAllowances?: number;
  pensionFundAdmin?: string | null;
  pensionNumber?: string | null;
  defaultCommissionPercent?: number | null;
  therapistProfile?: {
    id: string;
    displayName: string;
    compensationType: string;
    monthlySalary?: number | string;
    defaultCommissionPercent?: number | string | null;
  } | null;
};

type SpaLocationItem = {
  id: string;
  name: string;
  code: string;
  posOutletId?: string | null;
  posOutlet?: { id: string; name: string } | null;
};

export default function SpaTeamPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [loading, setLoading] = useState(true);
  const [staff, setStaff] = useState<SpaTeamMember[]>([]);
  const [locations, setLocations] = useState<SpaLocationItem[]>([]);
  const [roleOptions, setRoleOptions] = useState<SpaStaffRoleOption[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<SpaTeamMember | null>(null);
  const [saving, setSaving] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    name: string;
    email: string;
    employeeId: string;
    roleLabel: string;
    inviteSent?: boolean;
    inviteWarning?: string;
  } | null>(null);

  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    roleName: 'SPA_RECEPTIONIST' as SpaStaffRoleCode,
    password: '',
    sendInviteEmail: true,
    spaLocationIds: [] as string[],
    createTherapistProfile: true,
    specialtiesText: 'Swedish Massage, Deep Tissue',
    compensationType: 'SALARY_ONLY' as 'COMMISSION_ONLY' | 'SALARY_ONLY' | 'SALARY_PLUS_COMMISSION',
    monthlySalary: 0,
    housingAllowance: 0,
    transportAllowance: 0,
    otherAllowances: 0,
    pensionFundAdmin: '',
    pensionNumber: '',
    defaultCommissionPercent: '' as string | number,
    isActive: true,
  });

  const loadDirectory = useCallback(async () => {
    const cacheKey = 'spa_team';
    const cached = getSpaViewCache<{
      staff: SpaTeamMember[];
      locations: SpaLocationItem[];
      roleOptions: SpaStaffRoleOption[];
    }>(cacheKey);
    if (cached) {
      setStaff(cached.staff);
      setLocations(cached.locations);
      setRoleOptions(cached.roleOptions);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const res = await provider.spa.getTeam();
      if (res.error || !res.data) {
        if (!isDesktopMode && !cached) toast.error(res.error || 'Unable to load Spa staff accounts');
        if (!cached) {
          setStaff([]);
          setLocations([]);
        }
      } else {
        const nextStaff = res.data.staff ?? [];
        const nextLocations = res.data.locations ?? [];
        const nextRoles = res.data.roleOptions ?? [];
        setStaff(nextStaff);
        setLocations(nextLocations);
        setRoleOptions(nextRoles);
        setSpaViewCache(cacheKey, {
          staff: nextStaff,
          locations: nextLocations,
          roleOptions: nextRoles,
        });
      }
    } catch (err) {
      if (!cached) toast.error(err instanceof Error ? err.message : 'Unable to load Spa staff accounts');
    } finally {
      setLoading(false);
    }
  }, [provider, isDesktopMode]);

  useSpaPageLoading(loading && staff.length === 0);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDirectory();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadDirectory]);

  function openCreateModal() {
    setEditingMember(null);
    setForm({
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
      roleName: 'SPA_RECEPTIONIST',
      password: '',
      sendInviteEmail: true,
      spaLocationIds: locations.map((l) => l.id),
      createTherapistProfile: true,
      specialtiesText: 'Swedish Massage, Deep Tissue',
      compensationType: 'SALARY_ONLY',
      monthlySalary: 0,
      housingAllowance: 0,
      transportAllowance: 0,
      otherAllowances: 0,
      pensionFundAdmin: '',
      pensionNumber: '',
      defaultCommissionPercent: '',
      isActive: true,
    });
    setModalOpen(true);
  }

  function openEditModal(member: SpaTeamMember) {
    setEditingMember(member);
    const matchedRole =
      roleOptions.find((r) => r.code === member.roleName.toUpperCase())?.code ?? 'SPA_RECEPTIONIST';
    const memberOutletIds = new Set(member.outlets.map((o) => o.id));
    const matchedLocIds = locations
      .filter((l) => l.posOutletId && memberOutletIds.has(l.posOutletId))
      .map((l) => l.id);

    const existingComp = (member.compensationType ||
      member.therapistProfile?.compensationType ||
      'SALARY_ONLY') as 'COMMISSION_ONLY' | 'SALARY_ONLY' | 'SALARY_PLUS_COMMISSION';
    const existingSalary = Number(
      member.monthlySalary ?? member.therapistProfile?.monthlySalary ?? 0,
    );
    const existingComm =
      member.defaultCommissionPercent ?? member.therapistProfile?.defaultCommissionPercent;

    setForm({
      firstName: member.firstName,
      lastName: member.lastName,
      email: member.email,
      phone: member.phone || '',
      roleName: matchedRole,
      password: '',
      sendInviteEmail: false,
      spaLocationIds: matchedLocIds.length > 0 ? matchedLocIds : locations.map((l) => l.id),
      createTherapistProfile: false,
      specialtiesText: '',
      compensationType: existingComp,
      monthlySalary: existingSalary,
      housingAllowance: Number(member.housingAllowance ?? 0),
      transportAllowance: Number(member.transportAllowance ?? 0),
      otherAllowances: Number(member.otherAllowances ?? 0),
      pensionFundAdmin: member.pensionFundAdmin || '',
      pensionNumber: member.pensionNumber || '',
      defaultCommissionPercent: existingComm == null ? '' : Number(existingComm),
      isActive: member.isActive,
    });
    setModalOpen(true);
  }

  function toggleLocation(locId: string) {
    setForm((prev) => ({
      ...prev,
      spaLocationIds: prev.spaLocationIds.includes(locId)
        ? prev.spaLocationIds.filter((id) => id !== locId)
        : [...prev.spaLocationIds, locId],
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    setSaving(true);
    try {
      const isCommOnly = form.compensationType === 'COMMISSION_ONLY';
      const payload = editingMember
        ? {
            id: editingMember.id,
            firstName: form.firstName.trim(),
            lastName: form.lastName.trim(),
            phone: form.phone.trim() || null,
            roleName: form.roleName,
            spaLocationIds: form.spaLocationIds,
            isActive: form.isActive,
            compensationType: form.compensationType,
            monthlySalary: isCommOnly ? 0 : Number(form.monthlySalary) || 0,
            housingAllowance: isCommOnly ? 0 : Number(form.housingAllowance) || 0,
            transportAllowance: isCommOnly ? 0 : Number(form.transportAllowance) || 0,
            otherAllowances: isCommOnly ? 0 : Number(form.otherAllowances) || 0,
            pensionFundAdmin: form.pensionFundAdmin.trim() || null,
            pensionNumber: form.pensionNumber.trim() || null,
            defaultCommissionPercent:
              form.compensationType === 'SALARY_ONLY' || form.defaultCommissionPercent === ''
                ? null
                : Number(form.defaultCommissionPercent),
          }
        : {
            firstName: form.firstName.trim(),
            lastName: form.lastName.trim(),
            email: form.email.trim(),
            phone: form.phone.trim() || null,
            roleName: form.roleName,
            sendInviteEmail: true,
            spaLocationIds: form.spaLocationIds,
            createTherapistProfile: form.roleName === 'SPA_THERAPIST' && form.createTherapistProfile,
            specialties: form.specialtiesText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            compensationType: form.compensationType,
            monthlySalary: isCommOnly ? 0 : Number(form.monthlySalary) || 0,
            housingAllowance: isCommOnly ? 0 : Number(form.housingAllowance) || 0,
            transportAllowance: isCommOnly ? 0 : Number(form.transportAllowance) || 0,
            otherAllowances: isCommOnly ? 0 : Number(form.otherAllowances) || 0,
            pensionFundAdmin: form.pensionFundAdmin.trim() || null,
            pensionNumber: form.pensionNumber.trim() || null,
            defaultCommissionPercent:
              form.compensationType === 'SALARY_ONLY' || form.defaultCommissionPercent === ''
                ? null
                : Number(form.defaultCommissionPercent),
          };

      const res = editingMember
        ? await provider.spa.updateTeamMember(payload)
        : await provider.spa.createTeamMember(payload);
      if (res.error || !res.data) throw new Error(res.error || 'Failed to save staff member');

      if (!editingMember && res.data.staff) {
        const meta = roleOptions.find((r) => r.code === form.roleName);
        setCreatedBanner({
          name: `${res.data.staff.firstName} ${res.data.staff.lastName}`,
          email: res.data.staff.email,
          employeeId: res.data.staff.employeeId || 'Pending',
          roleLabel: meta?.label || form.roleName,
          inviteSent: Boolean(res.data.inviteSent),
          inviteWarning: res.data.inviteWarning,
        });
      }
      toast.success(
        editingMember
          ? 'Staff account updated'
          : res.data.inviteSent
            ? 'Staff created — welcome & set-password email sent'
            : res.data.inviteWarning
              ? `Staff created, but invite email failed: ${res.data.inviteWarning}`
              : 'Spa staff member created',
      );
      setModalOpen(false);
      await loadDirectory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save staff member');
    } finally {
      setSaving(false);
    }
  }

  async function handleResendInvite(member: SpaTeamMember) {
    setResendingId(member.id);
    try {
      const res = await provider.spa.updateTeamMember({ id: member.id, resendInvite: true });
      if (res.error) throw new Error(res.error);
      if (res.data?.inviteSent) {
        toast.success(`Set-password link emailed to ${member.email}`);
      } else {
        toast.error(res.data?.inviteWarning || 'Unable to send invite email');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to send invite email');
    } finally {
      setResendingId(null);
    }
  }

  async function toggleMemberStatus(member: SpaTeamMember) {
    try {
      const res = await provider.spa.updateTeamMember({ id: member.id, isActive: !member.isActive });
      if (res.error) throw new Error(res.error);
      toast.success(member.isActive ? 'Staff account disabled' : 'Staff account re-activated');
      await loadDirectory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update failed');
    }
  }

  const [sackTarget, setSackTarget] = useState<SpaTeamMember | null>(null);
  const [sacking, setSacking] = useState(false);

  async function confirmSackMember() {
    if (!sackTarget) return;
    setSacking(true);
    try {
      const res = await provider.spa.sackTeamMember(sackTarget.id);
      if (res.error) throw new Error(res.error);
      const payload = res.data as { message?: string } | null;
      toast.success(payload?.message || `${sackTarget.firstName} ${sackTarget.lastName} sacked and removed.`);
      setSackTarget(null);
      await loadDirectory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to sack staff member');
    } finally {
      setSacking(false);
    }
  }

  function copyValue(text: string, label: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    }
  }

  const selectedRoleMeta = roleOptions.find((r) => r.code === form.roleName);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow="Workforce & Permissions"
        title="Spa Staff & Role Access"
        description="Create logins and POS PINs for Spa Receptionists, Cashiers, Combined Front Desk, Stock Keepers, Therapists, and Managers."
        actions={
          !isDesktopMode ? (
            <button type="button" onClick={openCreateModal} className={spaPrimaryBtnClass}>
              <UserPlus className="h-3.5 w-3.5" />
              Add Spa Staff
            </button>
          ) : undefined
        }
      />

      {isDesktopMode && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 px-5 py-4 text-xs text-amber-200">
          Creating and resetting staff passwords, Employer IDs, and POS PINs is managed in the online web console (`spa.zubplug.com.ng/spa/team` or `pms.zubplug.com.ng/spa/team`). Once saved online, sync Offline Desktop to use new PINs locally.
        </div>
      )}

      {createdBanner && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-5 py-4 text-xs">
          <div className="space-y-1">
            <p className="font-bold text-emerald-200 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Account Created for {createdBanner.name} ({createdBanner.roleLabel})
            </p>
            <p className="text-slate-300">
              Share these sign-in details: Email <span className="font-semibold text-white">{createdBanner.email}</span> or Employer ID{' '}
              <button
                type="button"
                onClick={() => copyValue(createdBanner.employeeId, 'Employer ID')}
                className="inline-flex items-center gap-1 rounded bg-[#0c1624] px-2 py-0.5 font-mono font-bold text-teal-300 hover:bg-white/[0.07]"
              >
                {createdBanner.employeeId}
                <Copy className="h-3 w-3" />
              </button>
            </p>
            {createdBanner.inviteSent ? (
              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-300">
                <Mail className="h-3.5 w-3.5 shrink-0" />
                Secure 48-hour set-password email sent to {createdBanner.email}.
              </p>
            ) : createdBanner.inviteWarning ? (
              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-300">
                <Mail className="h-3.5 w-3.5 shrink-0" />
                Invite email not delivered ({createdBanner.inviteWarning}). Use &ldquo;Send Invite&rdquo; in the table below to retry.
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setCreatedBanner(null)}
            className="text-slate-400 hover:text-white"
            aria-label="Dismiss banner"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Role quick guide */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {roleOptions.map((r) => (
          <div
            key={r.code}
            className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-white">{r.label}</span>
              <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-teal-300">
                {r.landingPath}
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">{r.description}</p>
          </div>
        ))}
      </div>

      {/* Team Table */}
      <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-white">Staff Directory ({staff.length})</h2>
          <Link href="/spa/therapists" className="text-xs text-rose-300 hover:underline">
            Manage Practitioner Profiles &amp; Shifts →
          </Link>
        </div>

        {loading && staff.length === 0 ? (
          <div className="p-4">
            <SpaContentSkeleton variant="table" rows={5} />
          </div>
        ) : staff.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-300">No Spa staff accounts added yet.</p>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add Receptionist or Cashier
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.06] bg-white/[0.02] text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">Staff Member</th>
                  <th className="px-4 py-3">Employer ID</th>
                  <th className="px-4 py-3">Assigned Role</th>
                  <th className="px-4 py-3">Login &amp; POS PIN</th>
                  <th className="px-4 py-3">Spa Outlets</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {staff.map((m) => {
                  const roleMeta = roleOptions.find((r) => r.code === m.roleName.toUpperCase());
                  return (
                    <tr key={m.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white">
                          {m.firstName} {m.lastName}
                        </div>
                        <div className="text-slate-400">{m.email}</div>
                        {m.therapistProfile ? (
                          <div className="mt-0.5 text-[10px] text-teal-300">
                            Therapist · {m.therapistProfile.compensationType.replace(/_/g, ' ')}
                            {Number(m.monthlySalary || 0) > 0 ? ` · ${formatNaira(Number(m.monthlySalary))}/mo` : ''}
                          </div>
                        ) : Number(m.monthlySalary || 0) > 0 ? (
                          <div className="mt-0.5 text-[10px] text-amber-200/90 tabular-nums">
                            Salary · {formatNaira(Number(m.monthlySalary))}/mo
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        {m.employeeId ? (
                          <button
                            type="button"
                            onClick={() => copyValue(m.employeeId!, 'Employer ID')}
                            className="inline-flex items-center gap-1 rounded bg-white/[0.05] px-2 py-1 font-mono text-[11px] text-slate-200 hover:bg-white/[0.1]"
                            title="Copy Employer ID"
                          >
                            {m.employeeId}
                            <Copy className="h-3 w-3 text-slate-400" />
                          </button>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 font-medium text-indigo-200">
                          {roleMeta?.label || m.roleName}
                        </span>
                      </td>
                      <td className="px-4 py-3 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              m.hasLoginPassword
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {m.hasLoginPassword ? 'Console Password Set' : 'No Web Password'}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              m.hasPosPin
                                ? 'bg-teal-500/15 text-teal-300'
                                : 'bg-white/[0.06] text-slate-400'
                            }`}
                          >
                            {m.hasPosPin ? '4-Digit PIN' : 'No PIN'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {m.outlets.length > 0 ? m.outlets.map((o) => o.name).join(', ') : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void toggleMemberStatus(m)}
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            m.isActive
                              ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                              : 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                          }`}
                        >
                          {m.isActive ? 'Active' : 'Disabled'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={resendingId === m.id}
                            onClick={() => void handleResendInvite(m)}
                            className="inline-flex items-center gap-1 rounded-lg border border-teal-400/25 bg-teal-500/10 px-2.5 py-1 text-teal-200 hover:bg-teal-500/20 disabled:opacity-50"
                            title="Email a secure 48-hour link so staff can set or reset their own password"
                          >
                            <Mail className="h-3 w-3" />
                            {resendingId === m.id ? 'Sending…' : m.hasLoginPassword ? 'Reset Link' : 'Send Invite'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.09] bg-white/[0.04] px-2.5 py-1 text-slate-200 hover:bg-white/[0.08]"
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setSackTarget(m)}
                            aria-label={`Sack ${m.firstName} ${m.lastName}`}
                            title="Sack & remove staff (and linked therapist) from this property & organization"
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-rose-300 hover:bg-rose-500/20"
                          >
                            <Trash2 className="h-3 w-3" /> Sack
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Sack Staff / Therapist Confirmation Modal */}
      <SpaModal
        open={Boolean(sackTarget)}
        onOpenChange={(open) => {
          if (!open && !sacking) setSackTarget(null);
        }}
        eyebrow="Termination & Access Removal"
        title={sackTarget ? `Sack "${sackTarget.firstName} ${sackTarget.lastName}"?` : 'Sack Staff Member'}
        subtitle="Immediately removes this staff member (and any linked therapist profile) from this property and revokes organization access if no other branch remains."
        maxWidth="max-w-md"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={sacking}
              onClick={() => setSackTarget(null)}
              className="rounded-xl border border-white/[0.11] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={sacking}
              onClick={() => void confirmSackMember()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {sacking ? 'Removing…' : 'Sack & Remove'}
            </button>
          </div>
        }
      >
        <div className="space-y-2 rounded-xl border border-rose-500/30 bg-rose-500/[0.08] p-3.5 text-xs leading-relaxed text-rose-100/90">
          <p>• Revokes their property roles, outlet access, POS PIN, and (if no other branch remains) organization membership.</p>
          <p>• If linked to a therapist profile, unassigns them from upcoming pending/confirmed bookings so Reception is alerted to reassign.</p>
          <p>• Permanently deletes the linked therapist profile, or safely archives it if past bookings or commissions exist.</p>
        </div>
      </SpaModal>

      {/* Add / Edit Staff Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#0c1624] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-rose-400" />
                {editingMember ? 'Edit Spa Staff & Reset Credentials' : 'Create Spa Staff Account'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-300 mb-1">First Name *</label>
                <input
                  required
                  value={form.firstName}
                  onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Last Name *</label>
                <input
                  required
                  value={form.lastName}
                  onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Work Email *</label>
                <input
                  type="email"
                  required
                  disabled={Boolean(editingMember)}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="reception@yourspa.com"
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Phone</label>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+234 800 000 0000"
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Spa Role &amp; Workspace Permissions *</label>
              <SpaSelect
                value={form.roleName}
                onValueChange={(val) => setForm({ ...form, roleName: val as SpaStaffRoleCode })}
                searchable={roleOptions.length >= 7}
                aria-label="Spa Role and Workspace Permissions"
                options={roleOptions.map((r) => ({
                  value: r.code,
                  label: r.label,
                  description: r.landingPath,
                }))}
              />
              {selectedRoleMeta && (
                <p className="mt-1 text-[11px] text-slate-400">{selectedRoleMeta.description}</p>
              )}
            </div>

            <div className="rounded-xl border border-teal-400/30 bg-teal-500/[0.08] p-3 text-[11px] leading-relaxed text-slate-200">
              <span className="block font-semibold text-teal-200">
                {editingMember ? 'Credentials are managed by the staff member' : 'Staff set their own credentials'}
              </span>
              {editingMember
                ? 'Use Send Invite / Reset Link in the table so this staff member sets a new password or POS PIN privately via email.'
                : 'A welcome email with a 48-hour single-use link is sent automatically. The staff member sets their own online password and 4-digit offline POS PIN. Admins never see either.'}
            </div>

            {locations.length > 0 && (
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">Allowed Spa Branches / Outlets</label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {locations.map((loc) => (
                    <label
                      key={loc.id}
                      className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-xs text-slate-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={form.spaLocationIds.includes(loc.id)}
                        onChange={() => toggleLocation(loc.id)}
                        className="accent-rose-500"
                      />
                      <span className="truncate">{loc.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Compensation Structure (applies to all staff roles) */}
            <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0c1624]/80 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  Compensation Structure
                </span>
                {form.compensationType !== 'COMMISSION_ONLY' && (
                  <button
                    type="button"
                    onClick={() => {
                      const total =
                        (Number(form.monthlySalary) || 0) +
                        (Number(form.housingAllowance) || 0) +
                        (Number(form.transportAllowance) || 0) +
                        (Number(form.otherAllowances) || 0);
                      if (total <= 0) return;
                      const basic = Math.round(total * 0.5 * 100) / 100;
                      const housing = Math.round(total * 0.25 * 100) / 100;
                      const transport = Math.round(total * 0.15 * 100) / 100;
                      const other = Math.round((total - basic - housing - transport) * 100) / 100;
                      setForm({
                        ...form,
                        monthlySalary: basic,
                        housingAllowance: housing,
                        transportAllowance: transport,
                        otherAllowances: other,
                      });
                    }}
                    className="rounded-lg border border-[#d894a3]/35 bg-[#d894a3]/10 px-2.5 py-1 text-[10px] font-semibold text-[#f0c0ca] transition hover:bg-[#d894a3]/20"
                  >
                    Auto-Split 50/25/15/10
                  </button>
                )}
              </div>
              <SpaSelect
                value={form.compensationType}
                onValueChange={(val) =>
                  setForm({
                    ...form,
                    compensationType: val as 'COMMISSION_ONLY' | 'SALARY_ONLY' | 'SALARY_PLUS_COMMISSION',
                  })
                }
                options={COMPENSATION_OPTIONS}
                searchable={false}
                aria-label="Compensation structure"
              />
              {form.compensationType !== 'COMMISSION_ONLY' && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Basic Salary (₦/mo)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={form.monthlySalary}
                        onChange={(e) => setForm({ ...form, monthlySalary: Number(e.target.value) })}
                        placeholder="e.g. 120000"
                        className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Housing Allowance (₦/mo)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={form.housingAllowance}
                        onChange={(e) => setForm({ ...form, housingAllowance: Number(e.target.value) })}
                        placeholder="e.g. 60000"
                        className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Transport Allowance (₦/mo)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={form.transportAllowance}
                        onChange={(e) => setForm({ ...form, transportAllowance: Number(e.target.value) })}
                        placeholder="e.g. 36000"
                        className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Other Allowances (₦/mo)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={form.otherAllowances}
                        onChange={(e) => setForm({ ...form, otherAllowances: Number(e.target.value) })}
                        placeholder="Meal, utility, etc."
                        className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#08111e]/80 px-3 py-2 text-[11px]">
                    <span className="text-slate-400">Fixed Monthly Gross Package</span>
                    <span className="font-semibold text-white">
                      {formatNaira(
                        (Number(form.monthlySalary) || 0) +
                          (Number(form.housingAllowance) || 0) +
                          (Number(form.transportAllowance) || 0) +
                          (Number(form.otherAllowances) || 0),
                      )}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-400">
                        Pension PFA (optional)
                      </label>
                      <input
                        type="text"
                        value={form.pensionFundAdmin}
                        onChange={(e) => setForm({ ...form, pensionFundAdmin: e.target.value })}
                        placeholder="e.g. Stanbic IBTC Pension"
                        className="h-9 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-xs text-white outline-none focus:border-[#d894a3]/60"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-400">
                        RSA PIN (optional)
                      </label>
                      <input
                        type="text"
                        value={form.pensionNumber}
                        onChange={(e) => setForm({ ...form, pensionNumber: e.target.value })}
                        placeholder="e.g. PEN100XXXXXXXX"
                        className="h-9 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-xs text-white outline-none focus:border-[#d894a3]/60"
                      />
                    </div>
                  </div>
                </>
              )}
              {form.compensationType !== 'SALARY_ONLY' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Default Commission (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={form.defaultCommissionPercent}
                    onChange={(e) => setForm({ ...form, defaultCommissionPercent: e.target.value })}
                    placeholder="e.g. 20"
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
              )}
              {form.compensationType !== 'COMMISSION_ONLY' && (
                <p className="text-[11px] text-slate-400">
                  Syncs with Payroll &amp; Commissions. Statutory deductions apply only if enabled in Payroll Settings.
                </p>
              )}
            </div>

            {!editingMember && form.roleName === 'SPA_THERAPIST' && (
              <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-3.5 space-y-2.5 text-xs">
                <label className="flex items-center gap-2 font-semibold text-teal-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.createTherapistProfile}
                    onChange={(e) => setForm({ ...form, createTherapistProfile: e.target.checked })}
                    className="accent-teal-400"
                  />
                  Also create booking Therapist Profile
                </label>
                {form.createTherapistProfile && (
                  <div className="pt-1">
                    <input
                      value={form.specialtiesText}
                      onChange={(e) => setForm({ ...form, specialtiesText: e.target.value })}
                      placeholder="Specialties (comma-separated)"
                      className="w-full rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 py-1.5 text-white"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-white/[0.09] px-4 py-2 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-rose-500 px-5 py-2 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
              >
                {saving ? 'Saving…' : editingMember ? 'Save Changes' : 'Create Account'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
