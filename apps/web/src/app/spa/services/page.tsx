'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Sparkles, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { SpaImageInput } from '@/components/spa/SpaImageInput';
import { SpaPageHeader } from '@/components/spa/admin/SpaAdminPrimitives';
import { SPA_DELIVERY_MODE_LABELS, type SpaDeliveryMode } from '@/lib/spa/phase2-types';
import {
  SPA_DEPARTMENTS,
  SPA_DEPARTMENT_LABELS,
  SPA_RESOURCE_KINDS,
  SPA_RESOURCE_KIND_LABELS,
  SPA_ROOM_TYPES,
  SPA_ROOM_TYPE_LABELS,
  SPA_SERVICE_TYPES,
  SPA_SERVICE_TYPE_LABELS,
  resolveSpaDepartment,
  type SpaDepartment,
  type SpaResourceKind,
} from '@hotel-pms/types';


type Category = { id: string; name: string; sortOrder: number; isActive: boolean };
type SpaServiceItem = {
  id: string;
  name: string;
  code: string;
  description: string | null;
  treatmentType: string;
  serviceType?: string | null;
  department?: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  price: string | number;
  taxRate: string | number;
  taxTreatment: string;
  requiresRoomType: string | null;
  imageUrl?: string | null;
  supportedDeliveryModes?: string[];
  deliverySurcharges?: Partial<Record<SpaDeliveryMode, number>> | null;
  requiredTherapists?: number;
  allowPause: boolean;
  isActive: boolean;
  category: { id: string; name: string } | null;
  posProduct: { id: string; itemCode: string | null; isActive: boolean } | null;
  variants?: Array<{
    id: string;
    name: string;
    code: string;
    price: string | number;
    durationMinutes: number;
    isDefault: boolean;
    isActive: boolean;
  }>;
  addonLinks?: Array<{
    id: string;
    addonId: string;
    variantId?: string | null;
    addon: { id: string; name: string; code: string; price: string | number; durationMinutes: number };
  }>;
  resourceRequirements?: Array<{
    id: string;
    variantId?: string | null;
    addonId?: string | null;
    resourceKind: string;
    resourceId?: string | null;
    quantity: number;
    allowFallback: boolean;
  }>;
  steps?: Array<{
    id: string;
    variantId?: string | null;
    sequence: number;
    name: string;
    durationMinutes: number;
    requiresTherapist: boolean;
    holdsTherapist: boolean;
    holdsResource: boolean;
    resourceKind?: string | null;
    isActive: boolean;
  }>;
  formFields?: Array<{
    id: string;
    variantId?: string | null;
    fieldKey: string;
    label: string;
    fieldType: string;
    required: boolean;
    isSafety: boolean;
    sortOrder: number;
    isActive?: boolean;
  }>;
  consentTemplates?: Array<{
    id: string;
    variantId?: string | null;
    title: string;
    body: string;
    version: string;
    requiresSignature: boolean;
    isActive?: boolean;
  }>;
  patchTestRequiredHours?: number | null;
};

type ResourceOption = { id: string; name: string; code: string; kind: string; status: string; isActive?: boolean };

const DELIVERY_MODE_KEYS: SpaDeliveryMode[] = ['IN_SPA', 'HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE'];


