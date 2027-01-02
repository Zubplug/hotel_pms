'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';
import {
  CalendarClock,
  Globe,
  Mail,
  Pencil,
  Phone,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { SpaImageInput } from '@/components/spa/SpaImageInput';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import { SpaSelect, type SpaSelectOption } from '@/components/spa/admin/SpaSelect';
import { cn } from '@/lib/utils';

type ShiftRow = {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isWorking: boolean;
};

type LeaveRow = {
  id: string;
  leaveType: string;
  startsAt: string;
  endsAt: string;
  reason?: string | null;
  status: string;
};

type TherapistItem = {
  id: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  bio?: string | null;
  specialties: string[];
  compensationType?: 'COMMISSION_ONLY' | 'SALARY_ONLY' | 'SALARY_PLUS_COMMISSION' | string;
  monthlySalary?: string | number;
  defaultCommissionPercent?: string | number | null;
  acceptingWalkIns: boolean;
  isActive: boolean;
  isConsultant?: boolean;
  consultationChannels?: string[];
  languages?: string[];
  consultantBio?: string | null;
  consultantPhotoUrl?: string | null;
  consultantRatingAvg?: string | number | null;
  consultantRatingCount?: number;
  qualifiedServices: Array<{ service: { id: string; name: string; code: string } }>;
  schedules?: ShiftRow[];
  leaves?: LeaveRow[];
};

type ServiceOption = { id: string; name: string; code: string };
type TeamFilter = 'ALL' | 'CONSULTANTS' | 'WALK_INS' | 'BY_APPOINTMENT';

const WEEKDAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CONSULT_CHANNELS = ['CHAT', 'VOICE', 'VIDEO'] as const;

const COMPENSATION_OPTIONS: SpaSelectOption[] = [
  {
    value: 'COMMISSION_ONLY',
    label: 'Commission Only',
    description: 'Paid per completed treatment or consultation',
  },
  {
    value: 'SALARY_ONLY',
    label: 'Fixed Monthly Salary Only',
    description: 'Standard monthly payroll without per-service commission',
  },
  {
    value: 'SALARY_PLUS_COMMISSION',
    label: 'Monthly Salary + Commission',
    description: 'Base salary plus commission percentage on completed work',
  },
];

const LEAVE_TYPE_OPTIONS: SpaSelectOption[] = [
  { value: 'OFF', label: 'Day Off' },
  { value: 'ANNUAL', label: 'Annual Leave' },
  { value: 'SICK', label: 'Sick Leave' },
  { value: 'TRAINING', label: 'Training' },
];

function emptyPractitionerForm() {
  return {
    displayName: '',
    email: '',
    phone: '',
    bio: '',
    specialtiesText: 'Deep Tissue, Swedish, Aromatherapy',
    compensationType: 'COMMISSION_ONLY' as 'COMMISSION_ONLY' | 'SALARY_ONLY' | 'SALARY_PLUS_COMMISSION',
    monthlySalary: 0,
    defaultCommissionPercent: 20,
    acceptingWalkIns: true,
    qualifiedServiceIds: [] as string[],
    isConsultant: false,
    consultationChannels: ['VIDEO', 'CHAT'] as Array<'CHAT' | 'VOICE' | 'VIDEO'>,
    languagesText: 'English',
    consultantBio: '',
    consultantPhotoUrl: '',
  };
}

export default function SpaTherapistsPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [locationId, setLocationId] = useState('');
  const [therapists, setTherapists] = useState<TherapistItem[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [brokenPhotoIds, setBrokenPhotoIds] = useState<Record<string, boolean>>({});

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [teamFilter, setTeamFilter] = useState<TeamFilter>('ALL');

  // Create Practitioner Modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [form, setForm] = useState(emptyPractitionerForm);
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [linkableStaff, setLinkableStaff] = useState<
    Array<{
      id: string;
      fullName: string;
      email: string | null;
      phone: string | null;
      position: string | null;
      department: string | null;
      hasLogin: boolean;
    }>
  >([]);

  useEffect(() => {
    if (!createModalOpen || isDesktopMode) return;
    let active = true;
    fetch('/api/v1/spa/therapists/linkable-staff', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { staff: [] }))
      .then((json) => {
        if (active) setLinkableStaff(Array.isArray(json.staff) ? json.staff : []);
      })
      .catch(() => {
        if (active) setLinkableStaff([]);
      });
    return () => {
      active = false;
    };
  }, [createModalOpen, isDesktopMode]);

  // Shifts & Leave Modal
  const [scheduleTherapist, setScheduleTherapist] = useState<TherapistItem | null>(null);
  const [shiftDraft, setShiftDraft] = useState<ShiftRow[]>([]);
  const [leaveForm, setLeaveForm] = useState({
    leaveType: 'OFF' as 'ANNUAL' | 'SICK' | 'OFF' | 'TRAINING',
    startsAt: '',
    endsAt: '',
    reason: '',
  });

  // Public Profile / Consultant Modal
  const [consultantTherapist, setConsultantTherapist] = useState<TherapistItem | null>(null);
  const [focusEmailNotice, setFocusEmailNotice] = useState<string | null>(null);
  const [consultantDraft, setConsultantDraft] = useState({
    displayName: '',
    email: '',
    phone: '',
    bio: '',
    specialtiesText: '',
    isConsultant: false,
    consultationChannels: ['VIDEO', 'CHAT'] as Array<'CHAT' | 'VOICE' | 'VIDEO'>,
    languagesText: 'English',
    consultantBio: '',
    consultantPhotoUrl: '',
    qualifiedServiceIds: [] as string[],
    acceptingWalkIns: true,
  });

  const loadData = useCallback(async () => {
    const cached = getSpaViewCache<any>('spa_catalog_resources');
    if (cached) {
      setLocationId(cached.defaultLocationId || '');
      setTherapists(cached.therapists ?? []);
      setServices(cached.services ?? []);
      setLoading(false);
    } else {
      setLoading(true);
    }
    const res = await provider.spa.getCatalogAndResources();
    if (res.error) {
      if (!cached) toast.error(res.error);
    } else if (res.data) {
      setLocationId(res.data.defaultLocationId || '');
      setTherapists(res.data.therapists ?? []);
      setServices(res.data.services ?? []);
      setSpaViewCache('spa_catalog_resources', res.data);
    }
    setLoading(false);
  }, [provider]);

  useSpaPageLoading(loading && therapists.length === 0);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const consultantCount = useMemo(() => therapists.filter((t) => t.isConsultant).length, [therapists]);
  const walkInCount = useMemo(() => therapists.filter((t) => t.acceptingWalkIns).length, [therapists]);
  const qualifiedTotal = useMemo(
    () => therapists.reduce((sum, t) => sum + (t.qualifiedServices?.length ?? 0), 0),
    [therapists],
  );

  const filteredTherapists = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return therapists.filter((th) => {
      if (teamFilter === 'CONSULTANTS' && !th.isConsultant) return false;
      if (teamFilter === 'WALK_INS' && !th.acceptingWalkIns) return false;
      if (teamFilter === 'BY_APPOINTMENT' && th.acceptingWalkIns) return false;
      if (q) {
        const hay = [
          th.displayName,
          th.email,
          th.phone,
          th.bio,
          th.consultantBio,
          ...th.specialties,
          ...(th.languages ?? []),
          ...th.qualifiedServices.map((qs) => qs.service.name),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [therapists, searchQuery, teamFilter]);

  useEffect(() => {
    if (!locationId || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'new') {
      openCreateModal(false);
      params.delete('action');
      const next = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationId]);

  function openCreateModal(presetConsultant = false) {
    setForm({
      ...emptyPractitionerForm(),
      isConsultant: presetConsultant,
    });
    setCreateModalOpen(true);
  }

  function toggleQualifiedService(serviceId: string) {
    setForm((prev) => ({
      ...prev,
      qualifiedServiceIds: prev.qualifiedServiceIds.includes(serviceId)
        ? prev.qualifiedServiceIds.filter((id) => id !== serviceId)
        : [...prev.qualifiedServiceIds, serviceId],
    }));
  }

  async function handleCreateTherapist(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) {
      toast.error('Please configure a Spa location in Settings first.');
      return;
    }
    if (form.isConsultant && form.consultationChannels.length === 0) {
      toast.error('Select at least one consultation format (Chat, Voice, or Video).');
      return;
    }
    setSaving(true);
    const specialties = form.specialtiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const languages = form.languagesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await provider.spa.mutateSetup('therapists', 'POST', {
      spaLocationId: locationId,
      staffId: selectedStaffId || null,
      displayName: form.displayName.trim(),
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      bio: form.bio.trim() || null,
      specialties,
      compensationType: form.compensationType,
      monthlySalary: form.compensationType === 'COMMISSION_ONLY' ? 0 : Number(form.monthlySalary || 0),
      defaultCommissionPercent:
        form.compensationType === 'SALARY_ONLY'
          ? null
          : form.defaultCommissionPercent > 0
            ? Number(form.defaultCommissionPercent)
            : null,
      qualifiedServiceIds: form.qualifiedServiceIds,
      acceptingWalkIns: form.acceptingWalkIns,
      isConsultant: form.isConsultant,
      consultationChannels: form.isConsultant ? form.consultationChannels : [],
      languages,
      consultantBio: form.consultantBio.trim() || null,
      consultantPhotoUrl: form.consultantPhotoUrl.trim() || null,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const payload = res.data as
      | { dualRoleLinked?: boolean; inviteSent?: boolean; inviteWarning?: string }
      | undefined;
    if (payload?.dualRoleLinked) {
      toast.success('Dual-role linked! Keeps their existing role and adds Therapist Workspace.');
    } else if (payload?.inviteSent) {
      toast.success('Practitioner added — welcome email sent to set login password');
    } else if (payload?.inviteWarning) {
      toast.warning(`Practitioner added, but invite email could not be sent: ${payload.inviteWarning}`);
    } else {
      toast.success('Practitioner added to Spa team');
    }
    setCreateModalOpen(false);
    setForm(emptyPractitionerForm());
    setSelectedStaffId('');
    await loadData();
  }

  async function sendTherapistInvite(th: TherapistItem) {
    if (!th.email) {
      toast.error('Add an email address for this practitioner first.');
      return;
    }
    setInvitingId(th.id);
    try {
      const res = await fetch(`/api/v1/spa/therapists/${encodeURIComponent(th.id)}/invite`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: { message?: string } | string;
        message?: string;
        data?: { inviteSent?: boolean; inviteWarning?: string };
      };
      if (!res.ok) {
        const msg =
          typeof json.error === 'string'
            ? json.error
            : json.error?.message || json.message || 'Could not send invite email';
        toast.error(msg);
        if (res.status === 409) {
          openConsultantModal(th, msg);
        }
        return;
      }
      if (json.data?.inviteSent === false) {
        toast.warning(json.data.inviteWarning || `Invite could not be sent to ${th.email}`);
        return;
      }
      toast.success(`Password setup email sent to ${th.email}`);
    } catch {
      toast.error('Network error sending invite email');
    } finally {
      setInvitingId(null);
    }
  }

  function openConsultantModal(th: TherapistItem, emailNotice?: string) {
    setFocusEmailNotice(emailNotice ?? null);
    setConsultantDraft({
      displayName: th.displayName || '',
      email: th.email || '',
      phone: th.phone || '',
      bio: th.bio || '',
      specialtiesText: (th.specialties ?? []).join(', '),
      isConsultant: Boolean(th.isConsultant),
      consultationChannels:
        Array.isArray(th.consultationChannels) && th.consultationChannels.length > 0
          ? (th.consultationChannels.filter((c) => ['CHAT', 'VOICE', 'VIDEO'].includes(c)) as Array<'CHAT' | 'VOICE' | 'VIDEO'>)
          : ['VIDEO', 'CHAT'],
      languagesText: (th.languages ?? []).join(', ') || 'English',
      consultantBio: th.consultantBio || '',
      consultantPhotoUrl: th.consultantPhotoUrl || '',
      qualifiedServiceIds: (th.qualifiedServices ?? []).map((qs) => qs.service.id),
      acceptingWalkIns: Boolean(th.acceptingWalkIns),
    });
    setConsultantTherapist(th);
  }

  function toggleEditQualifiedService(serviceId: string) {
    setConsultantDraft((prev) => ({
      ...prev,
      qualifiedServiceIds: prev.qualifiedServiceIds.includes(serviceId)
        ? prev.qualifiedServiceIds.filter((id) => id !== serviceId)
        : [...prev.qualifiedServiceIds, serviceId],
    }));
  }

  async function saveConsultantProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!consultantTherapist) return;
    if (consultantDraft.displayName.trim().length < 2) {
      toast.error('Display name must be at least 2 characters.');
      return;
    }
    if (consultantDraft.isConsultant && consultantDraft.consultationChannels.length === 0) {
      toast.error('Select at least one consultation format (Chat, Voice, or Video).');
      return;
    }
    setSaving(true);
    const specialties = consultantDraft.specialtiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const languages = consultantDraft.languagesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const nextPhotoUrl = consultantDraft.consultantPhotoUrl.trim() || null;
    const prevPhotoUrl = consultantTherapist.consultantPhotoUrl?.trim() || null;
    const res = await provider.spa.mutateSetup('therapists', 'PATCH', {
      id: consultantTherapist.id,
      displayName: consultantDraft.displayName.trim(),
      email: consultantDraft.email.trim() || null,
      phone: consultantDraft.phone.trim() || null,
      bio: consultantDraft.bio.trim() || null,
      specialties,
      isConsultant: consultantDraft.isConsultant,
      consultationChannels: consultantDraft.isConsultant ? consultantDraft.consultationChannels : [],
      languages,
      consultantBio: consultantDraft.consultantBio.trim() || null,
      ...(nextPhotoUrl !== prevPhotoUrl ? { consultantPhotoUrl: nextPhotoUrl } : {}),
      qualifiedServiceIds: consultantDraft.qualifiedServiceIds,
      acceptingWalkIns: consultantDraft.acceptingWalkIns,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Profile updated for ${consultantDraft.displayName.trim()}`);
    setConsultantTherapist(null);
    setFocusEmailNotice(null);
    await loadData();
  }

  async function toggleWalkIns(therapist: TherapistItem) {
    const res = await provider.spa.mutateSetup('therapists', 'PATCH', {
      id: therapist.id,
      acceptingWalkIns: !therapist.acceptingWalkIns,
    });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    await loadData();
  }

  const [sackTarget, setSackTarget] = useState<TherapistItem | null>(null);
  const [sacking, setSacking] = useState(false);

  async function confirmSackTherapist() {
    if (!sackTarget) return;
    setSacking(true);
    const res = await provider.spa.mutateSetup('therapists', 'DELETE', {
      id: sackTarget.id,
    });
    setSacking(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const payload = res.data as { message?: string } | null;
    toast.success(payload?.message || `${sackTarget.displayName} has been sacked and removed.`);
    setSackTarget(null);
    await loadData();
  }

  function openScheduleModal(th: TherapistItem) {
    const baseShifts: ShiftRow[] = WEEKDAY_LABELS.map((_, day) => {
      const existing = th.schedules?.find((s) => s.dayOfWeek === day);
      return existing
        ? { ...existing }
        : { dayOfWeek: day, startTime: '09:00', endTime: '18:00', isWorking: day !== 0 };
    });
    setShiftDraft(baseShifts);
    setScheduleTherapist(th);
  }

  async function saveTherapistShifts(e: React.FormEvent) {
    e.preventDefault();
    if (!scheduleTherapist) return;
    setSaving(true);
    const res = await provider.spa.mutateSetup('therapists/schedules', 'POST', {
      therapistId: scheduleTherapist.id,
      shifts: shiftDraft,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Weekly shift roster updated for ${scheduleTherapist.displayName}`);
    await loadData();
    setScheduleTherapist(null);
  }

  async function addTherapistLeave(e: React.FormEvent) {
    e.preventDefault();
    if (!scheduleTherapist || !leaveForm.startsAt || !leaveForm.endsAt) return;
    setSaving(true);
    const res = await provider.spa.mutateSetup('therapists/schedules', 'PUT', {
      therapistId: scheduleTherapist.id,
      leaveType: leaveForm.leaveType,
      startsAt: new Date(leaveForm.startsAt).toISOString(),
      endsAt: new Date(leaveForm.endsAt).toISOString(),
      reason: leaveForm.reason || null,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Leave block recorded');
    setLeaveForm({ leaveType: 'OFF', startsAt: '', endsAt: '', reason: '' });
    await loadData();
  }

  async function cancelLeave(leaveId: string) {
    const res = await provider.spa.mutateSetup(
      `therapists/schedules?id=${encodeURIComponent(leaveId)}`,
      'DELETE',
    );
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Leave block cancelled');
    await loadData();
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Specialists & Rosters"
        title="Therapists & Practitioners"
        description="Configure specialist profiles, qualified treatments, compensation, weekly shift rosters, leave dates, and virtual consultants."
        actions={
          <button
            type="button"
            onClick={() => openCreateModal(false)}
            disabled={!locationId}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Add Practitioner
          </button>
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SpaKpiCard
          label="Total Team"
          value={therapists.length}
          sublabel="Active practitioners"
          icon={Users}
          tone="rose"
        />
        <SpaKpiCard
          label="Virtual Consultants"
          value={consultantCount}
          sublabel="Chat, Voice & Video"
          icon={Video}
          tone="sky"
        />
        <SpaKpiCard
          label="Walk-Ins Open"
          value={walkInCount}
          sublabel="Ready for same-day booking"
          icon={UserCheck}
          tone="teal"
        />
        <SpaKpiCard
          label="Service Qualifications"
          value={qualifiedTotal}
          sublabel="Assigned skills across team"
          icon={Sparkles}
          tone="gold"
        />
      </div>

      {/* Search & Filter Bar */}
      <div className="w-full min-w-0 space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-3.5 sm:p-4">
        <div className="relative min-w-0">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, specialty, language, or qualified service…"
            className="h-9 w-full min-w-0 rounded-xl border border-white/[0.09] bg-[#08111e] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/50"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: 'ALL', label: `All (${therapists.length})` },
              { key: 'CONSULTANTS', label: `Consultants (${consultantCount})` },
              { key: 'WALK_INS', label: `Walk-Ins Open (${walkInCount})` },
              { key: 'BY_APPOINTMENT', label: `By Appointment (${therapists.length - walkInCount})` },
            ] as Array<{ key: TeamFilter; label: string }>
          ).map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={() => setTeamFilter(pill.key)}
              className={cn(
                'rounded-full border px-3 py-1 text-[11px] font-semibold transition',
                teamFilter === pill.key
                  ? pill.key === 'CONSULTANTS'
                    ? 'border-sky-400/45 bg-sky-500/20 text-sky-200'
                    : 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f0c0ca]'
                  : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white',
              )}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {/* Team Directory */}
      <div className="w-full min-w-0 overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 sm:p-5">
        {loading ? (
          <div className="space-y-3 py-2 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 rounded-xl border border-white/[0.06] bg-[#08111e]" />
            ))}
          </div>
        ) : therapists.length === 0 ? (
          <SpaEmptyState
            icon={UserCheck}
            title="No therapists or practitioners yet"
            description="Add your spa therapists, hair stylists, barbers, nail technicians, or virtual consultants to start assigning bookings."
            action={
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openCreateModal(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Practitioner
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
                >
                  <Video className="h-3.5 w-3.5" />
                  Add Virtual Consultant
                </button>
              </div>
            }
          />
        ) : filteredTherapists.length === 0 ? (
          <SpaEmptyState
            compact
            icon={Search}
            title="No practitioners match your search"
            description="Clear your search or switch back to All."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setTeamFilter('ALL');
                }}
                className="rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/[0.1]"
              >
                Reset Filters
              </button>
            }
          />
        ) : (
          <div className="space-y-3">
            {filteredTherapists.map((th) => {
              const initials = th.displayName
                .trim()
                .split(/\s+/)
                .map((p) => p[0])
                .join('')
                .slice(0, 2)
                .toUpperCase();
              return (
                <div
                  key={th.id}
                  className="flex w-full min-w-0 flex-col gap-3.5 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 transition hover:border-white/[0.14] sm:p-4 lg:flex-row lg:items-start lg:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    {th.consultantPhotoUrl && !brokenPhotoIds[th.id] ? (
                      <img
                        src={th.consultantPhotoUrl}
                        alt={th.displayName}
                        onError={() => setBrokenPhotoIds((prev) => ({ ...prev, [th.id]: true }))}
                        className="h-12 w-12 shrink-0 rounded-full object-cover object-top ring-1 ring-[#d894a3]/40 sm:h-14 sm:w-14"
                      />
                    ) : (
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#d894a3]/15 text-xs font-bold text-[#e5aeb9] sm:h-14 sm:w-14 sm:text-sm">
                        {initials}
                      </span>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="break-words text-sm font-semibold text-white">{th.displayName}</p>
                        <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                          {th.compensationType === 'SALARY_ONLY'
                            ? `Salary ₦${Number(th.monthlySalary ?? 0).toLocaleString()}/mo`
                            : th.compensationType === 'SALARY_PLUS_COMMISSION'
                              ? `₦${Number(th.monthlySalary ?? 0).toLocaleString()}/mo + ${th.defaultCommissionPercent ?? 'Rule'}%`
                              : `${th.defaultCommissionPercent != null ? `${th.defaultCommissionPercent}% ` : ''}Commission`}
                        </span>
                        {th.isConsultant && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
                            <Video className="h-2.5 w-2.5" />
                            Consultant{(th.consultationChannels?.length ?? 0) > 0 ? ` · ${th.consultationChannels!.join('/')}` : ''}
                          </span>
                        )}
                        {th.isConsultant && Number(th.consultantRatingCount || 0) > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-300">
                            <Star className="h-2.5 w-2.5 fill-amber-300" />
                            {Number(th.consultantRatingAvg || 0).toFixed(1)} ({th.consultantRatingCount})
                          </span>
                        )}
                      </div>

                      <p className="break-words text-xs text-slate-400">
                        {th.specialties.length ? th.specialties.join(' · ') : 'General Wellness'}
                      </p>

                      {(th.phone || th.email || (th.languages?.length ?? 0) > 0) && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                          {th.phone && (
                            <span className="inline-flex items-center gap-1 break-all">
                              <Phone className="h-3 w-3 shrink-0" /> {th.phone}
                            </span>
                          )}
                          {th.email && (
                            <span className="inline-flex items-center gap-1 break-all">
                              <Mail className="h-3 w-3 shrink-0" /> {th.email}
                            </span>
                          )}
                          {(th.languages?.length ?? 0) > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <Globe className="h-3 w-3 shrink-0" /> {th.languages!.join(', ')}
                            </span>
                          )}
                        </div>
                      )}

                      {(th.bio || th.consultantBio) && (
                        <p className="line-clamp-2 break-words pt-0.5 text-[11px] leading-relaxed text-slate-300">
                          {th.bio || th.consultantBio}
                        </p>
                      )}

                      {th.qualifiedServices.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {th.qualifiedServices.map((qs) => (
                            <span
                              key={qs.service.id}
                              className="rounded-md border border-white/[0.06] bg-white/[0.04] px-2 py-0.5 text-[10px] text-slate-300"
                            >
                              {qs.service.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex w-full flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5 lg:w-auto lg:shrink-0 lg:justify-end lg:border-t-0 lg:pt-0">
                    <button
                      type="button"
                      onClick={() => openConsultantModal(th)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#d894a3]/35 bg-[#d894a3]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#f0c0ca] transition hover:bg-[#d894a3]/20"
                    >
                      <Pencil className="h-3 w-3" />
                      Edit Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => openScheduleModal(th)}
                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
                    >
                      <CalendarClock className="h-3 w-3" />
                      Shifts &amp; Leave
                    </button>
                    {th.email && (
                      <button
                        type="button"
                        disabled={invitingId === th.id}
                        onClick={() => void sendTherapistInvite(th)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-50"
                        title={`Send login password setup link to ${th.email}`}
                      >
                        <Mail className="h-3 w-3" />
                        {invitingId === th.id ? 'Sending…' : 'Send Invite'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void toggleWalkIns(th)}
                      className={cn(
                        'rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition',
                        th.acceptingWalkIns
                          ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                          : 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20',
                      )}
                    >
                      {th.acceptingWalkIns ? 'Walk-ins Open' : 'By Appointment'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSackTarget(th)}
                      aria-label={`Sack ${th.displayName}`}
                      title={`Sack & remove ${th.displayName} from this property & organization`}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3 w-3" />
                      Sack
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Sack / Remove Therapist Confirmation Modal */}
      <SpaModal
        open={Boolean(sackTarget)}
        onOpenChange={(open) => {
          if (!open && !sacking) setSackTarget(null);
        }}
        eyebrow="Termination & Access Removal"
        title={sackTarget ? `Sack "${sackTarget.displayName}"?` : 'Sack Therapist'}
        subtitle="This immediately removes the therapist from this property and revokes their organization access if they have no other branch assigned."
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
              onClick={() => void confirmSackTherapist()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {sacking ? 'Removing…' : 'Sack & Remove'}
            </button>
          </div>
        }
      >
        <div className="space-y-2 rounded-xl border border-rose-500/30 bg-rose-500/[0.08] p-3.5 text-xs leading-relaxed text-rose-100/90">
          <p>• Immediately revokes their role, property access, and (if no other branch remains) organization membership &amp; POS PIN.</p>
          <p>• Unassigns them from upcoming pending/confirmed appointments so Reception is notified to assign another therapist.</p>
          <p>• Permanently deletes the therapist profile, or safely archives it if they have completed past bookings/commissions.</p>
        </div>
      </SpaModal>

      {/* Add Practitioner Popup Modal */}
      <SpaModal
        open={createModalOpen}
        onOpenChange={setCreateModalOpen}
        eyebrow="New Team Member"
        title="Add Therapist or Practitioner"
        subtitle="Add spa therapists, hair stylists, barbers, nail technicians, aesthetics pros, or virtual consultants."
        maxWidth="max-w-2xl"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateModalOpen(false)}
              className="rounded-xl border border-white/[0.11] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="add-practitioner-form"
              disabled={saving || !locationId}
              className="rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-5 py-2 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Practitioner'}
            </button>
          </div>
        }
      >
        <form id="add-practitioner-form" onSubmit={handleCreateTherapist} className="space-y-4">
          {/* 1. Basic Identity */}
          <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              1. Basic Details
            </span>
            {linkableStaff.length > 0 && (
              <div className="rounded-xl border border-teal-500/25 bg-teal-500/[0.07] p-3">
                <label className="mb-1 block text-xs font-semibold text-teal-200">
                  Link Existing Staff (Dual Role — optional)
                </label>
                <SpaSelect
                  value={selectedStaffId}
                  onValueChange={(id) => {
                    setSelectedStaffId(id);
                    const picked = linkableStaff.find((s) => s.id === id);
                    if (picked) {
                      setForm((prev) => ({
                        ...prev,
                        displayName: picked.fullName,
                        email: picked.email || '',
                        phone: picked.phone || '',
                      }));
                    }
                  }}
                  placeholder="Create new therapist account"
                  searchPlaceholder="Search staff…"
                  aria-label="Link existing staff"
                  options={[
                    { value: '', label: 'Create new therapist account' },
                    ...linkableStaff.map((s) => ({
                      value: s.id,
                      label: s.fullName,
                      description: [
                        s.position ? s.position.replace(/_/g, ' ') : null,
                        s.email || null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || undefined,
                    })),
                  ]}
                />
                <p className="mt-1.5 text-[11px] leading-snug text-teal-100/80">
                  {selectedStaffId
                    ? 'Dual-role enabled: keeps their existing Receptionist / POS role and adds Therapist Workspace to their Switch Workspace menu (same login, no duplicate email).'
                    : 'Already on staff as a Receptionist or Cashier? Pick them here instead of creating a second email.'}
                </p>
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Full Name *</label>
              <input
                required
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                placeholder="e.g. Amaka Okafor"
                className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Email (optional)</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="amaka@spa.com"
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Phone (optional)</label>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="0800 000 0000"
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Specialties (comma-separated)</label>
              <input
                value={form.specialtiesText}
                onChange={(e) => setForm({ ...form, specialtiesText: e.target.value })}
                placeholder="Deep Tissue, Facials, Nails, Fade Cuts…"
                className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
              />
            </div>
          </div>

          {/* 2. Public Portal Profile */}
          <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              2. Public Portal Profile
            </span>
            <SpaImageInput
              label="Portrait Photo (shown in Customer Portal)"
              value={form.consultantPhotoUrl}
              onChange={(url) => setForm({ ...form, consultantPhotoUrl: url })}
            />
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Bio &amp; Experience</label>
              <textarea
                rows={2}
                value={form.bio}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
                placeholder="e.g. 8 years experience in deep tissue & sports recovery…"
                className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Languages (comma-separated)</label>
              <input
                value={form.languagesText}
                onChange={(e) => setForm({ ...form, languagesText: e.target.value })}
                placeholder="English, French, Yoruba"
                className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
              />
            </div>
          </div>

          {/* 3. Compensation */}
          <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              3. Compensation Structure
            </span>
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
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {form.compensationType !== 'COMMISSION_ONLY' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Monthly Base Salary (₦)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.monthlySalary}
                    onChange={(e) => setForm({ ...form, monthlySalary: Number(e.target.value) })}
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
              )}
              {form.compensationType !== 'SALARY_ONLY' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Default Commission (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={form.defaultCommissionPercent}
                    onChange={(e) => setForm({ ...form, defaultCommissionPercent: Number(e.target.value) })}
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
                  />
                </div>
              )}
            </div>
          </div>

          {/* 4. Qualifications & Virtual Consultations */}
          <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              4. Services &amp; Availability
            </span>

            {services.length > 0 && (
              <div>
                <label className="mb-2 block text-xs font-medium text-slate-300">Qualified Services</label>
                <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                  {services.map((svc) => {
                    const selected = form.qualifiedServiceIds.includes(svc.id);
                    return (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() => toggleQualifiedService(svc.id)}
                        className={cn(
                          'rounded-lg border px-2.5 py-1 text-xs transition',
                          selected
                            ? 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f0c0ca]'
                            : 'border-white/[0.09] bg-[#08111e] text-slate-400 hover:text-white',
                        )}
                      >
                        {svc.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={form.acceptingWalkIns}
                onChange={(e) => setForm({ ...form, acceptingWalkIns: e.target.checked })}
                className="accent-[#d894a3]"
              />
              Accepting walk-in appointments
            </label>

            <div className="space-y-3 rounded-xl border border-sky-400/25 bg-sky-500/[0.06] p-3.5">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-sky-200">
                <input
                  type="checkbox"
                  checked={form.isConsultant}
                  onChange={(e) => setForm({ ...form, isConsultant: e.target.checked })}
                  className="accent-sky-400"
                />
                Enable as Virtual Consultant
              </label>
              {form.isConsultant && (
                <div className="space-y-2.5 pt-1">
                  <div>
                    <span className="mb-1.5 block text-[11px] text-slate-300">Consultation Formats *</span>
                    <div className="flex flex-wrap gap-1.5">
                      {CONSULT_CHANNELS.map((ch) => {
                        const active = form.consultationChannels.includes(ch);
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                consultationChannels: active
                                  ? prev.consultationChannels.filter((c) => c !== ch)
                                  : [...prev.consultationChannels, ch],
                              }))
                            }
                            className={cn(
                              'rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition',
                              active
                                ? 'border-sky-400/50 bg-sky-500/20 text-sky-100'
                                : 'border-white/[0.09] bg-[#08111e] text-slate-400 hover:text-white',
                            )}
                          >
                            {ch === 'CHAT' ? 'Chat' : ch === 'VOICE' ? 'Voice' : 'Video'}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-300">Consultant Advisory Bio (optional)</label>
                    <textarea
                      rows={2}
                      value={form.consultantBio}
                      onChange={(e) => setForm({ ...form, consultantBio: e.target.value })}
                      placeholder="Clinical background, skincare focus, or holistic approach…"
                      className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-sky-400/50"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </form>
      </SpaModal>

      {/* Shifts & Leave Popup Modal */}
      <SpaModal
        open={Boolean(scheduleTherapist)}
        onOpenChange={(open) => {
          if (!open) setScheduleTherapist(null);
        }}
        eyebrow="Roster & Availability"
        title={scheduleTherapist ? `Shifts & Leave — ${scheduleTherapist.displayName}` : 'Shifts & Leave'}
        subtitle="Enforced automatically by the Intelligent Appointment Scheduler."
        maxWidth="max-w-2xl"
      >
        {scheduleTherapist && (
          <div className="space-y-5">
            <form onSubmit={saveTherapistShifts} className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">Weekly Work Roster</h3>
              <div className="space-y-2">
                {shiftDraft.map((row) => (
                  <div
                    key={row.dayOfWeek}
                    className="grid grid-cols-2 items-center gap-2 rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2.5 text-xs sm:grid-cols-[105px_92px_1fr_1fr]"
                  >
                    <span className="font-medium text-white">{WEEKDAY_LABELS[row.dayOfWeek]}</span>
                    <label className="flex cursor-pointer items-center justify-end gap-1.5 text-slate-300 sm:justify-start">
                      <input
                        type="checkbox"
                        checked={row.isWorking}
                        onChange={(e) =>
                          setShiftDraft((prev) =>
                            prev.map((s) => (s.dayOfWeek === row.dayOfWeek ? { ...s, isWorking: e.target.checked } : s)),
                          )
                        }
                        className="accent-teal-400"
                      />
                      On Shift
                    </label>
                    <input
                      type="time"
                      disabled={!row.isWorking}
                      value={row.startTime}
                      onChange={(e) =>
                        setShiftDraft((prev) =>
                          prev.map((s) => (s.dayOfWeek === row.dayOfWeek ? { ...s, startTime: e.target.value } : s)),
                        )
                      }
                      className="min-w-0 rounded-lg border border-white/[0.11] bg-[#08111e] px-2 py-1.5 text-slate-100 disabled:opacity-40"
                    />
                    <input
                      type="time"
                      disabled={!row.isWorking}
                      value={row.endTime}
                      onChange={(e) =>
                        setShiftDraft((prev) =>
                          prev.map((s) => (s.dayOfWeek === row.dayOfWeek ? { ...s, endTime: e.target.value } : s)),
                        )
                      }
                      className="min-w-0 rounded-lg border border-white/[0.11] bg-[#08111e] px-2 py-1.5 text-slate-100 disabled:opacity-40"
                    />
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-teal-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save Weekly Shifts'}
                </button>
              </div>
            </form>

            <form onSubmit={addTherapistLeave} className="space-y-3 border-t border-white/[0.08] pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">Schedule Leave / Time Off</h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <SpaSelect
                  size="sm"
                  value={leaveForm.leaveType}
                  onValueChange={(val) => setLeaveForm((f) => ({ ...f, leaveType: val as any }))}
                  options={LEAVE_TYPE_OPTIONS}
                  searchable={false}
                  aria-label="Leave type"
                />
                <input
                  type="text"
                  value={leaveForm.reason}
                  onChange={(e) => setLeaveForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="Reason (optional)"
                  className="h-9 min-w-0 rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 text-xs text-white placeholder:text-slate-500"
                />
                <input
                  type="datetime-local"
                  required
                  value={leaveForm.startsAt}
                  onChange={(e) => setLeaveForm((f) => ({ ...f, startsAt: e.target.value }))}
                  className="h-9 min-w-0 rounded-xl border border-white/[0.11] bg-[#0c1624] px-2.5 text-xs text-white"
                />
                <input
                  type="datetime-local"
                  required
                  value={leaveForm.endsAt}
                  onChange={(e) => setLeaveForm((f) => ({ ...f, endsAt: e.target.value }))}
                  className="h-9 min-w-0 rounded-xl border border-white/[0.11] bg-[#0c1624] px-2.5 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-xl bg-rose-500 py-2 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50 sm:w-auto sm:px-4"
              >
                Add Leave Block
              </button>

              {(scheduleTherapist.leaves ?? []).filter((l) => l.status === 'APPROVED').length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {(scheduleTherapist.leaves ?? [])
                    .filter((l) => l.status === 'APPROVED')
                    .map((lv) => (
                      <div
                        key={lv.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-xs"
                      >
                        <span className="min-w-0 break-words text-slate-200">
                          <strong>{lv.leaveType}</strong>: {new Date(lv.startsAt).toLocaleString()} →{' '}
                          {new Date(lv.endsAt).toLocaleString()}
                        </span>
                        <button
                          type="button"
                          onClick={() => void cancelLeave(lv.id)}
                          className="shrink-0 text-rose-400 hover:text-rose-300"
                          title="Cancel leave"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </form>
          </div>
        )}
      </SpaModal>

      {/* Public Profile / Consultant Popup Modal */}
      <SpaModal
        open={Boolean(consultantTherapist)}
        onOpenChange={(open) => {
          if (!open) {
            setConsultantTherapist(null);
            setFocusEmailNotice(null);
          }
        }}
        eyebrow="Specialist Profile"
        title={consultantTherapist ? consultantTherapist.displayName : 'Edit Profile'}
        subtitle="Shown on specialist cards across your customer portal, booking flow, and consultations page."
        maxWidth="max-w-lg"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setConsultantTherapist(null);
                setFocusEmailNotice(null);
              }}
              className="rounded-xl border border-white/[0.11] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-profile-form"
              disabled={saving}
              className="rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-5 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Profile'}
            </button>
          </div>
        }
      >
        <form id="edit-profile-form" onSubmit={saveConsultantProfile} className="space-y-4">
          {focusEmailNotice && (
            <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100">
              {focusEmailNotice}
            </div>
          )}

          <SpaImageInput
            label="Portrait Photo"
            value={consultantDraft.consultantPhotoUrl}
            onChange={(url) => setConsultantDraft((d) => ({ ...d, consultantPhotoUrl: url }))}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-300">Display Name *</label>
              <input
                required
                value={consultantDraft.displayName}
                onChange={(e) => setConsultantDraft((d) => ({ ...d, displayName: e.target.value }))}
                placeholder="e.g. Amara Okafor"
                className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#0c1624] px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Email (login &amp; invite)
              </label>
              <input
                type="email"
                autoFocus={Boolean(focusEmailNotice)}
                value={consultantDraft.email}
                onChange={(e) => {
                  setConsultantDraft((d) => ({ ...d, email: e.target.value }));
                  if (focusEmailNotice) setFocusEmailNotice(null);
                }}
                placeholder="practitioner@yourspa.com"
                className={cn(
                  'h-10 w-full rounded-xl border bg-[#0c1624] px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60',
                  focusEmailNotice ? 'border-amber-400/70 ring-1 ring-amber-400/40' : 'border-white/[0.1]',
                )}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Phone</label>
              <input
                value={consultantDraft.phone}
                onChange={(e) => setConsultantDraft((d) => ({ ...d, phone: e.target.value }))}
                placeholder="+234 800 000 0000"
                className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#0c1624] px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Bio &amp; Experience
            </label>
            <textarea
              rows={3}
              value={consultantDraft.bio}
              onChange={(e) => setConsultantDraft((d) => ({ ...d, bio: e.target.value }))}
              placeholder="e.g. 8 years experience in deep tissue & sports recovery…"
              className="w-full rounded-xl border border-white/[0.1] bg-[#0c1624] px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Specialties (comma-separated)</label>
            <input
              value={consultantDraft.specialtiesText}
              onChange={(e) => setConsultantDraft((d) => ({ ...d, specialtiesText: e.target.value }))}
              placeholder="Deep Tissue, Swedish, Aromatherapy"
              className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#0c1624] px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Languages (comma-separated)</label>
            <input
              value={consultantDraft.languagesText}
              onChange={(e) => setConsultantDraft((d) => ({ ...d, languagesText: e.target.value }))}
              placeholder="English, French, Yoruba"
              className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#0c1624] px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
            />
          </div>

          <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0c1624]/80 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-300">
                Services &amp; Availability
              </span>
              {consultantTherapist && (
                <button
                  type="button"
                  onClick={() => {
                    const target = consultantTherapist;
                    setConsultantTherapist(null);
                    openScheduleModal(target);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-300 hover:text-cyan-200"
                >
                  <CalendarClock className="h-3 w-3" />
                  Weekly Shifts &amp; Leave
                </button>
              )}
            </div>

            {services.length > 0 ? (
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-300">
                    Qualified Services ({consultantDraft.qualifiedServiceIds.length}/{services.length})
                  </label>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setConsultantDraft((d) => ({
                          ...d,
                          qualifiedServiceIds: services.map((s) => s.id),
                        }))
                      }
                      className="text-slate-400 hover:text-white"
                    >
                      Select all
                    </button>
                    <span className="text-slate-600">·</span>
                    <button
                      type="button"
                      onClick={() => setConsultantDraft((d) => ({ ...d, qualifiedServiceIds: [] }))}
                      className="text-slate-400 hover:text-white"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                  {services.map((svc) => {
                    const selected = consultantDraft.qualifiedServiceIds.includes(svc.id);
                    return (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() => toggleEditQualifiedService(svc.id)}
                        className={cn(
                          'rounded-lg border px-2.5 py-1 text-xs transition',
                          selected
                            ? 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f0c0ca]'
                            : 'border-white/[0.09] bg-[#08111e] text-slate-400 hover:text-white',
                        )}
                      >
                        {svc.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">No Spa services configured yet.</p>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={consultantDraft.acceptingWalkIns}
                onChange={(e) => setConsultantDraft((d) => ({ ...d, acceptingWalkIns: e.target.checked }))}
                className="accent-[#d894a3]"
              />
              Accepting walk-in appointments
            </label>
          </div>

          <div className="space-y-3 rounded-xl border border-sky-400/25 bg-sky-500/[0.06] p-3.5">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-sky-200">
              <input
                type="checkbox"
                checked={consultantDraft.isConsultant}
                onChange={(e) => setConsultantDraft((d) => ({ ...d, isConsultant: e.target.checked }))}
                className="accent-sky-400"
              />
              Available for Virtual Consultations
            </label>

            {consultantDraft.isConsultant && (
              <>
                <div>
                  <span className="mb-1.5 block text-[11px] text-slate-300">Consultation Formats *</span>
                  <div className="flex flex-wrap gap-2">
                    {CONSULT_CHANNELS.map((ch) => {
                      const active = consultantDraft.consultationChannels.includes(ch);
                      return (
                        <button
                          key={ch}
                          type="button"
                          onClick={() =>
                            setConsultantDraft((d) => ({
                              ...d,
                              consultationChannels: active
                                ? d.consultationChannels.filter((c) => c !== ch)
                                : [...d.consultationChannels, ch],
                            }))
                          }
                          className={cn(
                            'rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
                            active
                              ? 'border-sky-400/50 bg-sky-500/20 text-sky-100'
                              : 'border-white/[0.09] bg-[#08111e] text-slate-400 hover:text-white',
                          )}
                        >
                          {ch === 'CHAT' ? 'Chat' : ch === 'VOICE' ? 'Voice' : 'Video'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-slate-300">Consultant Advisory Bio (optional)</label>
                  <textarea
                    rows={3}
                    value={consultantDraft.consultantBio}
                    onChange={(e) => setConsultantDraft((d) => ({ ...d, consultantBio: e.target.value }))}
                    placeholder="Clinical certifications, skincare specialties, holistic wellness philosophy…"
                    className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-sky-400/50"
                  />
                </div>
              </>
            )}
          </div>
        </form>
      </SpaModal>
    </div>
  );
}