export default function SpaServicesPage() {
  const { provider } = useLodgeCoreProvider();
  const [locationId, setLocationId] = useState<string>('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<SpaServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [optionsServiceId, setOptionsServiceId] = useState<string>('');
  const [savingOption, setSavingOption] = useState(false);
  const [variantForm, setVariantForm] = useState({ name: '', code: '', price: 0, durationMinutes: 60 });
  const [addonForm, setAddonForm] = useState({ name: '', code: '', price: 0, durationMinutes: 0 });
  const [resources, setResources] = useState<ResourceOption[]>([]);
  const [requirementForm, setRequirementForm] = useState({
    resourceKind: 'HAIR_CHAIR' as SpaResourceKind,
    variantId: '',
    resourceId: '',
    quantity: 1,
    allowFallback: false,
  });
  const [stepForm, setStepForm] = useState({
    name: '',
    durationMinutes: 30,
    variantId: '',
    holdsTherapist: true,
    holdsResource: true,
    requiresTherapist: true,
  });
  const [fieldForm, setFieldForm] = useState({
    fieldKey: '',
    label: '',
    fieldType: 'TEXT',
    required: false,
    isSafety: false,
    options: '',
    variantId: '',
  });
  const [consentForm, setConsentForm] = useState({
    title: '',
    body: '',
    version: '1.0',
    requiresSignature: true,
    variantId: '',
  });
  const [form, setForm] = useState({
    name: '',
    code: '',
    categoryId: '',
    department: 'SPA' as SpaDepartment,
    treatmentType: 'MASSAGE',
    durationMinutes: 60,
    bufferMinutes: 15,
    price: 35000,
    taxRate: 7.5,
    taxTreatment: 'STANDARD',
    requiresRoomType: 'SINGLE',
    imageUrl: '',
    supportedDeliveryModes: ['IN_SPA'] as SpaDeliveryMode[],
    deliverySurcharges: { HOTEL_ROOM: '', HOME_SERVICE: '', OFFICE_SERVICE: '' } as Record<string, string>,
    requiredTherapists: 1,
    description: '',
    isConsultation: false,
    consultationTier: 'STANDARD' as string,
    consultationChannels: ['CHAT'] as string[],
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await provider.spa.getCatalogAndResources();
    if (res.error) {
      toast.error(res.error);
    } else if (res.data) {
      setLocationId(res.data.defaultLocationId || '');
      setCategories(res.data.categories ?? []);
      setServices(res.data.services ?? []);
      setResources((res.data.resources ?? []) as ResourceOption[]);
    }
    setLoading(false);
  }, [provider]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId || !newCategoryName.trim()) return;
    setSaving(true);
    const res = await provider.spa.mutateSetup('services', 'POST', {
      kind: 'CATEGORY',
      spaLocationId: locationId,
      name: newCategoryName.trim(),
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setNewCategoryName('');
    toast.success('Category created');
    await loadData();
  }

  function toggleDeliveryMode(mode: SpaDeliveryMode) {
    setForm((prev) => {
      const exists = prev.supportedDeliveryModes.includes(mode);
      const next = exists
        ? prev.supportedDeliveryModes.filter((m) => m !== mode)
        : [...prev.supportedDeliveryModes, mode];
      return { ...prev, supportedDeliveryModes: next.length > 0 ? next : ['IN_SPA'] };
    });
  }

  async function handleCreateService(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) return;
    setSaving(true);
    const surchargePayload: Record<string, number> = {};
    for (const mode of ['HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE'] as const) {
      const raw = form.deliverySurcharges[mode];
      if (raw !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0) {
        surchargePayload[mode] = Number(raw);
      }
    }
    const res = await provider.spa.mutateSetup('services', 'POST', {
      kind: 'SERVICE',
      spaLocationId: locationId,
      categoryId: form.categoryId || null,
      name: form.name,
      code: form.code,
      description: form.description || null,
      department: form.department,
      serviceType: form.treatmentType,
      treatmentType: form.treatmentType,
      durationMinutes: Number(form.durationMinutes),
      bufferMinutes: Number(form.bufferMinutes),
      price: Number(form.price),
      taxRate: Number(form.taxRate),
      taxTreatment: form.taxTreatment,
      requiresRoomType: form.requiresRoomType || null,
      imageUrl: form.imageUrl.trim() || null,
      supportedDeliveryModes: form.supportedDeliveryModes,
      deliverySurcharges: Object.keys(surchargePayload).length > 0 ? surchargePayload : null,
      requiredTherapists: Number(form.requiredTherapists || 1),
      allowPause: true,
      isConsultation: form.isConsultation,
      consultationTier: form.isConsultation ? form.consultationTier : 'STANDARD',
      consultationChannels: form.isConsultation ? form.consultationChannels : [],
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Treatment added & synced with Spa POS');
    setForm((prev) => ({ ...prev, name: '', code: '', description: '', imageUrl: '', requiredTherapists: 1 }));
    await loadData();
  }

  async function createVariant(serviceId: string) {
    if (!variantForm.name.trim() || !variantForm.code.trim()) return;
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/variants`, 'POST', {
      name: variantForm.name.trim(),
      code: variantForm.code.trim(),
      price: Number(variantForm.price),
      durationMinutes: Number(variantForm.durationMinutes),
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Variant added');
    setVariantForm({ name: '', code: '', price: 0, durationMinutes: 60 });
    await loadData();
  }

  async function saveResourceRequirements(
    svc: SpaServiceItem,
    nextRequirements: Array<{
      variantId?: string | null;
      addonId?: string | null;
      resourceKind: string;
      resourceId?: string | null;
      quantity: number;
      allowFallback: boolean;
    }>,
  ) {
    setSavingOption(true);
    const res = await provider.spa.mutateSetup('services', 'PATCH', {
      id: svc.id,
      resourceRequirements: nextRequirements.map((req) => ({
        variantId: req.variantId ?? null,
        addonId: req.addonId ?? null,
        resourceKind: req.resourceKind,
        resourceId: req.resourceId ?? null,
        quantity: Number(req.quantity || 1),
        allowFallback: Boolean(req.allowFallback),
      })),
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Resource requirements saved');
    setRequirementForm({ resourceKind: 'HAIR_CHAIR', variantId: '', resourceId: '', quantity: 1, allowFallback: false });
    await loadData();
  }

  async function createStep(serviceId: string) {
    if (!stepForm.name.trim()) return;
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/steps`, 'POST', {
      name: stepForm.name.trim(),
      durationMinutes: Number(stepForm.durationMinutes || 0),
      variantId: stepForm.variantId || null,
      requiresTherapist: stepForm.requiresTherapist,
      holdsTherapist: stepForm.holdsTherapist,
      holdsResource: stepForm.holdsResource,
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Step added');
    setStepForm({ name: '', durationMinutes: 30, variantId: '', holdsTherapist: true, holdsResource: true, requiresTherapist: true });
    await loadData();
  }

  async function deleteStep(serviceId: string, stepId: string) {
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/steps`, 'DELETE', { id: stepId });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Step removed');
    await loadData();
  }

  async function createField(serviceId: string) {
    if (!fieldForm.fieldKey.trim() || !fieldForm.label.trim()) return;
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/forms`, 'POST', {
      kind: 'FIELD',
      variantId: fieldForm.variantId || null,
      fieldKey: fieldForm.fieldKey.trim(),
      label: fieldForm.label.trim(),
      fieldType: fieldForm.fieldType,
      options: fieldForm.options
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
      required: fieldForm.required,
      isSafety: fieldForm.isSafety,
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Intake field added');
    setFieldForm({ fieldKey: '', label: '', fieldType: 'TEXT', required: false, isSafety: false, options: '', variantId: '' });
    await loadData();
  }

  async function deleteField(serviceId: string, fieldId: string) {
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/forms`, 'DELETE', { kind: 'FIELD', id: fieldId });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Intake field removed');
    await loadData();
  }

  async function createConsent(serviceId: string) {
    if (!consentForm.title.trim() || !consentForm.body.trim()) return;
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/forms`, 'POST', {
      kind: 'CONSENT',
      variantId: consentForm.variantId || null,
      title: consentForm.title.trim(),
      body: consentForm.body.trim(),
      version: consentForm.version.trim() || '1.0',
      requiresSignature: consentForm.requiresSignature,
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Consent template added');
    setConsentForm({ title: '', body: '', version: '1.0', requiresSignature: true, variantId: '' });
    await loadData();
  }

  async function deleteConsent(serviceId: string, templateId: string) {
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/forms`, 'DELETE', { kind: 'CONSENT', id: templateId });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Consent template removed');
    await loadData();
  }

  async function savePatchTest(serviceId: string, value: string) {
    setSavingOption(true);
    const res = await provider.spa.mutateSetup('services', 'PATCH', {
      id: serviceId,
      patchTestRequiredHours: value === '' ? null : Number(value),
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Patch test rule saved');
    await loadData();
  }

  async function createAddon(serviceId: string) {
    if (!addonForm.name.trim() || !addonForm.code.trim()) return;
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/add-ons`, 'POST', {
      name: addonForm.name.trim(),
      code: addonForm.code.trim(),
      price: Number(addonForm.price),
      durationMinutes: Number(addonForm.durationMinutes),
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Add-on added');
    setAddonForm({ name: '', code: '', price: 0, durationMinutes: 0 });
    await loadData();
  }

  async function toggleServiceActive(service: SpaServiceItem) {
    const res = await provider.spa.mutateSetup('services', 'PATCH', {
      id: service.id,
      isActive: !service.isActive,
    });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(service.isActive ? 'Treatment paused' : 'Treatment activated');
    await loadData();
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow="Catalogue & Pricing"
        title="Treatments & Service Catalogue"
        description="Every treatment automatically syncs a linked POS product so Reception and Spa Cashiers bill from one unified catalogue."
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_1.45fr]">
        <div className="space-y-6">
          <form
            onSubmit={handleCreateService}
            className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Plus className="h-4 w-4 text-rose-300" />
              Add Treatment / Service
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Treatment Name</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="60-Min Deep Tissue Massage"
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Code</label>
                <input
                  required
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder="DEEP-60"
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm font-mono text-white uppercase"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Category</label>
                <select
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                >
                  <option value="">Uncategorized</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Department</label>
                <select
                  value={form.department}
                  onChange={(e) => setForm((prev) => ({ ...prev, department: e.target.value as SpaDepartment }))}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                >
                  {SPA_DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {SPA_DEPARTMENT_LABELS[dept]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Service Type</label>
                <select
                  value={form.treatmentType}
                  onChange={(e) => {
                    const serviceType = e.target.value;
                    const department = resolveSpaDepartment({ serviceType });
                    setForm((prev) => ({ ...prev, treatmentType: serviceType, department }));
                  }}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                >
                  {SPA_SERVICE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {SPA_SERVICE_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Required Room Type (legacy rooms)</label>
                <select
                  value={form.requiresRoomType}
                  onChange={(e) => setForm({ ...form, requiresRoomType: e.target.value })}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                >
                  <option value="">Any Room</option>
                  {SPA_ROOM_TYPES.map((roomType) => (
                    <option key={roomType} value={roomType}>
                      {SPA_ROOM_TYPE_LABELS[roomType]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <p className="rounded-xl border border-rose-400/15 bg-rose-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-rose-200/85">
              <span className="font-semibold text-rose-100">Beauty &amp; Maintenance tip:</span>{' '}
              Use <span className="font-medium">Nails</span> (department/type) for{' '}
              <em>pedicure, manicure &amp; fixing of nails</em>, and{' '}
              <span className="font-medium">Lash &amp; Brow</span> (type) / <span className="font-medium">Beauty</span>{' '}
              (department) for <em>lash extensions &amp; brow tinting</em>. Matching keywords in the service name or
              category also route automatically to the Beauty &amp; Maintenance portal page and POS tab.
            </p>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Duration (min)</label>
                <input
                  type="number"
                  min={5}
                  max={480}
                  value={form.durationMinutes}
                  onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Turnaround (min)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={form.bufferMinutes}
                  onChange={(e) => setForm({ ...form, bufferMinutes: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Price (NGN)</label>
                <input
                  type="number"
                  min={0}
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Tax Rate (%)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  value={form.taxRate}
                  onChange={(e) => setForm({ ...form, taxRate: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Practitioners Required</label>
                <select
                  value={form.requiredTherapists}
                  onChange={(e) => setForm({ ...form, requiredTherapists: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                >
                  <option value={1}>1 Therapist (Standard)</option>
                  <option value={2}>2 Therapists (Four-Hands / Couples)</option>
                  <option value={3}>3 Therapists (VIP / Ritual Trio)</option>
                  <option value={4}>4 Therapists</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Description (optional)</label>
                <input
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Highlights for POS & online menu"
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={form.isConsultation} onChange={(e) => setForm({ ...form, isConsultation: e.target.checked })} />
              This is a virtual consultation service
            </label>
            {form.isConsultation && (
              <div>
                <label className="block text-xs text-slate-400 mb-1">Consultation Tier</label>
                <select
                  value={form.consultationTier}
                  onChange={(e) => setForm({ ...form, consultationTier: e.target.value })}
                  className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
                >
                  <option value="STANDARD">Standard (one-on-one)</option>
                  <option value="PROFESSIONAL">Professional (one-on-one, premium)</option>
                </select>
              </div>
            )}
            {form.isConsultation && (
              <div>
                <label className="block text-xs text-slate-400 mb-1">Consultation Channels</label>
                <div className="flex gap-3 text-sm text-slate-300">
                  {['CHAT', 'VOICE', 'VIDEO'].map((ch) => (
                    <label key={ch} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={form.consultationChannels.includes(ch)}
                        onChange={(e) => {
                          setForm((prev) => ({
                            ...prev,
                            consultationChannels: e.target.checked
                              ? [...prev.consultationChannels, ch]
                              : prev.consultationChannels.filter((c) => c !== ch),
                          }));
                        }}
                      />
                      {ch}
                    </label>
                  ))}
                </div>
              </div>
            )}

            <SpaImageInput
              label="Treatment Photo (shown on Spa POS & Online Store)"
              value={form.imageUrl}
              onChange={(url) => setForm((prev) => ({ ...prev, imageUrl: url }))}
            />

            <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3">
              <label className="block text-xs font-semibold text-slate-300">
                Delivery Modes &amp; Extra Callout Surcharges (Optional Override)
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                {DELIVERY_MODE_KEYS.map((mode) => {
                  const enabled = form.supportedDeliveryModes.includes(mode);
                  return (
                    <div key={mode} className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.09] bg-[#0c1624] px-2.5 py-1.5 text-xs">
                      <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={() => toggleDeliveryMode(mode)}
                          className="accent-rose-500"
                        />
                        <span>{SPA_DELIVERY_MODE_LABELS[mode]}</span>
                      </label>
                      {enabled && mode !== 'IN_SPA' && (
                        <input
                          type="number"
                          min={0}
                          placeholder="Location fee"
                          value={form.deliverySurcharges[mode] ?? ''}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              deliverySurcharges: { ...prev.deliverySurcharges, [mode]: e.target.value },
                            }))
                          }
                          className="w-24 rounded border border-white/[0.09] bg-[#08111e] px-2 py-1 text-[11px] text-white"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={saving || !locationId}
              className="w-full rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2.5 text-sm font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-50 transition"
            >
              {saving ? 'Saving…' : 'Create Treatment'}
            </button>
          </form>

          <form
            onSubmit={handleAddCategory}
            className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 flex gap-2"
          >
            <input
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="New category (e.g. Couples Rituals)"
              className="flex-1 rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
            />
            <button
              type="submit"
              disabled={saving || !newCategoryName.trim()}
              className="rounded-xl border border-white/[0.12] bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white hover:bg-white/[0.12] disabled:opacity-50"
            >
              Add Category
            </button>
          </form>
        </div>

        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-rose-300" />
              Active Menu ({services.length})
            </h2>
          </div>

          {loading ? (
            <p className="text-sm text-slate-400 py-8 text-center">Loading services…</p>
          ) : services.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">
              No treatments added yet. Create your first massage or facial on the left.
            </p>
          ) : (
            <div className="space-y-2.5">
              {services.map((svc) => (
                <div
                  key={svc.id}
                  className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-white/[0.06] bg-[#08111e] p-4"
                >
                  <div className="flex items-start gap-3">
                    {svc.imageUrl ? (
                      <img
                        src={svc.imageUrl}
                        alt={svc.name}
                        className="h-12 w-12 shrink-0 rounded-xl border border-white/[0.09] object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-[#0c1624] text-rose-300">
                        <Sparkles className="h-4 w-4" />
                      </div>
                    )}
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-white text-sm">{svc.name}</span>
                        <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[10px] font-mono text-slate-300">
                          {svc.code}
                        </span>
                        <span className="rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] text-indigo-200">
                          {SPA_DEPARTMENT_LABELS[(svc.department || 'SPA') as SpaDepartment] || svc.department}
                        </span>
                        <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] text-cyan-200">
                          {SPA_SERVICE_TYPE_LABELS[(svc.serviceType || svc.treatmentType) as keyof typeof SPA_SERVICE_TYPE_LABELS] || svc.serviceType || svc.treatmentType}
                        </span>
                        {svc.category && (
                          <span className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] text-rose-200">
                            {svc.category.name}
                          </span>
                        )}
                        {(svc.requiredTherapists ?? 1) > 1 && (
                          <span className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
                            <Users className="h-3 w-3" /> {svc.requiredTherapists} Therapists
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        {svc.durationMinutes} min (+{svc.bufferMinutes} min turnaround) ·{' '}
                        {svc.requiresRoomType || 'Any room'} · Modes:{' '}
                        {(svc.supportedDeliveryModes?.length ? svc.supportedDeliveryModes : ['IN_SPA']).join(', ')} · POS SKU:{' '}
                        <span className="font-mono text-slate-300">{svc.posProduct?.itemCode || '—'}</span>
                      </p>
                      {(svc.variants?.length ?? 0) > 0 && (
                        <p className="text-[11px] text-slate-300 mt-1">
                          Variants:{' '}
                          {(svc.variants ?? []).map((v) => `${v.name} (₦${Number(v.price).toLocaleString()}${v.isDefault ? ', default' : ''})`).join(' · ')}
                        </p>
                      )}
                      {(svc.addonLinks?.length ?? 0) > 0 && (
                        <p className="text-[11px] text-slate-300">
                          Add-ons:{' '}
                          {(svc.addonLinks ?? []).map((l) => `${l.addon.name} (+₦${Number(l.addon.price).toLocaleString()})`).join(' · ')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap justify-end">
                    <span className="text-sm font-bold text-emerald-300">
                      {(svc.variants?.length ?? 0) > 0 ? 'from ' : ''}₦{Number(svc.price).toLocaleString()}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOptionsServiceId(optionsServiceId === svc.id ? '' : svc.id)}
                      className="rounded-lg border border-white/[0.12] bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-white hover:bg-white/[0.12]"
                    >
                      Options
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleServiceActive(svc)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                        svc.isActive
                          ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-slate-600 bg-white/[0.06] text-slate-400'
                      }`}
                    >
                      {svc.isActive ? 'Active' : 'Paused'}
                    </button>
                  </div>
                  {optionsServiceId === svc.id && (
                    <div className="w-full mt-3 grid gap-3 rounded-xl border border-white/[0.07] bg-[#0c1624] p-3 sm:grid-cols-2">
                      {(() => {
                        const defaultVariant = (svc.variants ?? []).find((v) => v.isDefault) ?? (svc.variants ?? [])[0];
                        const baseDuration = Number(defaultVariant ? variantForm.durationMinutes || defaultVariant.durationMinutes : svc.durationMinutes);
                        const basePrice = Number(defaultVariant ? (variantForm.price || defaultVariant.price) : svc.price);
                        const hasAddonInput = addonForm.price > 0 || addonForm.durationMinutes > 0;
                        const totalDuration = baseDuration + (hasAddonInput ? Number(addonForm.durationMinutes) : 0);
                        const totalPrice = basePrice + (hasAddonInput ? Number(addonForm.price) : 0);
                        return (
                          <p className="text-[11px] text-slate-400 sm:col-span-2">
                            Preview: {totalDuration} min · ₦{totalPrice.toLocaleString()}
                            {defaultVariant || (svc.variants ?? []).length > 0 ? ' (default variant)' : ' (base service)'}
                            {hasAddonInput ? ' + add-on' : ''}
                          </p>
                        );
                      })()}
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-slate-200">Add Variant</p>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            value={variantForm.name}
                            onChange={(e) => setVariantForm({ ...variantForm, name: e.target.value })}
                            placeholder="Short hair"
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          />
                          <input
                            value={variantForm.code}
                            onChange={(e) => setVariantForm({ ...variantForm, code: e.target.value })}
                            placeholder="SHORT"
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs font-mono text-white uppercase"
                          />
                          <input
                            type="number"
                            min={0}
                            value={variantForm.price}
                            onChange={(e) => setVariantForm({ ...variantForm, price: Number(e.target.value) })}
                            placeholder="Price"
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          />
                          <input
                            type="number"
                            min={5}
                            value={variantForm.durationMinutes}
                            onChange={(e) => setVariantForm({ ...variantForm, durationMinutes: Number(e.target.value) })}
                            placeholder="Minutes"
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={savingOption}
                          onClick={() => createVariant(svc.id)}
                          className="w-full rounded-lg bg-rose-500 px-2 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                        >
                          Save Variant
                        </button>
                      </div>
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-slate-200">Add Add-on</p>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            value={addonForm.name}
                            onChange={(e) => setAddonForm({ ...addonForm, name: e.target.value })}
                            placeholder="Scalp treatment"
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          />
                          <input
                            value={addonForm.code}
                            onChange={(e) => setAddonForm({ ...addonForm, code: e.target.value })}
                            placeholder="SCALP"
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs font-mono text-white uppercase"
                          />
                          <input
                            type="number"
                            min={0}
                            value={addonForm.price}
                            onChange={(e) => setAddonForm({ ...addonForm, price: Number(e.target.value) })}
                            placeholder="Price"
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          />
                          <input
                            type="number"
                            min={0}
                            value={addonForm.durationMinutes}
                            onChange={(e) => setAddonForm({ ...addonForm, durationMinutes: Number(e.target.value) })}
                            placeholder="Extra minutes"
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={savingOption}
                          onClick={() => createAddon(svc.id)}
                          className="w-full rounded-lg border border-white/[0.12] bg-white/[0.06] px-2 py-1.5 text-xs font-semibold text-white hover:bg-white/[0.12] disabled:opacity-50"
                        >
                          Save Add-on
                        </button>
                      </div>
                      <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 sm:col-span-2">
                        <p className="text-xs font-semibold text-slate-200">Required Station / Resource (strict by default)</p>
                        {(svc.resourceRequirements ?? []).length === 0 ? (
                          <p className="text-[11px] text-slate-400">No resource requirement. Legacy room selection stays active.</p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {(svc.resourceRequirements ?? []).map((req) => (
                              <span key={req.id} className="inline-flex items-center gap-1 rounded-lg border border-teal-500/30 bg-teal-500/10 px-2 py-1 text-[10px] text-teal-200">
                                {SPA_RESOURCE_KIND_LABELS[req.resourceKind as SpaResourceKind] || req.resourceKind}
                                {req.variantId ? ' • variant' : ''}
                                {req.addonId ? ' • add-on' : ''}
                                {req.quantity > 1 ? ` ×${req.quantity}` : ''}
                                {req.allowFallback ? ' • fallback ok' : ''}
                                <button
                                  type="button"
                                  onClick={() =>
                                    void saveResourceRequirements(
                                      svc,
                                      (svc.resourceRequirements ?? []).filter((item) => item.id !== req.id),
                                    )
                                  }
                                  className="ml-1 text-rose-300 hover:text-rose-200"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                          <select
                            value={requirementForm.resourceKind}
                            onChange={(e) => setRequirementForm({ ...requirementForm, resourceKind: e.target.value as SpaResourceKind })}
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          >
                            {SPA_RESOURCE_KINDS.map((kind) => (
                              <option key={kind} value={kind}>
                                {SPA_RESOURCE_KIND_LABELS[kind]}
                              </option>
                            ))}
                          </select>
                          <select
                            value={requirementForm.variantId}
                            onChange={(e) => setRequirementForm({ ...requirementForm, variantId: e.target.value })}
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          >
                            <option value="">All variants</option>
                            {(svc.variants ?? []).map((variant) => (
                              <option key={variant.id} value={variant.id}>
                                {variant.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={requirementForm.resourceId}
                            onChange={(e) => setRequirementForm({ ...requirementForm, resourceId: e.target.value })}
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          >
                            <option value="">Any of kind</option>
                            {resources
                              .filter((res) => res.kind === requirementForm.resourceKind && res.isActive !== false)
                              .map((res) => (
                                <option key={res.id} value={res.id}>
                                  {res.name}
                                </option>
                              ))}
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={requirementForm.quantity}
                            onChange={(e) => setRequirementForm({ ...requirementForm, quantity: Number(e.target.value) })}
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          />
                          <button
                            type="button"
                            disabled={savingOption}
                            onClick={() =>
                              void saveResourceRequirements(svc, [
                                ...(svc.resourceRequirements ?? []).map((req) => ({
                                  variantId: req.variantId ?? null,
                                  addonId: req.addonId ?? null,
                                  resourceKind: req.resourceKind,
                                  resourceId: req.resourceId ?? null,
                                  quantity: req.quantity,
                                  allowFallback: req.allowFallback,
                                })),
                                {
                                  variantId: requirementForm.variantId || null,
                                  addonId: null,
                                  resourceKind: requirementForm.resourceKind,
                                  resourceId: requirementForm.resourceId || null,
                                  quantity: requirementForm.quantity,
                                  allowFallback: requirementForm.allowFallback,
                                },
                              ])
                            }
                            className="rounded-lg bg-teal-500 px-2 py-1.5 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                          >
                            Add Requirement
                          </button>
                        </div>
                      </div>
                      <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 sm:col-span-2">
                        <p className="text-xs font-semibold text-slate-200">Processing Steps (apply / process / finish)</p>
                        {(svc.steps ?? []).length === 0 ? (
                          <p className="text-[11px] text-slate-400">No steps. Booking uses one block for the full duration.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {(svc.steps ?? []).map((step) => (
                              <div key={step.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.09] bg-[#0c1624] px-2.5 py-1.5 text-[11px] text-slate-200">
                                <span>
                                  {step.sequence}. {step.name} · {step.durationMinutes} min ·{' '}
                                  {step.holdsTherapist ? 'holds therapist' : 'therapist free'} ·{' '}
                                  {step.holdsResource ? 'holds station' : 'station free'}
                                  {step.variantId ? ' · variant' : ''}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void deleteStep(svc.id, step.id)}
                                  className="text-rose-300 hover:text-rose-200"
                                >
                                  ×
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                          <input
                            value={stepForm.name}
                            onChange={(e) => setStepForm({ ...stepForm, name: e.target.value })}
                            placeholder="Apply colour"
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white sm:col-span-2"
                          />
                          <input
                            type="number"
                            min={1}
                            value={stepForm.durationMinutes}
                            onChange={(e) => setStepForm({ ...stepForm, durationMinutes: Number(e.target.value) })}
                            placeholder="Minutes"
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          />
                          <select
                            value={stepForm.variantId}
                            onChange={(e) => setStepForm({ ...stepForm, variantId: e.target.value })}
                            className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white"
                          >
                            <option value="">All variants</option>
                            {(svc.variants ?? []).map((variant) => (
                              <option key={variant.id} value={variant.id}>
                                {variant.name}
                              </option>
                            ))}
                          </select>
                          <label className="flex items-center gap-1 text-[10px] text-slate-300">
                            <input
                              type="checkbox"
                              checked={stepForm.holdsTherapist}
                              onChange={(e) => setStepForm({ ...stepForm, holdsTherapist: e.target.checked })}
                            />
                            Therapist
                          </label>
                          <label className="flex items-center gap-1 text-[10px] text-slate-300">
                            <input
                              type="checkbox"
                              checked={stepForm.holdsResource}
                              onChange={(e) => setStepForm({ ...stepForm, holdsResource: e.target.checked })}
                            />
                            Station
                          </label>
                          <button
                            type="button"
                            disabled={savingOption}
                            onClick={() => void createStep(svc.id)}
                            className="rounded-lg bg-indigo-500 px-2 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50 sm:col-span-2"
                          >
                            Add Step
                          </button>
                        </div>
                      </div>
                      <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 sm:col-span-2">
                        <p className="text-xs font-semibold text-slate-200">Safety Intake Fields</p>
                        {(svc.formFields ?? []).length === 0 ? (
                          <p className="text-[11px] text-slate-400">No intake fields.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {(svc.formFields ?? []).map((field) => (
                              <div key={field.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.09] bg-[#0c1624] px-2.5 py-1.5 text-[11px] text-slate-200">
                                <span>
                                  {field.label} ({field.fieldKey}) • {field.fieldType}
                                  {field.required ? ' • required' : ''}
                                  {field.isSafety ? ' • safety' : ''}
                                  {field.variantId ? ' • variant' : ''}
                                </span>
                                <button type="button" onClick={() => void deleteField(svc.id, field.id)} className="text-rose-300 hover:text-rose-200">
                                  ×
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                          <input value={fieldForm.fieldKey} onChange={(e) => setFieldForm({ ...fieldForm, fieldKey: e.target.value })} placeholder="patch_test_date" className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white sm:col-span-2" />
                          <input value={fieldForm.label} onChange={(e) => setFieldForm({ ...fieldForm, label: e.target.value })} placeholder="Patch test date" className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white sm:col-span-2" />
                          <select value={fieldForm.fieldType} onChange={(e) => setFieldForm({ ...fieldForm, fieldType: e.target.value })} className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white">
                            {['TEXT', 'TEXTAREA', 'SELECT', 'CHECKBOX', 'DATE', 'NUMBER'].map((type) => (
                              <option key={type} value={type}>{type}</option>
                            ))}
                          </select>
                          <select value={fieldForm.variantId} onChange={(e) => setFieldForm({ ...fieldForm, variantId: e.target.value })} className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white">
                            <option value="">All variants</option>
                            {(svc.variants ?? []).map((variant) => (
                              <option key={variant.id} value={variant.id}>{variant.name}</option>
                            ))}
                          </select>
                          <label className="flex items-center gap-1 text-[10px] text-slate-300">
                            <input type="checkbox" checked={fieldForm.required} onChange={(e) => setFieldForm({ ...fieldForm, required: e.target.checked })} />
                            Required
                          </label>
                          <label className="flex items-center gap-1 text-[10px] text-slate-300">
                            <input type="checkbox" checked={fieldForm.isSafety} onChange={(e) => setFieldForm({ ...fieldForm, isSafety: e.target.checked })} />
                            Safety
                          </label>
                          <input value={fieldForm.options} onChange={(e) => setFieldForm({ ...fieldForm, options: e.target.value })} placeholder="Options (comma separated)" className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white sm:col-span-6" />
                          <button type="button" disabled={savingOption} onClick={() => void createField(svc.id)} className="rounded-lg bg-sky-500 px-2 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 sm:col-span-6">
                            Add Field
                          </button>
                        </div>
                      </div>
                      <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 sm:col-span-2">
                        <p className="text-xs font-semibold text-slate-200">Consent Templates</p>
                        {(svc.consentTemplates ?? []).length === 0 ? (
                          <p className="text-[11px] text-slate-400">No consent templates.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {(svc.consentTemplates ?? []).map((template) => (
                              <div key={template.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.09] bg-[#0c1624] px-2.5 py-1.5 text-[11px] text-slate-200">
                                <span>
                                  {template.title} v{template.version} • {template.requiresSignature ? 'signature required' : 'no signature'}
                                  {template.variantId ? ' • variant' : ''}
                                </span>
                                <button type="button" onClick={() => void deleteConsent(svc.id, template.id)} className="text-rose-300 hover:text-rose-200">
                                  ×
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2">
                          <input value={consentForm.title} onChange={(e) => setConsentForm({ ...consentForm, title: e.target.value })} placeholder="Patch test consent" className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white sm:col-span-2" />
                          <textarea value={consentForm.body} onChange={(e) => setConsentForm({ ...consentForm, body: e.target.value })} placeholder="Consent body" className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white sm:col-span-2" rows={3} />
                          <input value={consentForm.version} onChange={(e) => setConsentForm({ ...consentForm, version: e.target.value })} placeholder="Version" className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white" />
                          <select value={consentForm.variantId} onChange={(e) => setConsentForm({ ...consentForm, variantId: e.target.value })} className="rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white">
                            <option value="">All variants</option>
                            {(svc.variants ?? []).map((variant) => (
                              <option key={variant.id} value={variant.id}>{variant.name}</option>
                            ))}
                          </select>
                          <label className="flex items-center gap-1 text-[10px] text-slate-300 sm:col-span-2">
                            <input type="checkbox" checked={consentForm.requiresSignature} onChange={(e) => setConsentForm({ ...consentForm, requiresSignature: e.target.checked })} />
                            Requires signature
                          </label>
                          <button type="button" disabled={savingOption} onClick={() => void createConsent(svc.id)} className="rounded-lg bg-sky-500 px-2 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 sm:col-span-2">
                            Add Consent
                          </button>
                        </div>
                      </div>
                      <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 sm:col-span-2">
                        <p className="text-xs font-semibold text-slate-200">Patch Test Rule</p>
                        <p className="text-[11px] text-slate-400">Current: {svc.patchTestRequiredHours ? `${svc.patchTestRequiredHours} hours` : 'not required'}</p>
                        <div className="flex gap-2">
                          <input id={`patch-${svc.id}`} type="number" min={0} max={720} defaultValue={svc.patchTestRequiredHours ?? ''} placeholder="Hours before treatment" className="flex-1 rounded-lg border border-white/[0.09] bg-[#08111e] px-2 py-1.5 text-xs text-white" />
                          <button type="button" disabled={savingOption} onClick={() => {
                            const input = document.getElementById(`patch-${svc.id}`) as HTMLInputElement | null;
                            void savePatchTest(svc.id, input?.value ?? '');
                          }} className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50">
                            Save
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
